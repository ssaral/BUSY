/**
 * Sales and purchase orders: promises that never touch accounts or stock (docs/RULES.md R7).
 * They matter only once converted into a note or an invoice, in full or in part.
 */
import type { DateOnly } from "./dates.ts";
import type { IdGenerator } from "./ids.ts";
import { isInvoice } from "./invoice.ts";
import {
  checkItemLines,
  type ItemLineError,
  type ItemLineInput,
  lineValue,
  type SourceLine,
} from "./item-lines.ts";
import type { Masters } from "./masters.ts";
import { divideRoundHalfAwayFromZero, multiplyRatio, type Paise, sum } from "./money.ts";
import {
  addQuantity,
  type Quantity,
  quantity,
  type Rate,
  rate,
  scaleQuantity,
  ZERO_QUANTITY,
} from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";
import { toBaseQuantity } from "./stock-items.ts";
import type { StockDocument } from "./stock-movements.ts";
import { baseQuantityOf, type NoteContent } from "./stock-vouchers.ts";
import { fitsUnit } from "./units.ts";
import { type DocumentState, effectiveVouchers } from "./voucher-lifecycle.ts";

export type OrderType = "salesOrder" | "purchaseOrder";

export interface OrderLine {
  readonly lineId: string;
  readonly itemId: string;
  readonly unitId: string;
  readonly quantity: Quantity;
  readonly rate: Rate;
  readonly discountBp?: number;
  /** Where the goods should come from or go to, if already known. */
  readonly godownId?: string;
}

export interface OrderContent {
  readonly type: OrderType;
  readonly date: DateOnly;
  readonly partyLedgerId: string;
  readonly lines: readonly OrderLine[];
  readonly dueDate?: DateOnly;
  readonly reference?: string;
  readonly narration?: string;
  /** The rest will not be supplied. */
  readonly closedShort?: boolean;
  /** The user who booked it in the field. */
  readonly salespersonId?: string;
}

export type Order = OrderContent & DocumentState;

export type OrderError =
  | ItemLineError
  | { readonly code: "ORDER_EMPTY" }
  | { readonly code: "PARTY_NOT_FOUND"; readonly ledgerId: string }
  | { readonly code: "DUE_BEFORE_ORDER" };

/** Batches are chosen when goods leave, so orders do not ask for them. */
const NOT_NEEDED_YET = new Set<string>(["BATCH_REQUIRED"]);

/** Validates an order. Godown and batch are optional until the goods move. */
export function validateOrder<C extends OrderContent>(
  order: C,
  masters: Masters,
): Result<C, readonly OrderError[]> {
  const errors: OrderError[] = [];
  if (order.lines.length === 0) errors.push({ code: "ORDER_EMPTY" });
  if (!masters.ledgers.has(order.partyLedgerId)) {
    errors.push({ code: "PARTY_NOT_FOUND", ledgerId: order.partyLedgerId });
  }
  if (order.dueDate !== undefined && order.dueDate < order.date) {
    errors.push({ code: "DUE_BEFORE_ORDER" });
  }
  const lines = order.lines.map((l) => ({ ...l, godownId: l.godownId ?? "" }));
  for (const error of checkItemLines(lines, masters)) {
    const noGodown = error.code === "GODOWN_NOT_FOUND" && error.godownId === "";
    if (!noGodown && !NOT_NEEDED_YET.has(error.code)) errors.push(error);
  }
  return errors.length > 0 ? err(errors) : ok(order);
}

/** The order's value before tax. */
export function orderValue(order: OrderContent): Paise {
  return sum(order.lines.map(lineValue));
}

const sourceKey = (documentId: string, lineId: string) => `${documentId}|${lineId}`;

/** Quantities already taken from each order or note line, in base units. */
export type Fulfilment = ReadonlyMap<string, Quantity>;

function itemLinesOf(document: StockDocument): readonly ItemLineInput[] {
  if (document.type === "deliveryNote" || document.type === "receiptNote") return document.items;
  return "lines" in document && isInvoice(document) ? document.invoice.items : [];
}

/** Adds up what notes and invoices have taken from earlier documents. Cancelled ones give it back. */
export function fulfilment(
  documents: Iterable<StockDocument>,
  masters: Pick<Masters, "items">,
  options: { readonly includeProvisional?: boolean } = {},
): Fulfilment {
  const taken = new Map<string, Quantity>();
  for (const document of effectiveVouchers(documents, options)) {
    for (const line of itemLinesOf(document)) {
      if (!line.source) continue;
      const key = sourceKey(line.source.documentId, line.source.lineId);
      taken.set(key, addQuantity(taken.get(key) ?? ZERO_QUANTITY, baseQuantityOf(line, masters)));
    }
  }
  return taken;
}

export interface PendingLine {
  readonly lineId: string;
  readonly itemId: string;
  /** All in base units. */
  readonly ordered: Quantity;
  readonly fulfilled: Quantity;
  /** Never below zero, even if more was supplied than ordered. */
  readonly pending: Quantity;
}

/** What is still to be supplied on each line of an order or note. */
export function pendingLines(
  document: { readonly id: string; readonly lines: readonly OrderLine[] },
  taken: Fulfilment,
  masters: Pick<Masters, "items">,
): PendingLine[] {
  return document.lines.map((line) => {
    const ordered = baseQuantityOf(line, masters);
    const fulfilled = taken.get(sourceKey(document.id, line.lineId)) ?? ZERO_QUANTITY;
    const pending = quantity(Math.max(0, ordered - fulfilled));
    return { lineId: line.lineId, itemId: line.itemId, ordered, fulfilled, pending };
  });
}

export type OrderStatus = "open" | "partlyFulfilled" | "fulfilled" | "closedShort" | "cancelled";

export function orderStatus(
  order: Order,
  taken: Fulfilment,
  masters: Pick<Masters, "items">,
): OrderStatus {
  if (order.status === "cancelled") return "cancelled";
  const lines = pendingLines(order, taken, masters);
  if (lines.every((l) => l.pending === 0)) return "fulfilled";
  if (order.closedShort) return "closedShort";
  return lines.some((l) => l.fulfilled > 0) ? "partlyFulfilled" : "open";
}

/**
 * Item lines for a note or invoice made from an order or note, covering what is still pending.
 * Keeps the original unit when the pending quantity fits it, and uses base units otherwise.
 */
function convertLines(
  documentId: string,
  lines: readonly (OrderLine & { readonly batchId?: string })[],
  kind: SourceLine["kind"],
  noteType: NoteContent["type"] | undefined,
  taken: Fulfilment,
  masters: Masters,
  options: { readonly ids: IdGenerator; readonly defaultGodownId: string },
): ItemLineInput[] {
  const pending = pendingLines({ id: documentId, lines }, taken, masters);
  return lines.flatMap((line, i) => {
    const left = pending[i]?.pending ?? ZERO_QUANTITY;
    const item = masters.items.get(line.itemId);
    const unit = masters.units.get(line.unitId);
    if (left === 0 || !item || !unit) return [];
    const ordered = baseQuantityOf(line, masters);
    const inUnit = scaleQuantity(line.quantity, left, ordered);
    const keepsUnit = fitsUnit(inUnit, unit) && toBaseQuantity(item, inUnit, line.unitId) === left;
    const inBase = {
      unitId: item.baseUnitId,
      quantity: left,
      rate: scaleRateToBase(line.rate, line.quantity, ordered),
    };
    const chosen = keepsUnit ? { unitId: line.unitId, quantity: inUnit, rate: line.rate } : inBase;
    const discount = line.discountBp === undefined ? {} : { discountBp: line.discountBp };
    const made: ItemLineInput = {
      lineId: options.ids.next(),
      itemId: line.itemId,
      godownId: line.godownId ?? options.defaultGodownId,
      ...(line.batchId === undefined ? {} : { batchId: line.batchId }),
      ...chosen,
      ...discount,
      source: { documentId, lineId: line.lineId, kind },
    };
    if (kind !== "note" || noteType !== "receiptNote") return [made];
    return [
      { ...made, source: { documentId, lineId: line.lineId, kind, noteValue: lineValue(made) } },
    ];
  });
}

/**
 * What part of a note line cost when it was received, before tax. An invoice for those goods is
 * compared with this, and any difference corrects the value of the stock.
 */
export function noteValueOf(
  noteLine: ItemLineInput,
  billed: Pick<ItemLineInput, "itemId" | "unitId" | "quantity">,
  masters: Pick<Masters, "items">,
): Paise {
  const received = baseQuantityOf(noteLine, masters);
  if (received === 0) return lineValue(noteLine);
  return multiplyRatio(lineValue(noteLine), baseQuantityOf(billed, masters), received);
}

/** Rs 120 a box, with 12 pieces to a box, is Rs 10 a piece. */
function scaleRateToBase(value: Rate, inUnit: Quantity, inBase: Quantity): Rate {
  return rate(Number(divideRoundHalfAwayFromZero(BigInt(value) * BigInt(inUnit), BigInt(inBase))));
}

/** Lines for a delivery note, receipt note or invoice covering the rest of an order. */
export function linesFromOrder(
  order: Order,
  taken: Fulfilment,
  masters: Masters,
  options: { readonly ids: IdGenerator; readonly defaultGodownId: string },
): ItemLineInput[] {
  return convertLines(order.id, order.lines, "order", undefined, taken, masters, options);
}

/** Lines for the invoice that bills the rest of a delivery or receipt note. */
export function linesFromNote(
  note: NoteContent & DocumentState,
  taken: Fulfilment,
  masters: Masters,
  options: { readonly ids: IdGenerator; readonly defaultGodownId: string },
): ItemLineInput[] {
  return convertLines(note.id, note.items, "note", note.type, taken, masters, options);
}

export interface SourceExceeded {
  readonly code: "SOURCE_EXCEEDED";
  readonly itemIndex: number;
  readonly pending: Quantity;
}

/**
 * Stops an invoice from billing more than its note delivered. Going over an order is allowed:
 * customers do take a few extra.
 */
export function checkNoteQuantities(
  lines: readonly ItemLineInput[],
  notes: ReadonlyMap<string, NoteContent & DocumentState>,
  taken: Fulfilment,
  masters: Masters,
): SourceExceeded[] {
  const asked = new Map<string, Quantity>();
  return lines.flatMap((line, itemIndex) => {
    if (line.source?.kind !== "note") return [];
    const { documentId, lineId } = line.source;
    const note = notes.get(documentId);
    const pending =
      note?.status === "posted"
        ? (pendingLines({ id: note.id, lines: note.items }, taken, masters).find(
            (p) => p.lineId === lineId,
          )?.pending ?? ZERO_QUANTITY)
        : ZERO_QUANTITY;
    const key = sourceKey(documentId, lineId);
    const total = addQuantity(asked.get(key) ?? ZERO_QUANTITY, baseQuantityOf(line, masters));
    asked.set(key, total);
    return total > pending ? [{ code: "SOURCE_EXCEEDED" as const, itemIndex, pending }] : [];
  });
}
