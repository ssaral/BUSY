import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { activityFromVouchers } from "./activity.ts";
import type { Books } from "./books.ts";
import { addDays, dateOnly, financialYearPeriod, type Period } from "./dates.ts";
import { balanceSheet, profitAndLoss } from "./financial-statements.ts";
import { ledgerStatement } from "./ledger-statement.ts";
import type { Ledger } from "./ledgers.ts";
import { type Paise, paise } from "./money.ts";
import { postedVoucher, testCompany, testLedgers, testTree } from "./testing.ts";
import { allLedgerRows, type StockValues, trialBalance } from "./trial-balance.ts";
import { type VoucherLine, type VoucherType, validateVoucher } from "./voucher.ts";
import { alter, cancel, type Voucher } from "./voucher-lifecycle.ts";

/** For each voucher type, ledgers that make a valid debit and credit. */
const VALID_PAIRS: Record<VoucherType, { debit: string[]; credit: string[] }> = {
  sales: { debit: ["customer", "customer-ka", "cash"], credit: ["sales"] },
  purchase: { debit: ["purchase", "furniture", "rent"], credit: ["supplier", "cash"] },
  receipt: { debit: ["cash", "bank"], credit: ["customer", "capital", "discount-received"] },
  payment: { debit: ["supplier", "rent", "freight"], credit: ["cash", "bank"] },
  journal: { debit: ["rent", "furniture"], credit: ["capital", "supplier"] },
  contra: { debit: ["cash", "bank"], credit: ["cash", "bank"] },
  creditNote: { debit: ["sales"], credit: ["customer", "customer-ka"] },
  debitNote: { debit: ["supplier"], credit: ["purchase"] },
};
const PARTY_ON_DEBIT = new Set<VoucherType>(["sales", "debitNote"]);

const amounts = fc.integer({ min: 1, max: 1_000_000_000 }).map(paise);
const start = testCompany.booksBeginOn;

const anyVoucher: fc.Arbitrary<Voucher> = fc
  .constantFrom(...(Object.keys(VALID_PAIRS) as VoucherType[]))
  .chain((type) =>
    fc.record({
      type: fc.constant(type),
      debit: fc.constantFrom(...VALID_PAIRS[type].debit),
      credit: fc.constantFrom(...VALID_PAIRS[type].credit),
      amount: amounts,
      day: fc.nat(1000),
    }),
  )
  .map(({ type, debit, credit, amount, day }) => {
    const line = (ledgerId: string, side: "Dr" | "Cr"): VoucherLine => ({
      ledgerId,
      side,
      amount,
      ...(testLedgers.get(ledgerId)?.billWise ? { bills: [{ kind: "onAccount", amount }] } : {}),
    });
    return postedVoucher(type, addDays(start, day), [line(debit, "Dr"), line(credit, "Cr")], {
      partyLedgerId: PARTY_ON_DEBIT.has(type) ? debit : credit,
    });
  });

const manyVouchers = fc.array(anyVoucher, { minLength: 1, maxLength: 25 });
const anyPeriod: fc.Arbitrary<Period> = fc
  .tuple(fc.nat(1000), fc.nat(400))
  .map(([from, length]) => ({ from: addDays(start, from), to: addDays(start, from + length) }));
const anyStock: fc.Arbitrary<StockValues> = fc.record({
  booksBegin: amounts,
  yearStart: amounts,
  periodStart: amounts,
  periodEnd: amounts,
});
const anyOpenings = fc.dictionary(
  fc.constantFrom("bank", "capital", "customer", "supplier", "furniture"),
  fc.record({ side: fc.constantFrom("Dr" as const, "Cr" as const), amount: amounts }),
);

const booksOf = (
  vouchers: Voucher[],
  openings: Record<string, NonNullable<Ledger["opening"]>> = {},
): Books => ({
  company: testCompany,
  tree: testTree,
  ledgers: new Map(
    [...testLedgers].map(([id, l]): [string, Ledger] => {
      const opening = openings[id];
      return [id, opening ? { ...l, opening } : l];
    }),
  ),
  vouchers,
});
const trial = (books: Books, period: Period, stock?: StockValues) =>
  trialBalance(books, activityFromVouchers(books, period), period, stock);
const closings = (books: Books, period: Period) =>
  new Map(allLedgerRows(trial(books, period).groups).map((r) => [r.ledgerId, r.balances.closing]));
const runs = { numRuns: 1000 };
const value = <V>(r: { ok: true; value: V } | { ok: false; error: unknown }): V => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

describe("rules that hold for any set of valid vouchers", () => {
  it("uses only vouchers that pass validation", () => {
    fc.assert(
      fc.property(anyVoucher, (v) => {
        // A contra from an account to itself is harmless here; everything must validate.
        expect(validateVoucher(v, booksOf([]))).toMatchObject({ ok: true });
      }),
      runs,
    );
  });

  it("keeps the trial balance balanced for any period, openings and stock", () => {
    fc.assert(
      fc.property(
        manyVouchers,
        anyOpenings,
        anyPeriod,
        anyStock,
        (vouchers, openings, period, stock) => {
          const report = trial(booksOf(vouchers, openings), period, stock);
          expect(report.totalDebit).toBe(report.totalCredit);
        },
      ),
      runs,
    );
  });

  it("keeps the balance sheet balanced in every financial year", () => {
    fc.assert(
      fc.property(
        manyVouchers,
        anyOpenings,
        fc.nat(2),
        anyStock,
        (vouchers, openings, n, stock) => {
          const books = booksOf(vouchers, openings);
          const year = financialYearPeriod(2026 + n);
          // In the first year the books begin and the year starts on the same day.
          const values = n === 0 ? { ...stock, yearStart: stock.booksBegin } : stock;
          const sheet = balanceSheet(books, activityFromVouchers(books, year), year, values);
          expect(sheet.totalAssets).toBe(sheet.totalLiabilities);
          const full = { ...values, periodStart: values.yearStart };
          const pnl = profitAndLoss(books, activityFromVouchers(books, year), year, full);
          expect(pnl.netProfit).toBe(sheet.currentProfit);
        },
      ),
      runs,
    );
  });

  it("gives every ledger the same closing balance in its statement and the trial balance", () => {
    fc.assert(
      fc.property(manyVouchers, anyOpenings, anyPeriod, (vouchers, openings, period) => {
        const books = booksOf(vouchers, openings);
        const expected = closings(books, period);
        for (const ledger of books.ledgers.values()) {
          expect(ledgerStatement(books, ledger, period).closing).toBe(expected.get(ledger.id));
        }
      }),
      { numRuns: 200 },
    );
  });

  it("leaves reports unchanged after altering a voucher and altering it back", () => {
    fc.assert(
      fc.property(manyVouchers, fc.nat(), amounts, anyPeriod, (vouchers, pick, amount, period) => {
        const target = vouchers[pick % vouchers.length] as Voucher;
        const {
          id: _id,
          companyId: _c,
          version: _v,
          status: _s,
          number: _n,
          made,
          ...content
        } = target;
        const lines = target.lines.map((l) => ({
          ...l,
          amount,
          ...(l.bills ? { bills: [{ kind: "onAccount" as const, amount }] } : {}),
        }));
        const second = value(alter(target, { ...content, lines }, made, 1));
        const third = value(alter(second, content, made, 2));
        expect(trial(booksOf([...vouchers, second, third]), period)).toEqual(
          trial(booksOf(vouchers), period),
        );
      }),
      runs,
    );
  });

  it("removes exactly one voucher's effect when it is cancelled", () => {
    fc.assert(
      fc.property(manyVouchers, fc.nat(), anyPeriod, (vouchers, pick, period) => {
        const target = vouchers[pick % vouchers.length] as Voucher;
        const cancelled = value(cancel(target, target.made, 1));
        const without = vouchers.filter((v) => v !== target);
        expect(closings(booksOf([...vouchers, cancelled]), period)).toEqual(
          closings(booksOf(without), period),
        );
      }),
      runs,
    );
  });

  it("does not depend on the order vouchers arrive in", () => {
    fc.assert(
      fc.property(manyVouchers, anyPeriod, (vouchers, period) => {
        const reversed: Paise = trial(booksOf([...vouchers].reverse()), period).totalDebit;
        expect(reversed).toBe(trial(booksOf(vouchers), period).totalDebit);
      }),
      runs,
    );
  });
});
