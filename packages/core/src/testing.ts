/** Helpers for tests only. Not exported from the package. */
import type { Company } from "./company.ts";
import { type DateOnly, dateOnly } from "./dates.ts";
import {
  buildGroupTree,
  createDefaultGroups,
  type Group,
  type PredefinedGroupKey,
} from "./groups.ts";
import type { IdGenerator } from "./ids.ts";
import type { Ledger } from "./ledgers.ts";
import type { VoucherLine, VoucherType } from "./voucher.ts";
import type { Voucher } from "./voucher-lifecycle.ts";

/** Predictable IDs: prefix-1, prefix-2 and so on. */
export function sequentialIds(prefix = "id"): IdGenerator {
  let n = 0;
  return { next: () => `${prefix}-${++n}` };
}

/** The default groups, plus a lookup from predefined key to ID. */
export function testGroups(): { groups: Group[]; idOf: (key: PredefinedGroupKey) => string } {
  const groups = createDefaultGroups(sequentialIds("g"));
  return {
    groups,
    idOf: (key) => {
      const found = groups.find((g) => g.predefined === key);
      if (!found) throw new Error(`No group ${key}`);
      return found.id;
    },
  };
}

/** A made-up Maharashtra distributor. The GSTIN is a dummy with a valid check character. */
export const testCompany: Company = {
  id: "company",
  legalName: "Sample Distributor Pvt Ltd",
  registrationType: "regular",
  gstin: "27AAAAA0000A1Z2",
  stateCode: "27",
  booksBeginOn: dateOnly("2026-04-01"),
  baseCurrency: "INR",
  features: { billWise: true, multipleGodowns: true, batches: true },
  roundInvoiceTotals: true,
};

const { groups, idOf } = testGroups();
const ledger = (id: string, group: PredefinedGroupKey, over: Partial<Ledger> = {}): Ledger => ({
  id,
  name: id,
  groupId: idOf(group),
  billWise: false,
  ...over,
});
const tax = (component: "CGST" | "SGST" | "IGST", direction: "input" | "output"): Ledger =>
  ledger(`${direction}-${component.toLowerCase()}`, "dutiesTaxes", {
    purpose: { kind: "tax", component, direction },
  });

export const testTree = buildGroupTree(groups);

/** One ledger of every kind a distributor uses. IDs double as readable names. */
export const testLedgers: ReadonlyMap<string, Ledger> = new Map(
  [
    ledger("cash", "cashInHand"),
    ledger("bank", "bankAccounts"),
    ledger("capital", "capitalAccount"),
    ledger("sales", "salesAccounts"),
    ledger("purchase", "purchaseAccounts"),
    ledger("freight", "directExpenses"),
    ledger("rent", "indirectExpenses"),
    ledger("discount-received", "indirectIncomes"),
    ledger("furniture", "fixedAssets"),
    ledger("customer", "sundryDebtors", {
      billWise: true,
      creditDays: 30,
      party: { registrationType: "regular", stateCode: "27", gstin: "27AAAAA0000A1Z2" },
    }),
    ledger("customer-ka", "sundryDebtors", {
      billWise: true,
      creditDays: 15,
      party: { registrationType: "unregistered", stateCode: "29" },
    }),
    ledger("supplier", "sundryCreditors", {
      billWise: true,
      creditDays: 45,
      party: { registrationType: "regular", stateCode: "27", gstin: "27AAAAA0000A1Z2" },
    }),
    tax("CGST", "output"),
    tax("SGST", "output"),
    tax("IGST", "output"),
    tax("CGST", "input"),
    tax("SGST", "input"),
    tax("IGST", "input"),
    ledger("round-off", "indirectExpenses", { purpose: { kind: "round-off" } }),
  ].map((l) => [l.id, l]),
);

const voucherIds = sequentialIds("v");

/** A posted voucher with a fresh ID. Skips validation, so tests can build any shape. */
export function postedVoucher(
  type: VoucherType,
  date: DateOnly,
  lines: readonly VoucherLine[],
  over: Partial<Voucher> = {},
): Voucher {
  const id = voucherIds.next();
  return {
    id,
    companyId: testCompany.id,
    version: 1,
    status: "posted",
    number: id,
    made: { userId: "u1", deviceId: "d1", at: 0 },
    type,
    date,
    lines,
    ...over,
  };
}
