/** Vouchers that move stock without touching accounts (yet). */
import type { DateOnly } from "./dates.ts";
import {
  checkItemLines,
  checkQuantity,
  checkStockPlace,
  type ItemLineError,
  type ItemLineInput,
  type StockPlace,
} from "./item-lines.ts";
import type { Masters } from "./masters.ts";
import { type Quantity, quantity, type Rate, subtractQuantity } from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";
import { toBaseQuantity } from "./stock-items.ts";
import type { DocumentState } from "./voucher-lifecycle.ts";

interface StockVoucherHeader {
  readonly date: DateOnly;
  readonly reference?: string;
  readonly narration?: string;
}

/** Moves stock from one of our godowns to another. Quantities are in the item's base unit. */
export interface TransferLine {
  readonly lineId: string;
  readonly itemId: string;
  readonly batchId?: string;
  readonly fromGodownId: string;
  readonly toGodownId: string;
  readonly quantity: Quantity;
}

/** Adds or removes stock, for example for damage, samples or free goods. */
export interface AdjustmentLine extends StockPlace {
  readonly lineId: string;
  readonly direction: "in" | "out";
  readonly quantity: Quantity;
  /** Cost of stock added. When left out, the current average cost is used. */
  readonly rate?: Rate;
}

export interface StockJournalContent extends StockVoucherHeader {
  readonly type: "stockJournal";
  readonly transfers: readonly TransferLine[];
  readonly adjustments: readonly AdjustmentLine[];
}

/** One counted place. The voucher keeps both figures; the difference becomes a movement. */
export interface CountLine extends StockPlace {
  readonly lineId: string;
  readonly counted: Quantity;
  /** What the books said when the count was recorded. */
  readonly booked: Quantity;
}

export interface PhysicalStockContent extends StockVoucherHeader {
  readonly type: "physicalStock";
  readonly counts: readonly CountLine[];
}

/** Goods sent or received before the invoice. */
export interface NoteContent extends StockVoucherHeader {
  readonly type: "deliveryNote" | "receiptNote";
  readonly partyLedgerId: string;
  readonly items: readonly ItemLineInput[];
}

export type StockVoucherContent = StockJournalContent | PhysicalStockContent | NoteContent;
export type StockVoucherType = StockVoucherContent["type"];
export type StockVoucher = StockVoucherContent & DocumentState;

export const STOCK_VOUCHER_TYPES = [
  "stockJournal",
  "physicalStock",
  "deliveryNote",
  "receiptNote",
] as const satisfies readonly StockVoucherType[];

export type StockVoucherError =
  | ItemLineError
  | { readonly code: "BEFORE_BOOKS_BEGIN"; readonly booksBeginOn: DateOnly }
  | { readonly code: "STOCK_VOUCHER_EMPTY" }
  | { readonly code: "PARTY_NOT_FOUND"; readonly ledgerId: string }
  | { readonly code: "SAME_GODOWN"; readonly itemIndex: number }
  | { readonly code: "TRANSFER_CHANGES_OWNER"; readonly itemIndex: number }
  | { readonly code: "PLACE_COUNTED_TWICE"; readonly itemIndex: number };

/** Text key for an item in one godown and batch. */
export function placeKey(place: StockPlace): string {
  return `${place.itemId}|${place.godownId}|${place.batchId ?? ""}`;
}

/** The difference a count makes: positive when more was found than the books said. */
export function countDifference(line: CountLine): Quantity {
  return subtractQuantity(line.counted, line.booked);
}

/** Validates a stock voucher, reporting every problem. */
export function validateStockVoucher<C extends StockVoucherContent>(
  content: C,
  masters: Masters,
): Result<C, readonly StockVoucherError[]> {
  const errors: StockVoucherError[] = [];
  const { booksBeginOn } = masters.company;
  if (content.date < booksBeginOn) errors.push({ code: "BEFORE_BOOKS_BEGIN", booksBeginOn });

  const checkAmount = (itemId: string, amount: Quantity, index: number) => {
    const item = masters.items.get(itemId);
    if (item) errors.push(...checkQuantity(item, amount, item.baseUnitId, index, masters).errors);
  };
  const document: StockVoucherContent = content;
  switch (document.type) {
    case "stockJournal": {
      if (document.transfers.length + document.adjustments.length === 0) {
        errors.push({ code: "STOCK_VOUCHER_EMPTY" });
      }
      document.transfers.forEach((line, i) => {
        const { itemId, batchId, fromGodownId, toGodownId } = line;
        const batch = batchId === undefined ? {} : { batchId };
        errors.push(...checkStockPlace({ itemId, godownId: fromGodownId, ...batch }, i, masters));
        const to = masters.godowns.get(toGodownId);
        if (!to) errors.push({ code: "GODOWN_NOT_FOUND", itemIndex: i, godownId: toGodownId });
        checkAmount(itemId, line.quantity, i);
        if (fromGodownId === toGodownId) errors.push({ code: "SAME_GODOWN", itemIndex: i });
        const from = masters.godowns.get(fromGodownId);
        if (from && to && from.thirdParty !== to.thirdParty) {
          errors.push({ code: "TRANSFER_CHANGES_OWNER", itemIndex: i });
        }
      });
      document.adjustments.forEach((line, i) => {
        const index = document.transfers.length + i;
        errors.push(...checkStockPlace(line, index, masters));
        checkAmount(line.itemId, line.quantity, index);
      });
      break;
    }
    case "physicalStock": {
      if (document.counts.length === 0) errors.push({ code: "STOCK_VOUCHER_EMPTY" });
      const seen = new Set<string>();
      document.counts.forEach((line, i) => {
        errors.push(...checkStockPlace(line, i, masters));
        if (line.counted < 0) errors.push({ code: "QUANTITY_INVALID", itemIndex: i });
        else if (line.counted > 0) checkAmount(line.itemId, line.counted, i);
        if (seen.has(placeKey(line))) errors.push({ code: "PLACE_COUNTED_TWICE", itemIndex: i });
        seen.add(placeKey(line));
      });
      break;
    }
    case "deliveryNote":
    case "receiptNote": {
      if (document.items.length === 0) errors.push({ code: "STOCK_VOUCHER_EMPTY" });
      if (!masters.ledgers.has(document.partyLedgerId)) {
        errors.push({ code: "PARTY_NOT_FOUND", ledgerId: document.partyLedgerId });
      }
      errors.push(...checkItemLines(document.items, masters));
      break;
    }
  }
  return errors.length > 0 ? err(errors) : ok(content);
}

/** An item line's quantity in the item's base unit. Zero if the item or unit is unknown. */
export function baseQuantityOf(
  line: Pick<ItemLineInput, "itemId" | "quantity" | "unitId">,
  masters: Pick<Masters, "items">,
): Quantity {
  const item = masters.items.get(line.itemId);
  return (item && toBaseQuantity(item, line.quantity, line.unitId)) ?? quantity(0);
}
