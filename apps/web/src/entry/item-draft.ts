/** What a user has typed so far in a document with items, and turning it into a request. */
import type { AnyDocument, DocumentInput, DocumentType } from "@distro/api";
import {
  buildInvoice,
  type ChargeInput,
  type CompanyMasters,
  type DateOnly,
  defaultGodown,
  type InvoiceDetails,
  type ItemLineInput,
  isInvoice,
  type LineTax,
  lineValue,
  type OrderLine,
  type Paise,
  type Quantity,
  type Rate,
  type SourceLine,
  type StockItem,
  suggestPrice,
  sum,
  taxRateOn,
  type Voucher,
} from "@distro/core";
import { explainReason } from "../messages.ts";
import { ids } from "../workspace.tsx";

export type ItemDocumentType =
  | "sales"
  | "purchase"
  | "creditNote"
  | "debitNote"
  | "deliveryNote"
  | "receiptNote"
  | "salesOrder"
  | "purchaseOrder";

export const isOrderType = (type: DocumentType): type is "salesOrder" | "purchaseOrder" =>
  type === "salesOrder" || type === "purchaseOrder";
export const isNoteType = (type: DocumentType): type is "deliveryNote" | "receiptNote" =>
  type === "deliveryNote" || type === "receiptNote";
/** Whether goods go to a customer, or come from a supplier. */
export const isSelling = (type: DocumentType): boolean =>
  ["sales", "creditNote", "deliveryNote", "salesOrder"].includes(type);

export interface ItemRow {
  readonly lineId: string;
  readonly itemId?: string | undefined;
  readonly unitId?: string | undefined;
  readonly quantity?: Quantity | undefined;
  readonly rate?: Rate | undefined;
  readonly discountBp?: number | undefined;
  readonly godownId?: string | undefined;
  readonly batchId?: string | undefined;
  readonly source?: SourceLine | undefined;
  readonly tax?: LineTax | undefined;
  /** The user typed this price, so it is never replaced by a suggestion. */
  readonly ownPrice?: boolean;
}
export interface ChargeRow {
  readonly key: string;
  readonly ledgerId?: string | undefined;
  readonly amount?: Paise | undefined;
  readonly rateBp?: number | undefined;
}
export interface ItemDraft {
  readonly type: ItemDocumentType;
  readonly date: DateOnly | undefined;
  readonly partyLedgerId: string | undefined;
  readonly tradingLedgerId: string | undefined;
  readonly reference: string;
  readonly referenceDate: DateOnly | undefined;
  readonly dueDate: DateOnly | undefined;
  readonly narration: string;
  readonly rows: readonly ItemRow[];
  readonly charges: readonly ChargeRow[];
  readonly reverseCharge: boolean;
  readonly deliveryStateCode: string;
  readonly deliveryAddress: string;
  readonly billTotal: Paise | undefined;
  readonly closedShort: boolean;
}

export const emptyRow = (): ItemRow => ({ lineId: ids.next() });
export const emptyCharge = (): ChargeRow => ({ key: ids.next() });

export function emptyItemDraft(
  type: ItemDocumentType,
  date: DateOnly,
  tradingLedgerId: string | undefined,
): ItemDraft {
  return {
    type,
    date,
    partyLedgerId: undefined,
    tradingLedgerId,
    reference: "",
    referenceDate: undefined,
    dueDate: undefined,
    narration: "",
    rows: [emptyRow()],
    charges: [],
    reverseCharge: false,
    deliveryStateCode: "",
    deliveryAddress: "",
    billTotal: undefined,
    closedShort: false,
  };
}

/** The draft that would produce an existing document, for altering it. */
export function itemDraftFrom(
  document: AnyDocument,
  type: ItemDocumentType,
): ItemDraft | undefined {
  const base = emptyItemDraft(type, document.date, undefined);
  const { reference = "", narration = "" } = document;
  if (isOrderType(document.type) && "lines" in document) {
    const order = document as Extract<AnyDocument, { type: "salesOrder" | "purchaseOrder" }>;
    return {
      ...base,
      reference,
      narration,
      partyLedgerId: order.partyLedgerId,
      dueDate: order.dueDate,
      closedShort: order.closedShort ?? false,
      rows: [...order.lines.map((l) => ({ ...l, ownPrice: true })), emptyRow()],
    };
  }
  if (document.type === "deliveryNote" || document.type === "receiptNote") {
    const rows = [...document.items.map((l) => ({ ...l, ownPrice: true })), emptyRow()];
    return { ...base, reference, narration, partyLedgerId: document.partyLedgerId, rows };
  }
  const voucher = document as Voucher;
  if (!isInvoice(voucher)) return undefined;
  const { input } = voucher.invoice;
  return {
    ...base,
    reference,
    narration,
    partyLedgerId: input.partyLedgerId,
    tradingLedgerId: input.tradingLedgerId,
    referenceDate: input.referenceDate,
    rows: [...input.items.map((l) => ({ ...l, ownPrice: true })), emptyRow()],
    charges: (input.charges ?? []).map((c) => ({
      key: ids.next(),
      ledgerId: c.ledgerId,
      amount: c.amount,
      rateBp: c.tax.rateBp,
    })),
    reverseCharge: input.reverseCharge ?? false,
    deliveryStateCode: input.deliveryStateCode ?? "",
    deliveryAddress: input.deliveryAddress ?? "",
    billTotal: input.billTotal,
  };
}

/** Units an item can be entered in. */
export const unitsOf = (item: StockItem | undefined): string[] =>
  item ? [item.baseUnitId, ...(item.alternateUnit ? [item.alternateUnit.unitId] : [])] : [];

/**
 * Applies a change to one row, filling in what follows from it: the unit, the godown and a price
 * from the customer's price list. Always leaves an empty row at the end.
 */
export function changeRow(
  draft: ItemDraft,
  lineId: string,
  change: Partial<ItemRow>,
  masters: CompanyMasters,
): ItemDraft {
  const rows = draft.rows.map((row): ItemRow => {
    if (row.lineId !== lineId) return row;
    let next: ItemRow = { ...row, ...change };
    const item = masters.items.get(next.itemId ?? "");
    if ("itemId" in change && change.itemId !== row.itemId) {
      next = {
        lineId,
        itemId: change.itemId,
        unitId: item?.baseUnitId,
        quantity: row.quantity,
        godownId: row.godownId ?? defaultGodown(masters.godowns)?.id,
      };
    }
    if ("rate" in change) next = { ...next, ownPrice: change.rate !== undefined };
    if (!item || next.ownPrice || !next.unitId || !draft.date || "discountBp" in change)
      return next;
    if (!isSelling(draft.type)) {
      return next.rate === undefined &&
        item.standardCost !== undefined &&
        next.unitId === item.baseUnitId
        ? { ...next, rate: item.standardCost }
        : next;
    }
    const party = masters.ledgers.get(draft.partyLedgerId ?? "");
    const quantity = next.quantity ?? (0 as Quantity);
    const price = suggestPrice(item, party, masters.prices.values(), {
      date: draft.date,
      quantity,
      unitId: next.unitId,
    });
    return price ? { ...next, rate: price.rate, discountBp: price.discountBp || undefined } : next;
  });
  return { ...draft, rows: rows.at(-1)?.itemId === undefined ? rows : [...rows, emptyRow()] };
}

const optional = <K extends string, V>(key: K, value: V | undefined | "") =>
  (value === undefined || value === "" ? {} : { [key]: value }) as { [k in K]?: V };

export interface Prepared {
  readonly input?: DocumentInput;
  readonly problems: readonly string[];
  readonly invoice?: InvoiceDetails;
  /** Before tax. */
  readonly goods: Paise;
}

/** Checks a draft with the engine. Runs on every keystroke, so totals are always current. */
export function prepareItems(draft: ItemDraft, masters: CompanyMasters): Prepared {
  const problems: string[] = [];
  const { type, date, partyLedgerId, tradingLedgerId } = draft;
  const used = draft.rows.filter((r) => r.itemId !== undefined);
  const lines: ItemLineInput[] = [];
  used.forEach((row, i) => {
    const {
      lineId,
      itemId = "",
      unitId = "",
      quantity,
      rate,
      godownId,
      batchId,
      source,
      tax,
    } = row;
    if (quantity === undefined || quantity <= 0) problems.push(`Line ${i + 1}: Enter a quantity.`);
    if (rate === undefined) problems.push(`Line ${i + 1}: Enter a rate.`);
    lines.push({
      lineId,
      itemId,
      unitId,
      quantity: quantity ?? (0 as Quantity),
      rate: rate ?? (0 as Rate),
      godownId: godownId ?? defaultGodown(masters.godowns)?.id ?? "",
      ...optional("batchId", batchId),
      ...optional("discountBp", row.discountBp),
      ...optional("source", source),
      ...optional("tax", tax),
    });
  });
  const goods = sum(lines.filter((l) => l.quantity > 0).map(lineValue));
  if (date === undefined) problems.push("Enter the date.");
  if (partyLedgerId === undefined) problems.push("Choose the party.");
  if (lines.length === 0) problems.push("Enter at least one item.");
  const charges = draft.charges.filter((c) => c.ledgerId !== undefined || c.amount !== undefined);
  charges.forEach((c, i) => {
    if (c.ledgerId === undefined || c.amount === undefined)
      problems.push(`Charge ${i + 1}: Choose a ledger and enter an amount.`);
  });
  const trades = !isOrderType(type) && !isNoteType(type);
  if (trades && tradingLedgerId === undefined)
    problems.push(`Choose the ${isSelling(type) ? "sales" : "purchase"} ledger.`);
  if (problems.length > 0 || date === undefined || partyLedgerId === undefined)
    return { problems, goods };

  const header = {
    date,
    partyLedgerId,
    ...optional("reference", draft.reference.trim()),
    ...optional("narration", draft.narration.trim()),
  };
  if (isOrderType(type)) {
    const orderLines = lines.map(
      ({ batchId: _b, source: _s, tax: _t, ...line }): OrderLine => line,
    );
    const content = {
      type,
      ...header,
      lines: orderLines,
      ...optional("dueDate", draft.dueDate),
      ...(draft.closedShort ? { closedShort: true } : {}),
    };
    return { input: { form: "order", content }, problems, goods };
  }
  if (isNoteType(type))
    return {
      input: { form: "stock", content: { type, ...header, items: lines } },
      problems,
      goods,
    };

  const content = {
    type,
    ...header,
    tradingLedgerId: tradingLedgerId ?? "",
    items: lines,
    ...optional("referenceDate", draft.referenceDate),
    ...(charges.length === 0
      ? {}
      : {
          charges: charges.map(
            ({ ledgerId = "", amount = 0 as Paise, rateBp = 0 }): ChargeInput => ({
              ledgerId,
              amount,
              tax: { taxability: rateBp > 0 ? "taxable" : "exempt", rateBp },
            }),
          ),
        }),
    ...(draft.reverseCharge ? { reverseCharge: true } : {}),
    ...optional("deliveryStateCode", draft.deliveryStateCode),
    ...optional("deliveryAddress", draft.deliveryAddress.trim()),
    ...optional("billTotal", draft.billTotal),
  };
  // The server does this again with the real number; here it shows the totals.
  const built = buildInvoice({ ...content, billRef: "new" }, masters);
  if (!built.ok) return { problems: [...new Set(built.error.map(explainReason))], goods };
  return { input: { form: "invoice", content }, problems, invoice: built.value.invoice, goods };
}

/** The GST rate an item has on the document's date, for showing beside it. */
export const taxLabel = (
  row: ItemRow,
  date: DateOnly | undefined,
  masters: CompanyMasters,
): string => {
  const item = masters.items.get(row.itemId ?? "");
  const tax = row.tax ?? (item && date ? taxRateOn(item, date) : undefined);
  if (!tax) return "";
  return tax.taxability === "taxable"
    ? `${tax.rateBp / 100}%`
    : { nilRated: "Nil", exempt: "Exempt", nonGst: "Non-GST" }[tax.taxability];
};
