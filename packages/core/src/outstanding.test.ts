import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { BillAllocation } from "./bills.ts";
import { addDays, type DateOnly, dateOnly } from "./dates.ts";
import type { Ledger } from "./ledgers.ts";
import { paise, sum } from "./money.ts";
import { allocateOldestFirst, checkCredit, partyOutstanding } from "./outstanding.ts";
import { postedVoucher, testLedgers } from "./testing.ts";
import type { Side } from "./voucher-balance.ts";
import type { Voucher } from "./voucher-lifecycle.ts";

const customer = testLedgers.get("customer") as Ledger;
const booksBeginOn = dateOnly("2026-04-01");
const entry = (date: DateOnly, side: Side, bills: BillAllocation[]): Voucher => {
  const amount = sum(bills.map((b) => b.amount));
  const other = side === "Dr" ? "Cr" : "Dr";
  return postedVoucher("journal", date, [
    { ledgerId: "customer", side, amount, bills },
    { ledgerId: "sales", side: other, amount },
  ]);
};
const d = dateOnly;
const p = paise;
const outstanding = (vouchers: Voucher[], asOf = d("2026-12-31"), party: Ledger = customer) => {
  const [result] = partyOutstanding([party], vouchers, { asOf, booksBeginOn });
  if (!result) throw new Error("no result");
  return result;
};

describe("partyOutstanding", () => {
  const vouchers = [
    entry(d("2026-09-01"), "Dr", [{ kind: "new", ref: "A", amount: p(10_000) }]),
    entry(d("2026-11-15"), "Dr", [
      { kind: "new", ref: "B", amount: p(5_000), dueDate: d("2026-11-20") },
    ]),
    entry(d("2026-12-20"), "Dr", [{ kind: "new", ref: "C", amount: p(2_000) }]),
    entry(d("2026-12-01"), "Cr", [
      { kind: "against", ref: "A", amount: p(4_000) },
      { kind: "onAccount", amount: p(500) },
    ]),
  ];

  it("lists open bills with due dates from the credit period or the bill itself", () => {
    const result = outstanding(vouchers);
    expect(result.bills).toMatchObject([
      { ref: "A", billAmount: 10_000, pending: 6_000, dueDate: "2026-10-01", overdueDays: 91 },
      { ref: "B", pending: 5_000, dueDate: "2026-11-20", overdueDays: 41 },
      { ref: "C", pending: 2_000, dueDate: "2027-01-19", overdueDays: -19 },
    ]);
    expect(result.onAccount).toBe(-500);
    expect(result.total).toBe(12_500);
  });

  it("puts bills in ageing buckets by bill date or due date", () => {
    expect(outstanding(vouchers).ageing).toEqual([2_000, 5_000, 0, 6_000]);
    const [byDue] = partyOutstanding([customer], vouchers, {
      asOf: d("2026-12-31"),
      booksBeginOn,
      ageFrom: "dueDate",
      ageingDays: [0, 60],
    });
    expect(byDue?.ageing).toEqual([2_000, 5_000, 6_000]);
  });

  it("shows the position on an earlier date", () => {
    expect(outstanding(vouchers, d("2026-11-30")).total).toBe(15_000);
  });

  it("drops settled bills, matches advances, and flags payments against unknown bills", () => {
    const result = outstanding([
      entry(d("2026-05-01"), "Cr", [{ kind: "advance", ref: "ADV", amount: p(300) }]),
      entry(d("2026-05-02"), "Dr", [{ kind: "against", ref: "ADV", amount: p(300) }]),
      entry(d("2026-05-03"), "Cr", [{ kind: "against", ref: "LOST", amount: p(70) }]),
    ]);
    expect(result.bills).toMatchObject([{ ref: "LOST", pending: -70, unmatched: true }]);
  });

  it("treats a number used again after its bill was settled as a new bill", () => {
    const bill = (date: DateOnly, amount: number) =>
      entry(date, "Cr", [{ kind: "new", ref: "101", amount: p(amount) }]);
    const paid = entry(d("2026-05-01"), "Dr", [{ kind: "against", ref: "101", amount: p(1_000) }]);
    const [first, second] = [bill(d("2026-04-10"), 1_000), bill(d("2026-11-01"), 700)];
    // The second order is what happens when an earlier voucher is entered late.
    for (const vouchers of [
      [first, paid, second],
      [second, first, paid],
    ]) {
      expect(outstanding(vouchers).bills).toMatchObject([
        { ref: "101", date: "2026-11-01", billAmount: -700, pending: -700, overdueDays: 30 },
      ]);
    }
  });

  it("starts from opening bills, leaving any unexplained opening amount on account", () => {
    const party: Ledger = {
      ...customer,
      opening: { side: "Dr", amount: p(1_000) },
      openingBills: [{ ref: "OLD", date: d("2026-03-01"), side: "Dr", amount: p(800) }],
    };
    expect(outstanding([], d("2026-04-01"), party)).toMatchObject({
      bills: [{ ref: "OLD", pending: 800, overdueDays: 1 }],
      onAccount: 200,
      total: 1_000,
    });
  });

  it("always totals to the ledger balance, whatever the allocations", () => {
    const allocation = fc.record({
      kind: fc.constantFrom("new", "against", "advance", "onAccount"),
      ref: fc.constantFrom("A", "B", "C", "D"),
      amount: fc.integer({ min: 1, max: 1_000_000 }).map(p),
    });
    const anyEntry = fc.record({
      day: fc.nat(200),
      side: fc.constantFrom<Side>("Dr", "Cr"),
      bills: fc.array(allocation, { minLength: 1, maxLength: 4 }),
    });
    fc.assert(
      fc.property(fc.array(anyEntry, { maxLength: 15 }), (entries) => {
        const made = entries.map((e) =>
          entry(addDays(booksBeginOn, e.day), e.side, e.bills as BillAllocation[]),
        );
        const balance = entries.reduce(
          (s, e) => s + (e.side === "Dr" ? 1 : -1) * sum(e.bills.map((b) => b.amount)),
          0,
        );
        const result = outstanding(made);
        expect(result.total).toBe(balance);
        expect(sum(result.ageing) + result.onAccount).toBe(balance);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("allocateOldestFirst", () => {
  const { bills } = outstanding([
    entry(d("2026-05-01"), "Dr", [{ kind: "new", ref: "A", amount: p(100) }]),
    entry(d("2026-06-01"), "Dr", [{ kind: "new", ref: "B", amount: p(200) }]),
  ]);

  it("settles the oldest bill first and leaves the extra on account", () => {
    expect(allocateOldestFirst(bills, p(150), "Cr")).toEqual([
      { kind: "against", ref: "A", amount: 100 },
      { kind: "against", ref: "B", amount: 50 },
    ]);
    expect(allocateOldestFirst(bills, p(350), "Cr").at(-1)).toEqual({
      kind: "onAccount",
      amount: 50,
    });
  });

  it("does not settle bills on the wrong side", () => {
    expect(allocateOldestFirst(bills, p(10), "Dr")).toEqual([{ kind: "onAccount", amount: 10 }]);
  });
});

describe("checkCredit", () => {
  it("reports how far a new invoice goes over the limit", () => {
    const limited: Ledger = { ...customer, creditLimit: p(1_000) };
    expect(checkCredit(limited, p(800), p(300))).toEqual({
      balance: 1_100,
      limit: 1_000,
      excess: 100,
    });
    expect(checkCredit(limited, p(800), p(200))?.excess).toBe(0);
    expect(checkCredit(customer, p(800), p(300))).toBeUndefined();
  });
});
