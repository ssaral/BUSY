/**
 * A made-up distributor's first month, April 2026. The expected figures are worked out by hand in
 * fixtures/sample-distributor/README.md; tests compare the engine with them. For tests only.
 */
import type { BillAllocation } from "./bills.ts";
import type { Books } from "./books.ts";
import { dateOnly } from "./dates.ts";
import { type Paise, parseRupees } from "./money.ts";
import { postedVoucher, testCompany, testLedgers, testTree } from "./testing.ts";
import type { VoucherLine, VoucherType } from "./voucher.ts";
import type { Voucher } from "./voucher-lifecycle.ts";

/** Reads an amount written in rupees. */
export function rs(text: string): Paise {
  const parsed = parseRupees(text);
  if (!parsed.ok) throw new Error(`Bad amount ${text}`);
  return parsed.value;
}

type Entry = [ledgerId: string, amount: string, bill?: ["new" | "against", string]];

const lines = (side: "Dr" | "Cr", entries: Entry[]): VoucherLine[] =>
  entries.map(([ledgerId, text, bill]) => {
    const amount = rs(text);
    const bills: BillAllocation[] | undefined = bill && [{ kind: bill[0], ref: bill[1], amount }];
    return { ledgerId, side, amount, ...(bills ? { bills } : {}) };
  });

const april = (
  day: string,
  type: VoucherType,
  number: string,
  debits: Entry[],
  credits: Entry[],
  partyLedgerId?: string,
): Voucher =>
  postedVoucher(
    type,
    dateOnly(`2026-04-${day}`),
    [...lines("Dr", debits), ...lines("Cr", credits)],
    {
      number,
      ...(partyLedgerId ? { partyLedgerId } : {}),
    },
  );

const INV1 = "S/26-27/0001";
const INV2 = "S/26-27/0002";
const SUP = "SUP/101";

export const sampleVouchers: readonly Voucher[] = [
  april("01", "receipt", "R/26-27/0001", [["bank", "5,00,000"]], [["capital", "5,00,000"]]),
  april("02", "contra", "C/26-27/0001", [["cash", "20,000"]], [["bank", "20,000"]]),
  april(
    "03",
    "purchase",
    "P/26-27/0001",
    [
      ["purchase", "2,00,000"],
      ["input-cgst", "18,000"],
      ["input-sgst", "18,000"],
    ],
    [["supplier", "2,36,000", ["new", SUP]]],
    "supplier",
  ),
  april(
    "05",
    "sales",
    INV1,
    [["customer", "94,400", ["new", INV1]]],
    [
      ["sales", "80,000"],
      ["output-cgst", "7,200"],
      ["output-sgst", "7,200"],
    ],
    "customer",
  ),
  april(
    "08",
    "sales",
    INV2,
    [["customer-ka", "12,963", ["new", INV2]]],
    [
      ["sales", "12,345.60"],
      ["output-igst", "617.28"],
      ["round-off", "0.12"],
    ],
    "customer-ka",
  ),
  april(
    "10",
    "receipt",
    "R/26-27/0002",
    [["bank", "50,000"]],
    [["customer", "50,000", ["against", INV1]]],
  ),
  april(
    "12",
    "creditNote",
    "CN/26-27/0001",
    [
      ["sales", "10,000"],
      ["output-cgst", "900"],
      ["output-sgst", "900"],
    ],
    [["customer", "11,800", ["against", INV1]]],
    "customer",
  ),
  april(
    "15",
    "payment",
    "Y/26-27/0001",
    [["supplier", "1,00,000", ["against", SUP]]],
    [["bank", "1,00,000"]],
  ),
  april(
    "18",
    "debitNote",
    "DN/26-27/0001",
    [["supplier", "5,900", ["against", SUP]]],
    [
      ["purchase", "5,000"],
      ["input-cgst", "450"],
      ["input-sgst", "450"],
    ],
    "supplier",
  ),
  april("20", "payment", "Y/26-27/0002", [["rent", "15,000"]], [["cash", "15,000"]]),
  april("22", "payment", "Y/26-27/0003", [["freight", "2,500"]], [["cash", "2,500"]]),
  april(
    "25",
    "journal",
    "J/26-27/0001",
    [["supplier", "1,000", ["against", SUP]]],
    [["discount-received", "1,000"]],
  ),
  april(
    "30",
    "sales",
    "S/26-27/0003",
    [["cash", "4,720"]],
    [
      ["sales", "4,000"],
      ["output-cgst", "360"],
      ["output-sgst", "360"],
    ],
    "cash",
  ),
];

export const sampleBooks: Books = {
  company: testCompany,
  tree: testTree,
  ledgers: testLedgers,
  vouchers: sampleVouchers,
};
