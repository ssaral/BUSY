/** Tally vouchers to ours: accounting vouchers, invoices, stock vouchers, notes and orders. */
import {
  add,
  type BillAllocation,
  buildInvoice,
  type Company,
  type ComputedItemLine,
  type DocumentState,
  type InvoiceContent,
  type InvoiceInput,
  type ItemLineInput,
  isInvoiceType,
  isUnder,
  type Ledger,
  lineValue,
  type MadeBy,
  type Masters,
  movementsOf,
  nameKey,
  type Order,
  type OrderLine,
  openingMovements,
  oppositeSide,
  PARTY_SIDE,
  type Paise,
  type Quantity,
  type Rate,
  rateFromAmount,
  type SourceLine,
  type StockDocument,
  type StockItem,
  type StockMovement,
  type StockVoucher,
  type StockVoucherContent,
  stockAt,
  toBaseQuantity,
  type Voucher,
  type VoucherContent,
  type VoucherLine,
  type VoucherType,
  validateOrder,
  validateStockVoucher,
  validateVoucher,
} from "@distro/core";
import { childrenOf, findAll, textOf, type XmlNode } from "../xml.ts";
import type { IdLinker } from "./external-ids.ts";
import {
  type BatchFinder,
  byName,
  describe,
  type ImportedMasters,
  MAIN_GODOWN,
  masterName,
} from "./import-masters.ts";
import type { IssueLog } from "./issues.ts";
import {
  amount,
  date,
  flag,
  percentBp,
  periodEnd,
  quantityWithUnit,
  rateWithUnit,
  reference,
  TallyValueError,
  toSide,
} from "./values.ts";

export interface ImportedVouchers {
  readonly vouchers: Voucher[];
  readonly stockVouchers: StockVoucher[];
  readonly orders: Order[];
}

type OurType = VoucherType | StockVoucherContent["type"] | Order["type"];

/** Tally's built-in voucher types that we support. */
export const TALLY_VOUCHER_TYPES: Readonly<Record<OurType, string>> = {
  sales: "Sales",
  purchase: "Purchase",
  receipt: "Receipt",
  payment: "Payment",
  journal: "Journal",
  contra: "Contra",
  creditNote: "Credit Note",
  debitNote: "Debit Note",
  stockJournal: "Stock Journal",
  physicalStock: "Physical Stock",
  deliveryNote: "Delivery Note",
  receiptNote: "Receipt Note",
  salesOrder: "Sales Order",
  purchaseOrder: "Purchase Order",
};
const ourTypes = new Map(
  Object.entries(TALLY_VOUCHER_TYPES).map(([ours, tally]) => [nameKey(tally), ours as OurType]),
);

/** Resolves custom voucher types, such as "Sales GST", through their parent types. */
function typeResolver(root: XmlNode): (name: string) => OurType | undefined {
  const parents = new Map(
    findAll(root, "VOUCHERTYPE").map((t) => [nameKey(masterName(t)), textOf(t, "PARENT") ?? ""]),
  );
  return (name) => {
    let current = nameKey(name);
    for (let step = 0; step < 10; step++) {
      const found = ourTypes.get(current);
      if (found) return found;
      current = nameKey(parents.get(current) ?? "");
    }
    return undefined;
  };
}

const SCOPE = "Nothing was imported for this voucher";

/** Everything a single voucher reader needs. */
interface Context {
  readonly masters: Masters;
  readonly ledgers: ReadonlyMap<string, Ledger>;
  readonly items: ReadonlyMap<string, StockItem>;
  readonly unitIds: ReadonlyMap<string, string>;
  readonly godownIds: ReadonlyMap<string, string>;
  readonly batchFor: BatchFinder;
  /** Note lines by tracking number and item, to join invoices to the notes that moved the goods. */
  readonly notes: Map<string, SourceLine>;
  readonly log: IssueLog;
}

function find<T>(map: ReadonlyMap<string, T>, name: string | undefined, tag: string): T {
  const found = name === undefined ? undefined : map.get(nameKey(name));
  if (found === undefined) throw new TallyValueError(tag, `${name ?? ""} (not in the masters)`);
  return found;
}

const positive = <N extends number>(value: N): N => Math.abs(value) as N;

interface StockLine {
  readonly item: StockItem;
  readonly line: ItemLineInput;
  /** Line value exactly as Tally has it. Always positive. */
  readonly value: Paise;
  readonly inward: boolean;
  readonly tracking?: string;
}

/** Reads one inventory entry. Each godown and batch in it becomes a line of its own. */
function readStockEntry(
  entry: XmlNode,
  on: VoucherContent["date"],
  nextLine: () => string,
  c: Context,
): StockLine[] {
  const item = find(c.items, textOf(entry, "STOCKITEMNAME"), "STOCKITEMNAME");
  const allocations = childrenOf(entry, "BATCHALLOCATIONS.LIST");
  const price = rateWithUnit(entry, "RATE");
  const discount = percentBp(entry, "DISCOUNT") ?? 0;
  return (allocations.length > 0 ? allocations : [entry]).flatMap((part) => {
    const moved = quantityWithUnit(part, "ACTUALQTY") ?? quantityWithUnit(part, "BILLEDQTY");
    if (!moved || moved.quantity === 0) return [];
    const billed = quantityWithUnit(part, "BILLEDQTY") ?? moved;
    const signed =
      amount(part, "AMOUNT") ?? (allocations.length > 1 ? undefined : amount(entry, "AMOUNT"));
    const value = positive(signed ?? (0 as Paise));
    const unitId = moved.unit === "" ? item.baseUnitId : find(c.unitIds, moved.unit, "ACTUALQTY");
    const quantity = positive(moved.quantity);
    const sameUnit =
      price !== undefined && (price.unit === "" || nameKey(price.unit) === nameKey(moved.unit));
    const plain = {
      quantity,
      rate: positive(price?.rate ?? (0 as Rate)),
      ...(discount > 0 ? { discountBp: discount } : {}),
    };
    // Free goods, prices in another unit and hand-typed amounts: work the price out from the value.
    const usePrice =
      sameUnit && positive(billed.quantity) === quantity && lineValue(plain) === value;
    const godownName = reference(part, "GODOWNNAME") ?? MAIN_GODOWN;
    const batchId = c.batchFor(item, part, on);
    const tracking = reference(part, "TRACKINGNUMBER");
    const line: ItemLineInput = {
      lineId: nextLine(),
      itemId: item.id,
      godownId: find(c.godownIds, godownName, "GODOWNNAME"),
      ...(batchId === undefined ? {} : { batchId }),
      unitId,
      ...(usePrice ? plain : { quantity, rate: rateFromAmount(value, quantity) }),
    };
    const inward = flag(entry, "ISDEEMEDPOSITIVE");
    return [{ item, line, value, inward, ...(tracking === undefined ? {} : { tracking }) }];
  });
}

const BILL_KINDS: Readonly<Record<string, BillAllocation["kind"]>> = {
  "new ref": "new",
  "agst ref": "against",
  advance: "advance",
  "on account": "onAccount",
};

function readBills(
  entry: XmlNode,
  line: VoucherLine,
  on: VoucherContent["date"],
): BillAllocation[] {
  const bills = childrenOf(entry, "BILLALLOCATIONS.LIST").flatMap((bill): BillAllocation[] => {
    const signed = amount(bill, "AMOUNT");
    if (!signed) return [];
    const part = toSide(signed);
    if (part.side !== line.side) throw new TallyValueError("BILLALLOCATIONS.LIST", "mixed sides");
    const typeName = textOf(bill, "BILLTYPE") ?? "On Account";
    const kind = BILL_KINDS[nameKey(typeName)];
    if (!kind) throw new TallyValueError("BILLTYPE", typeName);
    if (kind === "onAccount") return [{ kind, amount: part.amount }];
    const ref = textOf(bill, "NAME") ?? "";
    if (kind !== "new") return [{ kind, ref, amount: part.amount }];
    const dueDate = periodEnd(bill, "BILLCREDITPERIOD", on);
    return [{ kind, ref, amount: part.amount, ...(dueDate ? { dueDate } : {}) }];
  });
  // Tally leaves the list out when everything is on account.
  return bills.length > 0 ? bills : [{ kind: "onAccount", amount: line.amount }];
}

function readLedgerLines(node: XmlNode, on: VoucherContent["date"], c: Context): VoucherLine[] {
  const entries = [
    ...childrenOf(node, "ALLLEDGERENTRIES.LIST"),
    ...childrenOf(node, "LEDGERENTRIES.LIST"),
  ];
  const lines = entries.flatMap((entry): VoucherLine[] => {
    const signed = amount(entry, "AMOUNT");
    if (!signed) return [];
    const ledger = find(c.ledgers, textOf(entry, "LEDGERNAME"), "LEDGERNAME");
    const line: VoucherLine = { ledgerId: ledger.id, ...toSide(signed) };
    const billWise = ledger.billWise && c.masters.company.features.billWise;
    return [billWise ? { ...line, bills: readBills(entry, line, on) } : line];
  });
  // In invoice mode the sales or purchase ledger is named inside each stock line.
  const trading = new Map<string, Paise>();
  for (const entry of inventoryEntries(node)) {
    for (const allocation of childrenOf(entry, "ACCOUNTINGALLOCATIONS.LIST")) {
      const signed = amount(allocation, "AMOUNT");
      if (!signed) continue;
      const ledger = find(c.ledgers, textOf(allocation, "LEDGERNAME"), "LEDGERNAME");
      trading.set(ledger.id, add(trading.get(ledger.id) ?? (0 as Paise), signed));
    }
  }
  for (const [ledgerId, signed] of trading) {
    if (signed !== 0) lines.push({ ledgerId, ...toSide(signed) });
  }
  return lines;
}

const inventoryEntries = (node: XmlNode): XmlNode[] => [
  ...childrenOf(node, "ALLINVENTORYENTRIES.LIST"),
  ...childrenOf(node, "INVENTORYENTRIES.LIST"),
];

const linesKey = (lines: readonly VoucherLine[]) =>
  lines
    .map((l) => `${l.ledgerId}|${l.side}|${l.amount}`)
    .sort()
    .join(";");

/**
 * Joins Tally's stock lines to its ledger lines as one of our invoices. Tally's own amounts always
 * win: when our tax or rounding differs, that is reported but the books stay as Tally had them.
 */
function readInvoice(
  content: VoucherContent,
  stock: StockLine[],
  c: Context,
  record: string,
): VoucherContent {
  const { type, partyLedgerId, lines } = content;
  if (stock.length === 0 || !isInvoiceType(type) || partyLedgerId === undefined) return content;
  const { tree } = c.masters;
  const partyLine = lines.find((l) => l.ledgerId === partyLedgerId && l.side === PARTY_SIDE[type]);
  const selling = type === "sales" || type === "creditNote";
  const others = lines
    .filter((l) => l !== partyLine)
    .map((line) => ({ line, ledger: c.masters.ledgers.get(line.ledgerId) }));
  const isTrading = (ledger: Ledger | undefined) =>
    ledger !== undefined &&
    isUnder(tree, ledger.groupId, selling ? "salesAccounts" : "purchaseAccounts");
  const trading = others.find((o) => isTrading(o.ledger));
  if (!partyLine || !trading) {
    c.log.add("warning", "STOCK_NOT_IMPORTED", record, "No party or sales/purchase line was found");
    return content;
  }
  const charges = others
    .filter(
      (o) =>
        !isTrading(o.ledger) && !o.ledger?.purpose && o.line.side === oppositeSide(partyLine.side),
    )
    .map((o) => ({
      ledgerId: o.line.ledgerId,
      amount: o.line.amount,
      tax: { taxability: "nonGst" as const, rateBp: 0 },
    }));
  const items = stock.map(({ line, tracking, value }): ItemLineInput => {
    const key = `${nameKey(tracking ?? "")}|${line.itemId}|${line.batchId ?? ""}`;
    const source = tracking === undefined ? undefined : c.notes.get(key);
    if (tracking !== undefined && !source) {
      c.log.add(
        "warning",
        "NOTE_NOT_FOUND",
        record,
        `${tracking}: stock moved by the invoice instead`,
      );
    }
    // An item with no GST rate in Tally's masters is read as untaxed; any tax shows as a difference.
    const item = c.masters.items.get(line.itemId);
    const untaxed =
      item?.taxRates.length === 0 ? { tax: { taxability: "nonGst" as const, rateBp: 0 } } : {};
    return {
      ...line,
      ...untaxed,
      ...(source ? { source } : {}),
      ...(value === 0 ? { rate: 0 as Rate } : {}),
    };
  });
  const input: InvoiceInput = {
    type,
    date: content.date,
    partyLedgerId,
    tradingLedgerId: trading.line.ledgerId,
    items,
    ...(charges.length > 0 ? { charges } : {}),
    ...(content.reference === undefined ? {} : { reference: content.reference }),
    ...(content.referenceDate === undefined ? {} : { referenceDate: content.referenceDate }),
    ...(content.narration === undefined ? {} : { narration: content.narration }),
    ...(partyLine.bills ? { bills: partyLine.bills } : {}),
  };
  let built = buildInvoice({ ...input, billTotal: partyLine.amount }, c.masters);
  if (!built.ok) {
    // Too far from Tally's total: build without its total and bills, just for the stock lines.
    const { bills: _, ...withoutBills } = input;
    built = buildInvoice({ ...withoutBills, billRef: "-" }, c.masters);
  }
  if (!built.ok) {
    c.log.add("warning", "STOCK_NOT_IMPORTED", record, describe(built.error));
    return content;
  }
  const { invoice } = built.value;
  const exact = linesKey(built.value.lines) === linesKey(lines);
  if (!exact) c.log.add("warning", "TAX_DIFFERS_FROM_TALLY", record, "Tally's amounts were kept");
  const computed = invoice.items.map(
    (line, i): ComputedItemLine => ({
      ...line,
      taxableValue: stock[i]?.value ?? line.taxableValue,
    }),
  );
  const result: InvoiceContent = {
    ...content,
    type,
    partyLedgerId,
    invoice: { ...invoice, items: computed, total: partyLine.amount },
  };
  return result;
}

function base(item: StockItem, line: ItemLineInput): Quantity {
  return toBaseQuantity(item, line.quantity, line.unitId) ?? line.quantity;
}

/** Pairs goods out of one godown with the same goods into another; the rest are adjustments. */
function readStockJournal(
  node: XmlNode,
  header: { date: VoucherContent["date"] },
  nextLine: () => string,
  c: Context,
): StockVoucherContent {
  const read = (tag: string) =>
    childrenOf(node, tag).flatMap((e) => readStockEntry(e, header.date, nextLine, c));
  const loose = inventoryEntries(node).flatMap((e) => readStockEntry(e, header.date, nextLine, c));
  const incoming = [...read("INVENTORYENTRIESIN.LIST"), ...loose.filter((l) => l.inward)];
  const outgoing = [...read("INVENTORYENTRIESOUT.LIST"), ...loose.filter((l) => !l.inward)];
  const place = ({ line }: StockLine) => ({
    lineId: line.lineId,
    itemId: line.itemId,
    ...(line.batchId === undefined ? {} : { batchId: line.batchId }),
  });
  const transfers = [];
  const unpaired: StockLine[] = [];
  for (const into of incoming) {
    const index = outgoing.findIndex(
      (o) =>
        o.line.itemId === into.line.itemId &&
        o.line.batchId === into.line.batchId &&
        o.line.godownId !== into.line.godownId &&
        base(o.item, o.line) === base(into.item, into.line),
    );
    const from = outgoing[index];
    if (!from) {
      unpaired.push(into);
      continue;
    }
    outgoing.splice(index, 1);
    transfers.push({
      ...place(into),
      fromGodownId: from.line.godownId,
      toGodownId: into.line.godownId,
      quantity: base(into.item, into.line),
    });
  }
  const adjustment = (l: StockLine, direction: "in" | "out") => {
    const quantity = base(l.item, l.line);
    const priced = direction === "in" && l.value > 0;
    return {
      ...place(l),
      godownId: l.line.godownId,
      direction,
      quantity,
      ...(priced ? { rate: rateFromAmount(l.value, quantity) } : {}),
    };
  };
  return {
    type: "stockJournal",
    ...header,
    transfers,
    adjustments: [
      ...outgoing.map((l) => adjustment(l, "out")),
      ...unpaired.map((l) => adjustment(l, "in")),
    ],
  };
}

const STOCK_TYPES = new Set<OurType>([
  "stockJournal",
  "physicalStock",
  "deliveryNote",
  "receiptNote",
]);
/** Notes come first so invoices can find them. Counts come last: they need the stock before them. */
const ORDER_OF_READING = (type: OurType) =>
  type === "deliveryNote" || type === "receiptNote" ? 0 : type === "physicalStock" ? 2 : 1;

/** Reads every voucher in the file, against masters read from the same or an earlier file. */
export function importVouchers(
  root: XmlNode,
  company: Company,
  imported: ImportedMasters,
  batchFor: BatchFinder,
  linker: IdLinker,
  log: IssueLog,
  made: MadeBy,
): ImportedVouchers {
  const masters: Masters = {
    company,
    tree: imported.tree,
    ledgers: imported.ledgers,
    units: imported.units,
    items: imported.items,
    godowns: imported.godowns,
    batches: imported.batches,
  };
  const ids = (records: Map<string, { id: string }>) =>
    new Map([...records].map(([name, record]) => [name, record.id]));
  const c: Context = {
    masters,
    ledgers: byName(imported.ledgers.values()),
    items: byName(imported.items.values()),
    unitIds: ids(byName(imported.units.values())),
    godownIds: ids(byName(imported.godowns.values())),
    batchFor,
    notes: new Map(),
    log,
  };
  const typeOf = typeResolver(root);
  const result: ImportedVouchers = { vouchers: [], stockVouchers: [], orders: [] };
  const movements: StockMovement[] = [];

  const work = findAll(root, "VOUCHER").flatMap((node, index) => {
    const typeName = textOf(node, "VOUCHERTYPENAME") ?? node.attributes.VCHTYPE ?? "";
    const number = textOf(node, "VOUCHERNUMBER") ?? "";
    const dateText = textOf(node, "DATE") ?? "";
    const record = `VOUCHER ${typeName} "${number}" of ${dateText}`;
    if (flag(node, "ISOPTIONAL")) {
      log.add(
        "warning",
        "OPTIONAL_VOUCHER_SKIPPED",
        record,
        "Optional vouchers do not affect Tally's books",
      );
      return [];
    }
    const type = typeOf(typeName);
    if (!type) {
      log.add("error", "VOUCHER_TYPE_NOT_SUPPORTED", record, SCOPE);
      return [];
    }
    return [{ node, index, type, number, dateText, record }];
  });
  work.sort((a, b) => {
    const order = ORDER_OF_READING(a.type) - ORDER_OF_READING(b.type);
    return (
      order || (a.dateText < b.dateText ? -1 : a.dateText > b.dateText ? 1 : a.index - b.index)
    );
  });

  for (const { node, type, number, record } of work) {
    log.attempt(record, () => {
      const on = date(node, "DATE");
      if (on === undefined) throw new TallyValueError("DATE", "");
      const cancelled = flag(node, "ISCANCELLED");
      const own = textOf(node, "GUID") ?? node.attributes.REMOTEID;
      const state: DocumentState = {
        id: linker.idFor("voucher", own ?? `${type}|${on}|${number}`),
        companyId: company.id,
        version: 1,
        status: cancelled ? "cancelled" : "posted",
        number: number === "" ? "-" : number,
        made,
      };
      const partyName = reference(node, "PARTYLEDGERNAME");
      const party = partyName === undefined ? undefined : c.ledgers.get(nameKey(partyName));
      const ref = textOf(node, "REFERENCE");
      const refDate = date(node, "REFERENCEDATE");
      const narration = textOf(node, "NARRATION");
      const header = {
        date: on,
        ...(ref === undefined ? {} : { reference: ref }),
        ...(narration === undefined ? {} : { narration }),
      };
      let lineCount = 0;
      const nextLine = () => String(++lineCount);
      const stockLines = (entries: XmlNode[]) =>
        entries.flatMap((e) => readStockEntry(e, on, nextLine, c));

      if (STOCK_TYPES.has(type)) {
        let content: StockVoucherContent;
        if (type === "stockJournal") {
          content = readStockJournal(node, header, nextLine, c);
        } else if (type === "physicalStock") {
          const before = [...openingMovements(masters), ...movements];
          const counts = stockLines(inventoryEntries(node)).map(({ item, line }) => {
            const place = {
              itemId: line.itemId,
              godownId: line.godownId,
              ...(line.batchId === undefined ? {} : { batchId: line.batchId }),
            };
            const booked = stockAt(before, place, on);
            return { lineId: line.lineId, ...place, counted: base(item, line), booked };
          });
          content = { type, ...header, counts };
        } else {
          if (!party) throw new TallyValueError("PARTYLEDGERNAME", partyName ?? "");
          const lines = stockLines(inventoryEntries(node));
          content = {
            type: type === "deliveryNote" ? type : "receiptNote",
            ...header,
            partyLedgerId: party.id,
            items: lines.map((l) => l.line),
          };
          if (!cancelled) {
            for (const { line, tracking } of lines) {
              const key = `${nameKey(tracking ?? number)}|${line.itemId}|${line.batchId ?? ""}`;
              c.notes.set(key, { documentId: state.id, lineId: line.lineId, kind: "note" });
            }
          }
        }
        const checked = validateStockVoucher(content, masters);
        if (!checked.ok && !cancelled) {
          log.add("error", "VOUCHER_REJECTED", record, describe(checked.error));
          return;
        }
        const voucher: StockVoucher = { ...content, ...state };
        result.stockVouchers.push(voucher);
        if (!cancelled) movements.push(...movementsOf(voucher, masters));
        return;
      }

      if (type === "salesOrder" || type === "purchaseOrder") {
        if (!party) throw new TallyValueError("PARTYLEDGERNAME", partyName ?? "");
        const entries = inventoryEntries(node);
        const lines = stockLines(entries).map(({ line }): OrderLine => {
          const { lineId, itemId, unitId, quantity, rate, discountBp, godownId } = line;
          return {
            lineId,
            itemId,
            unitId,
            quantity,
            rate,
            godownId,
            ...(discountBp === undefined ? {} : { discountBp }),
          };
        });
        const due = entries.flatMap((e) => findAll(e, "BATCHALLOCATIONS.LIST"))[0];
        const dueDate = due && periodEnd(due, "ORDERDUEDATE", on);
        const order: Order = {
          type,
          ...header,
          partyLedgerId: party.id,
          lines,
          ...(dueDate ? { dueDate } : {}),
          ...state,
        };
        const checked = validateOrder(order, masters);
        if (checked.ok || cancelled) result.orders.push(order);
        else log.add("error", "VOUCHER_REJECTED", record, describe(checked.error));
        return;
      }

      const lines = readLedgerLines(node, on, c);
      const content: VoucherContent = {
        type: type as VoucherType,
        ...header,
        ...(refDate ? { referenceDate: refDate } : {}),
        ...(party ? { partyLedgerId: party.id } : {}),
        lines,
      };
      if (!cancelled) {
        const checked = validateVoucher(content, masters);
        if (!checked.ok) {
          const broken = checked.error.some((e) => BREAKS_BOOKS.has(e.code));
          log.add(
            broken ? "error" : "warning",
            broken ? "VOUCHER_REJECTED" : "VOUCHER_UNUSUAL",
            record,
            describe(checked.error),
          );
          if (broken) return;
        }
      }
      const nested = [
        ...childrenOf(node, "ALLLEDGERENTRIES.LIST"),
        ...childrenOf(node, "LEDGERENTRIES.LIST"),
      ].flatMap((e) => childrenOf(e, "INVENTORYALLOCATIONS.LIST"));
      const stock = stockLines([...inventoryEntries(node), ...nested]);
      const voucher: Voucher = {
        ...(cancelled ? content : readInvoice(content, stock, c, record)),
        ...state,
      };
      result.vouchers.push(voucher);
      if (!cancelled) movements.push(...movementsOf(voucher as StockDocument, masters));
    });
  }
  return result;
}

/**
 * Problems that would damage the books. Others, such as cash in a journal, are allowed in Tally
 * but not in ours, so they come in with a warning.
 */
const BREAKS_BOOKS = new Set<string>([
  "TOO_FEW_LINES",
  "NON_POSITIVE_AMOUNT",
  "UNBALANCED",
  "LEDGER_NOT_FOUND",
  "BEFORE_BOOKS_BEGIN",
  "BILLS_DO_NOT_ADD_UP",
  "BILL_AMOUNT_INVALID",
]);
