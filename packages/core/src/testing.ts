/** Helpers for tests only. Not exported from the package. */
import type { Batch } from "./batches.ts";
import type { Company } from "./company.ts";
import { type DateOnly, dateOnly } from "./dates.ts";
import type { Godown } from "./godowns.ts";
import {
  buildGroupTree,
  createDefaultGroups,
  type Group,
  type PredefinedGroupKey,
} from "./groups.ts";
import type { IdGenerator } from "./ids.ts";
import { buildInvoice, type InvoiceContent, type InvoiceInput } from "./invoice.ts";
import type { ItemLineInput } from "./item-lines.ts";
import type { Ledger } from "./ledgers.ts";
import type { Masters } from "./masters.ts";
import { paise } from "./money.ts";
import { rateFromPaise, wholeUnits } from "./quantity.ts";
import type { StockItem } from "./stock-items.ts";
import type { StockVoucherContent } from "./stock-vouchers.ts";
import type { Unit } from "./units.ts";
import type { InvoiceType, VoucherLine, VoucherType } from "./voucher.ts";
import type { DocumentState, Voucher } from "./voucher-lifecycle.ts";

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

export const testUnits: ReadonlyMap<string, Unit> = new Map(
  (
    [
      { kind: "simple", id: "pcs", name: "Pcs", decimals: 0, uqc: "PCS" },
      { kind: "simple", id: "box", name: "Box", decimals: 0, uqc: "BOX" },
      { kind: "simple", id: "kg", name: "Kg", decimals: 3, uqc: "KGS" },
    ] satisfies Unit[]
  ).map((u) => [u.id, u]),
);

const item = (id: string, over: Partial<StockItem>): StockItem => ({
  id,
  name: id,
  baseUnitId: "pcs",
  taxRates: [{ from: dateOnly("2017-07-01"), taxability: "taxable", rateBp: 1800 }],
  tracksBatches: false,
  tracksExpiry: false,
  valuation: "average",
  ...over,
});

/** soap: 18%, boxes of 12. rice: exempt, by Kg, FIFO. syrup: 5%, batches with expiry. */
export const testItems: ReadonlyMap<string, StockItem> = new Map(
  [
    item("soap", {
      hsn: "3401",
      alternateUnit: { unitId: "box", alternate: wholeUnits(1), base: wholeUnits(12) },
      standardPrice: rateFromPaise(paise(3_000)),
      reorderLevel: wholeUnits(50),
      reorderQuantity: wholeUnits(120),
    }),
    item("rice", {
      hsn: "1006",
      baseUnitId: "kg",
      valuation: "fifo",
      taxRates: [{ from: dateOnly("2017-07-01"), taxability: "exempt", rateBp: 0 }],
    }),
    item("syrup", {
      hsn: "300490",
      tracksBatches: true,
      tracksExpiry: true,
      taxRates: [{ from: dateOnly("2017-07-01"), taxability: "taxable", rateBp: 500 }],
    }),
  ].map((i) => [i.id, i]),
);

const godown = (id: string, over: Partial<Godown> = {}): [string, Godown] => [
  id,
  { id, name: id, parentId: null, isDefault: false, thirdParty: false, ...over },
];

export const testGodowns: ReadonlyMap<string, Godown> = new Map([
  godown("main", { isDefault: true }),
  godown("north"),
  godown("held-for-others", { thirdParty: true }),
]);

/** Two batches of syrup. S2 was bought later but expires first. */
export const testBatches: ReadonlyMap<string, Batch> = new Map(
  [
    { id: "syrup-s1", itemId: "syrup", number: "S1", expiresOn: dateOnly("2027-12-31") },
    { id: "syrup-s2", itemId: "syrup", number: "S2", expiresOn: dateOnly("2026-06-30") },
  ].map((b) => [b.id, b]),
);

/** Every test master together. */
export const testMasters: Masters = {
  company: testCompany,
  tree: testTree,
  ledgers: testLedgers,
  units: testUnits,
  items: testItems,
  godowns: testGodowns,
  batches: testBatches,
};

const lineIds = sequentialIds("line");

/** An item line in base units: whole units at a price in paise, from the main godown. */
export function itemLine(
  itemId: string,
  units: number,
  pricePaise: number,
  over: Partial<ItemLineInput> = {},
): ItemLineInput {
  return {
    lineId: lineIds.next(),
    itemId,
    godownId: "main",
    unitId: testItems.get(itemId)?.baseUnitId ?? "pcs",
    quantity: wholeUnits(units),
    rate: rateFromPaise(paise(pricePaise)),
    ...over,
  };
}

const posted = (id: string): DocumentState => ({
  id,
  companyId: testCompany.id,
  version: 1,
  status: "posted",
  number: id,
  made: { userId: "u1", deviceId: "d1", at: 0 },
});

const TRADING: Record<InvoiceType, [party: string, ledger: string]> = {
  sales: ["customer", "sales"],
  creditNote: ["customer", "sales"],
  purchase: ["supplier", "purchase"],
  debitNote: ["supplier", "purchase"],
};

/** Builds and posts an invoice with sensible ledgers for its type. */
export function postedInvoice(
  input: Pick<InvoiceInput, "type" | "date" | "items"> & Partial<InvoiceInput>,
  masters: Masters = testMasters,
): InvoiceContent & DocumentState {
  const id = voucherIds.next();
  const [partyLedgerId, tradingLedgerId] = TRADING[input.type];
  const built = buildInvoice({ partyLedgerId, tradingLedgerId, billRef: id, ...input }, masters);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return { ...built.value, ...posted(id) };
}

/** Posts a stock voucher without validating it. */
export function postedStock<C extends StockVoucherContent>(content: C): C & DocumentState {
  return { ...content, ...posted(voucherIds.next()) };
}
