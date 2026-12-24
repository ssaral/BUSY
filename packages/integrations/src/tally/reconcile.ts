/** Comparing our reports with Tally's own, to the paisa. */
import {
  activityFromVouchers,
  allLedgerRows,
  allMovements,
  formatQuantity,
  formatRupees,
  type Masters,
  nameKey,
  negate,
  type Paise,
  type Period,
  paise,
  partyOutstanding,
  type Quantity,
  quantity,
  stockSummary,
  stockValuesFor,
  trialBalance,
  valueStock,
} from "@distro/core";
import { childOf, type XmlNode } from "../xml.ts";
import type { ImportedVouchers } from "./import-vouchers.ts";
import { amount, quantityWithUnit, TallyValueError } from "./values.ts";

export type ReportName = "trialBalance" | "stockSummary" | "outstanding";

export interface Difference {
  readonly report: ReportName;
  /** Which ledger, item or bill. */
  readonly name: string;
  readonly field: "balance" | "quantity" | "value" | "pending";
  readonly ours: number;
  readonly tally: number;
}

/** Tally's figures by name. Amounts are signed: positive is a debit. */
export interface TallyReports {
  /** Closing balance per ledger, from a ledger-wise trial balance. */
  readonly trialBalance?: ReadonlyMap<string, Paise>;
  readonly stockSummary?: ReadonlyMap<
    string,
    { readonly quantity: Quantity; readonly value: Paise }
  >;
  /** Pending amount by "party / bill reference". */
  readonly outstanding?: ReadonlyMap<string, Paise>;
}

/** Tally's display reports are flat: a name element, then an element with that row's figures. */
function rows(root: XmlNode, nameTag: string, valueTag: string): [string, XmlNode][] {
  const body = findReportBody(root, nameTag);
  const result: [string, XmlNode][] = [];
  let name: string | undefined;
  for (const node of body?.children ?? []) {
    if (node.tag === nameTag) name = (childOf(node, "DSPDISPNAME") ?? node).text;
    else if (node.tag === valueTag && name !== undefined) {
      result.push([name, node]);
      name = undefined;
    }
  }
  return result;
}

function findReportBody(node: XmlNode, tag: string): XmlNode | undefined {
  if (node.children.some((c) => c.tag === tag)) return node;
  for (const child of node.children) {
    const found = findReportBody(child, tag);
    if (found) return found;
  }
  return undefined;
}

const inside = (node: XmlNode, ...path: string[]): XmlNode =>
  path.reduce((n, tag) => childOf(n, tag) ?? { tag, attributes: {}, children: [], text: "" }, node);

/** Reads a ledger-wise trial balance exported as XML. */
export function readTrialBalance(root: XmlNode): Map<string, Paise> {
  return new Map(
    rows(root, "DSPACCNAME", "DSPACCINFO").map(([name, node]) => {
      const debit = amount(inside(node, "DSPCLDRAMT"), "DSPCLDRAMTA") ?? paise(0);
      const credit = amount(inside(node, "DSPCLCRAMT"), "DSPCLCRAMTA") ?? paise(0);
      return [name, negate(paise(debit + credit))];
    }),
  );
}

/** Reads an item-wise stock summary exported as XML. */
export function readStockSummary(root: XmlNode): Map<string, { quantity: Quantity; value: Paise }> {
  return new Map(
    rows(root, "DSPACCNAME", "DSPSTKINFO").map(([name, node]) => {
      const closing = inside(node, "DSPSTKCL");
      const value = amount(closing, "DSPCLAMTA") ?? paise(0);
      const held = quantityWithUnit(closing, "DSPCLQTY")?.quantity ?? quantity(0);
      return [name, { quantity: held, value: negate(value) }];
    }),
  );
}

/** Reads a bills receivable or payable report exported as XML. */
export function readOutstanding(root: XmlNode): Map<string, Paise> {
  const body = findReportBody(root, "BILLFIXED");
  const result = new Map<string, Paise>();
  let key: string | undefined;
  for (const node of body?.children ?? []) {
    if (node.tag === "BILLFIXED") {
      key = `${childOf(node, "BILLPARTY")?.text ?? ""} / ${childOf(node, "BILLREF")?.text ?? ""}`;
    } else if (node.tag === "BILLCL" && key !== undefined) {
      const pending = amount({ ...node, children: [node] }, "BILLCL");
      if (pending === undefined) throw new TallyValueError("BILLCL", key);
      result.set(key, negate(pending));
    }
  }
  return result;
}

/** Our figures for the same three reports. */
export function ourReports(
  masters: Masters,
  documents: ImportedVouchers,
  period: Period,
): Required<TallyReports> {
  const books = { ...masters, vouchers: documents.vouchers };
  const movements = allMovements([...documents.vouchers, ...documents.stockVouchers], masters);
  const valuation = valueStock(movements, masters);
  const stock = stockValuesFor(valuation, masters.company, period);
  const report = trialBalance(books, activityFromVouchers(books, period), period, stock);
  const ledgerName = (id: string) => masters.ledgers.get(id)?.name ?? id;
  const outstanding = new Map<string, Paise>();
  const parties = [...masters.ledgers.values()].filter((l) => l.billWise);
  const options = { asOf: period.to, booksBeginOn: masters.company.booksBeginOn };
  for (const party of partyOutstanding(parties, documents.vouchers, options)) {
    for (const bill of party.bills) {
      outstanding.set(`${ledgerName(party.ledgerId)} / ${bill.ref}`, bill.pending);
    }
  }
  return {
    trialBalance: new Map(
      allLedgerRows(report.groups).map((r) => [ledgerName(r.ledgerId), r.balances.closing]),
    ),
    stockSummary: new Map(
      stockSummary(valuation, period).map((r) => [
        masters.items.get(r.itemId)?.name ?? r.itemId,
        r.closing,
      ]),
    ),
    outstanding,
  };
}

function compareMaps<T>(
  report: ReportName,
  ours: ReadonlyMap<string, T>,
  tally: ReadonlyMap<string, T> | undefined,
  fields: readonly (readonly [Difference["field"], (value: T) => number])[],
): Difference[] {
  if (!tally) return [];
  const keyed = (map: ReadonlyMap<string, T>) =>
    new Map([...map].map(([n, v]) => [nameKey(n), { name: n, value: v }]));
  const [a, b] = [keyed(ours), keyed(tally)];
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((key) => {
    const [x, y] = [a.get(key), b.get(key)];
    return fields.flatMap(([field, read]) => {
      const [mine, theirs] = [x ? read(x.value) : 0, y ? read(y.value) : 0];
      const name = y?.name ?? x?.name ?? key;
      return mine === theirs ? [] : [{ report, name, field, ours: mine, tally: theirs }];
    });
  });
}

/** Every difference between our reports and Tally's. Empty means they agree to the paisa. */
export function reconcile(ours: Required<TallyReports>, tally: TallyReports): Difference[] {
  return [
    ...compareMaps("trialBalance", ours.trialBalance, tally.trialBalance, [["balance", (v) => v]]),
    ...compareMaps("stockSummary", ours.stockSummary, tally.stockSummary, [
      ["quantity", (v) => v.quantity],
      ["value", (v) => v.value],
    ]),
    ...compareMaps("outstanding", ours.outstanding, tally.outstanding, [["pending", (v) => v]]),
  ];
}

/** The differences as text for people to read. */
export function formatDifferences(differences: readonly Difference[]): string {
  if (differences.length === 0) return "No differences: our reports match Tally's to the paisa.";
  const show = (d: Difference, value: number) =>
    d.field === "quantity" ? formatQuantity(quantity(value)) : formatRupees(paise(value));
  return differences
    .map(
      (d) =>
        `${d.report}: ${d.name}: ${d.field} is ${show(d, d.ours)}, Tally has ${show(d, d.tally)} (off by ${show(d, d.ours - d.tally)})`,
    )
    .join("\n");
}
