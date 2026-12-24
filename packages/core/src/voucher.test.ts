import { describe, expect, it } from "vitest";
import type { BillAllocation } from "./bills.ts";
import { dateOnly } from "./dates.ts";
import { paise } from "./money.ts";
import { testCompany, testLedgers, testTree } from "./testing.ts";
import {
  type BooksContext,
  type VoucherContent,
  type VoucherLine,
  type VoucherType,
  validateVoucher,
} from "./voucher.ts";

const books: BooksContext = { company: testCompany, tree: testTree, ledgers: testLedgers };
const onAccount = (amount: number): BillAllocation[] => [
  { kind: "onAccount", amount: paise(amount) },
];
const dr = (ledgerId: string, amount: number, bills?: BillAllocation[]): VoucherLine => ({
  ledgerId,
  side: "Dr",
  amount: paise(amount),
  ...(bills ? { bills } : {}),
});
const cr = (ledgerId: string, amount: number, bills?: BillAllocation[]): VoucherLine => ({
  ...dr(ledgerId, amount, bills),
  side: "Cr",
});
const voucher = (
  type: VoucherType,
  lines: VoucherLine[],
  over: Partial<VoucherContent> = {},
): VoucherContent => ({ type, date: dateOnly("2026-12-24"), lines, ...over });
const codes = (content: VoucherContent, context = books) => {
  const result = validateVoucher(content, context);
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("valid vouchers of every type", () => {
  const customer = { partyLedgerId: "customer" };
  const supplier = { partyLedgerId: "supplier" };
  it.each<[string, VoucherContent]>([
    [
      "a GST sale on credit",
      voucher(
        "sales",
        [
          dr("customer", 11800, [{ kind: "new", ref: "D1/26-27/0001", amount: paise(11800) }]),
          cr("sales", 10000),
          cr("output-cgst", 900),
          cr("output-sgst", 900),
        ],
        customer,
      ),
    ],
    [
      "a cash sale",
      voucher("sales", [dr("cash", 500), cr("sales", 500)], { partyLedgerId: "cash" }),
    ],
    [
      "a purchase",
      voucher("purchase", [dr("purchase", 900), cr("supplier", 900, onAccount(900))], supplier),
    ],
    [
      "a purchase of furniture",
      voucher("purchase", [dr("furniture", 900), cr("supplier", 900, onAccount(900))], supplier),
    ],
    ["a receipt", voucher("receipt", [dr("bank", 700), cr("customer", 700, onAccount(700))])],
    ["a payment", voucher("payment", [dr("rent", 700), cr("cash", 700)])],
    ["a journal", voucher("journal", [dr("rent", 5), cr("discount-received", 5)])],
    ["a cash deposit", voucher("contra", [dr("bank", 5), cr("cash", 5)])],
    [
      "a sales return",
      voucher("creditNote", [dr("sales", 90), cr("customer", 90, onAccount(90))], customer),
    ],
    [
      "a purchase return",
      voucher("debitNote", [dr("supplier", 90, onAccount(90)), cr("purchase", 90)], supplier),
    ],
  ])("accepts %s", (_, content) => {
    expect(codes(content)).toEqual([]);
  });
});

describe("rules of each type", () => {
  it("rejects a contra voucher that touches a party ledger", () => {
    expect(codes(voucher("contra", [dr("bank", 5), cr("customer", 5, onAccount(5))]))).toEqual([
      "ONLY_CASH_OR_BANK_ALLOWED",
    ]);
  });

  it("keeps cash and bank out of journals", () => {
    expect(codes(voucher("journal", [dr("rent", 5), cr("cash", 5)]))).toEqual([
      "CASH_OR_BANK_NOT_ALLOWED",
    ]);
  });

  it("needs money in on a receipt and money out on a payment", () => {
    expect(codes(voucher("receipt", [dr("rent", 5), cr("cash", 5)]))).toEqual([
      "CASH_OR_BANK_REQUIRED",
      "CASH_OR_BANK_NOT_ALLOWED",
    ]);
    expect(codes(voucher("payment", [dr("rent", 5), cr("sales", 5)]))).toEqual([
      "CASH_OR_BANK_REQUIRED",
    ]);
  });

  it("needs a party on the right side of an invoice", () => {
    const lines = [dr("customer", 5, onAccount(5)), cr("sales", 5)];
    expect(codes(voucher("sales", lines))).toEqual(["PARTY_REQUIRED"]);
    expect(codes(voucher("sales", lines, { partyLedgerId: "customer-ka" }))).toEqual([
      "PARTY_LINE_MISSING",
    ]);
  });

  it("needs a sales or purchase ledger on the other side", () => {
    expect(
      codes(voucher("sales", [dr("cash", 5), cr("capital", 5)], { partyLedgerId: "cash" })),
    ).toEqual(["SALES_LINE_MISSING"]);
    expect(
      codes(voucher("purchase", [dr("capital", 5), cr("cash", 5)], { partyLedgerId: "cash" })),
    ).toEqual(["PURCHASE_LINE_MISSING"]);
  });
});

describe("checks on every voucher", () => {
  it("reports all problems together", () => {
    const content = voucher("journal", [dr("rent", 10), cr("nobody", 5)], {
      date: dateOnly("2026-03-31"),
    });
    expect(codes(content)).toEqual(["UNBALANCED", "BEFORE_BOOKS_BEGIN", "LEDGER_NOT_FOUND"]);
  });

  it("requires bill details that add up on bill-wise parties only", () => {
    const receipt = (bills?: BillAllocation[]) =>
      codes(voucher("receipt", [dr("bank", 700), cr("customer", 700, bills)]));
    expect(receipt()).toEqual(["BILLS_REQUIRED"]);
    expect(receipt(onAccount(600))).toEqual(["BILLS_DO_NOT_ADD_UP"]);
    expect(receipt([{ kind: "against", ref: " ", amount: paise(700) }])).toEqual([
      "BILL_REF_REQUIRED",
    ]);
    expect(codes(voucher("payment", [dr("rent", 5, onAccount(5)), cr("cash", 5)]))).toEqual([
      "BILLS_NOT_ALLOWED",
    ]);
  });

  it("does not ask for bills when the company has bill-wise details turned off", () => {
    const company = {
      ...testCompany,
      features: { ...testCompany.features, billWise: false },
    };
    const content = voucher("receipt", [dr("bank", 700), cr("customer", 700)]);
    expect(codes(content, { ...books, company })).toEqual([]);
  });
});
