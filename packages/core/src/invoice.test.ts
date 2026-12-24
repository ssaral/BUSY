import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { buildInvoice, type InvoiceInput, verifyInvoice } from "./invoice.ts";
import type { ItemLineInput } from "./item-lines.ts";
import type { Masters } from "./masters.ts";
import { paise } from "./money.ts";
import { quantity, rate, rateFromPaise, wholeUnits } from "./quantity.ts";
import { testCompany, testMasters } from "./testing.ts";
import { checkBalanced } from "./voucher-balance.ts";

const line = (over: Partial<ItemLineInput> = {}): ItemLineInput => ({
  lineId: "l1",
  itemId: "soap",
  godownId: "main",
  unitId: "pcs",
  quantity: wholeUnits(10),
  rate: rateFromPaise(paise(10_000)),
  ...over,
});
const sale = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  type: "sales",
  date: dateOnly("2026-12-24"),
  partyLedgerId: "customer",
  tradingLedgerId: "sales",
  items: [line()],
  billRef: "D1/26-27/0001",
  ...over,
});
const purchase = (over: Partial<InvoiceInput> = {}) =>
  sale({
    type: "purchase",
    partyLedgerId: "supplier",
    tradingLedgerId: "purchase",
    billRef: "SUP/1",
    ...over,
  });
const build = (input: InvoiceInput, masters: Masters = testMasters) => {
  const result = buildInvoice(input, masters);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};
const posting = (input: InvoiceInput, masters?: Masters) =>
  build(input, masters).lines.map((l) => [l.ledgerId, l.side, l.amount]);
const codes = (input: InvoiceInput, masters: Masters = testMasters) => {
  const result = buildInvoice(input, masters);
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("ledger lines from item lines", () => {
  it("charges CGST and SGST to a customer in the same state", () => {
    const content = build(sale());
    expect(content.lines).toEqual([
      {
        ledgerId: "customer",
        side: "Dr",
        amount: 118_000,
        bills: [{ kind: "new", ref: "D1/26-27/0001", amount: 118_000 }],
      },
      { ledgerId: "sales", side: "Cr", amount: 100_000 },
      { ledgerId: "output-cgst", side: "Cr", amount: 9_000 },
      { ledgerId: "output-sgst", side: "Cr", amount: 9_000 },
    ]);
  });

  it("charges IGST to a customer in another state", () => {
    expect(posting(sale({ partyLedgerId: "customer-ka" }))).toEqual([
      ["customer-ka", "Dr", 118_000],
      ["sales", "Cr", 100_000],
      ["output-igst", "Cr", 18_000],
    ]);
  });

  it("takes boxes, discounts and mixed rates, and rounds the total to the rupee", () => {
    const content = build(
      sale({
        items: [
          line({
            unitId: "box",
            quantity: wholeUnits(2),
            rate: rateFromPaise(paise(33_333)),
            discountBp: 250,
          }),
          line({
            lineId: "l2",
            itemId: "rice",
            unitId: "kg",
            quantity: quantity(2_500),
            rate: rate(451_250),
          }),
        ],
      }),
    );
    // Soap: 666.66 - 2.5% (16.67) = 649.99, tax 58.50 + 58.50. Rice: 112.81, exempt. Sum 879.80.
    expect(content.invoice.items.map((i) => [i.taxableValue, i.baseQuantity])).toEqual([
      [64_999, wholeUnits(24)],
      [11_281, 2_500],
    ]);
    expect(content.invoice).toMatchObject({ total: 88_000, roundOff: 20 });
    expect(content.lines.at(-1)).toEqual({ ledgerId: "round-off", side: "Cr", amount: 20 });
  });

  it("records purchases, returns and freight on the right sides", () => {
    expect(posting(purchase())).toEqual([
      ["supplier", "Cr", 118_000],
      ["purchase", "Dr", 100_000],
      ["input-cgst", "Dr", 9_000],
      ["input-sgst", "Dr", 9_000],
    ]);
    expect(posting(sale({ type: "creditNote" }))[0]).toEqual(["customer", "Cr", 118_000]);
    expect(posting(purchase({ type: "debitNote" }))[0]).toEqual(["supplier", "Dr", 118_000]);
    const freight = {
      ledgerId: "freight",
      amount: paise(10_000),
      tax: { taxability: "taxable", rateBp: 1800 },
    } as const;
    expect(posting(purchase({ charges: [freight] }))).toEqual([
      ["supplier", "Cr", 129_800],
      ["purchase", "Dr", 100_000],
      ["freight", "Dr", 10_000],
      ["input-cgst", "Dr", 9_900],
      ["input-sgst", "Dr", 9_900],
    ]);
  });

  it("matches a supplier's own total, but not one that is far off", () => {
    expect(posting(purchase({ billTotal: paise(117_950) })).at(-1)).toEqual([
      "round-off",
      "Cr",
      50,
    ]);
    expect(codes(purchase({ billTotal: paise(120_000) }))).toEqual(["BILL_TOTAL_TOO_FAR"]);
  });

  it("records reverse charge as tax both owed and claimable (GST-TAX-04)", () => {
    expect(posting(purchase({ reverseCharge: true }))).toEqual([
      ["supplier", "Cr", 100_000],
      ["purchase", "Dr", 100_000],
      ["output-cgst", "Cr", 9_000],
      ["output-sgst", "Cr", 9_000],
      ["input-cgst", "Dr", 9_000],
      ["input-sgst", "Dr", 9_000],
    ]);
  });

  it("makes tax part of the cost for a composition company, which also charges none", () => {
    const masters: Masters = {
      ...testMasters,
      company: { ...testCompany, registrationType: "composition" },
    };
    expect(posting(purchase(), masters)).toEqual([
      ["supplier", "Cr", 118_000],
      ["purchase", "Dr", 118_000],
    ]);
    expect(posting(sale(), masters)).toEqual([
      ["customer", "Dr", 100_000],
      ["sales", "Cr", 100_000],
    ]);
  });
});

describe("checks", () => {
  it("reports every problem with the items at once", () => {
    expect(
      codes(
        sale({
          items: [
            line({ itemId: "gone" }),
            line({ godownId: "gone", quantity: quantity(500) }),
            line({ lineId: "l3", itemId: "syrup" }),
            line({ lineId: "l4", unitId: "kg", discountBp: 20_000 }),
          ],
        }),
      ),
    ).toEqual([
      "ITEM_NOT_FOUND",
      "GODOWN_NOT_FOUND",
      "QUANTITY_INVALID",
      "LINE_ID_REPEATED",
      "BATCH_REQUIRED",
      "UNIT_NOT_ALLOWED",
      "DISCOUNT_INVALID",
    ]);
    expect(codes(sale({ items: [] }))).toEqual(["INVOICE_EMPTY"]);
  });

  it("does not sell an expired batch, but does take it back", () => {
    const items = [line({ itemId: "syrup", batchId: "syrup-s2" })];
    expect(codes(sale({ items }))).toEqual(["BATCH_EXPIRED"]);
    expect(codes(sale({ items, type: "creditNote" }))).toEqual([]);
  });

  it("needs a bill reference and the tax ledgers", () => {
    const { billRef: _, ...unnamed } = sale();
    expect(codes(unnamed)).toEqual(["BILL_REF_REQUIRED"]);
    const ledgers = new Map([...testMasters.ledgers].filter(([id]) => id !== "output-cgst"));
    expect(codes(sale(), { ...testMasters, ledgers })).toEqual(["POSTING_LEDGER_MISSING"]);
  });
});

describe("verifyInvoice", () => {
  it("refuses ledger lines that do not follow from the items (R6)", () => {
    const content = build(sale());
    expect(verifyInvoice(content, testMasters).ok).toBe(true);
    const lines = content.lines.map((l) =>
      l.ledgerId === "customer" ? l : { ...l, ledgerId: "sales" },
    );
    expect(verifyInvoice({ ...content, lines }, testMasters)).toEqual({
      ok: false,
      error: [{ code: "LINES_DO_NOT_MATCH_ITEMS" }],
    });
  });

  it("holds for any items: the voucher balances and verifies", () => {
    const anyLine = fc.record({
      itemId: fc.constantFrom("soap", "rice"),
      quantity: fc.integer({ min: 1, max: 10_000 }).map(wholeUnits),
      rate: fc.integer({ min: 1, max: 100_000_000 }).map(rate),
      discountBp: fc.integer({ min: 0, max: 9_000 }),
    });
    fc.assert(
      fc.property(
        fc.array(anyLine, { minLength: 1, maxLength: 12 }),
        fc.constantFrom("sales", "creditNote"),
        fc.constantFrom("customer", "customer-ka"),
        (lines, type, partyLedgerId) => {
          const items = lines.map((l, i) =>
            line({ ...l, lineId: `l${i}`, unitId: l.itemId === "rice" ? "kg" : "pcs" }),
          );
          const result = buildInvoice(sale({ items, type, partyLedgerId }), testMasters);
          // Values under half a rupee round to a zero invoice, which cannot be posted.
          fc.pre(result.ok);
          expect(checkBalanced(result.value.lines).ok).toBe(true);
          expect(verifyInvoice(result.value, testMasters).ok).toBe(true);
          expect(result.value.invoice.total % 100).toBe(0);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
