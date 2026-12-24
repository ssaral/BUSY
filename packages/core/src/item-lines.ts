/** Item lines shared by invoices, notes and orders, and the checks they have in common. */
import type { DateOnly } from "./dates.ts";
import type { Taxability } from "./gst.ts";
import type { InventoryMasters } from "./masters.ts";
import type { Paise } from "./money.ts";
import { afterDiscount, lineAmount, type Quantity, type Rate } from "./quantity.ts";
import { type StockItem, toBaseQuantity } from "./stock-items.ts";
import { fitsUnit } from "./units.ts";

/** A line on an earlier document that this line fulfils, such as an order or delivery note. */
export interface SourceLine {
  readonly documentId: string;
  readonly lineId: string;
  /**
   * "order" lines were only promised. "note" lines already moved the stock, so the invoice must
   * not move it again.
   */
  readonly kind: "order" | "note";
  /** For notes: the value the stock was brought in at, so the invoice can correct it. */
  readonly noteValue?: Paise;
}

export interface LineTax {
  readonly taxability: Taxability;
  readonly rateBp: number;
  readonly cessBp?: number;
}

/** What the user enters for one item. */
export interface ItemLineInput {
  /** Stable ID, so later documents can refer to this line. */
  readonly lineId: string;
  readonly itemId: string;
  readonly godownId: string;
  readonly batchId?: string;
  /** The unit `quantity` and `rate` are in: the item's base or alternate unit. */
  readonly unitId: string;
  readonly quantity: Quantity;
  readonly rate: Rate;
  readonly discountBp?: number;
  /** Replaces the item's own GST treatment, for example to match a supplier's bill. */
  readonly tax?: LineTax;
  readonly source?: SourceLine;
}

export type ItemLineError =
  | { readonly code: "ITEM_NOT_FOUND"; readonly itemIndex: number; readonly itemId: string }
  | { readonly code: "GODOWN_NOT_FOUND"; readonly itemIndex: number; readonly godownId: string }
  | { readonly code: "UNIT_NOT_ALLOWED"; readonly itemIndex: number; readonly unitId: string }
  | { readonly code: "QUANTITY_INVALID"; readonly itemIndex: number }
  | { readonly code: "DISCOUNT_INVALID"; readonly itemIndex: number }
  | { readonly code: "BATCH_REQUIRED"; readonly itemIndex: number }
  | { readonly code: "BATCH_NOT_ALLOWED"; readonly itemIndex: number }
  | { readonly code: "BATCH_NOT_FOUND"; readonly itemIndex: number; readonly batchId: string }
  | { readonly code: "BATCH_EXPIRED"; readonly itemIndex: number; readonly expiresOn: DateOnly }
  | { readonly code: "LINE_ID_REPEATED"; readonly itemIndex: number };

/** The parts of a line that place stock somewhere. */
export interface StockPlace {
  readonly itemId: string;
  readonly godownId: string;
  readonly batchId?: string;
}

/** Checks the item, godown and batch of a line. */
export function checkStockPlace(
  place: StockPlace,
  itemIndex: number,
  masters: InventoryMasters,
): ItemLineError[] {
  const errors: ItemLineError[] = [];
  const item = masters.items.get(place.itemId);
  if (!item) errors.push({ code: "ITEM_NOT_FOUND", itemIndex, itemId: place.itemId });
  if (!masters.godowns.has(place.godownId)) {
    errors.push({ code: "GODOWN_NOT_FOUND", itemIndex, godownId: place.godownId });
  }
  if (!item) return errors;
  if (place.batchId === undefined) {
    if (item.tracksBatches) errors.push({ code: "BATCH_REQUIRED", itemIndex });
  } else if (!item.tracksBatches) {
    errors.push({ code: "BATCH_NOT_ALLOWED", itemIndex });
  } else if (masters.batches.get(place.batchId)?.itemId !== item.id) {
    errors.push({ code: "BATCH_NOT_FOUND", itemIndex, batchId: place.batchId });
  }
  return errors;
}

/** Checks a quantity in a unit and converts it to the item's base unit. */
export function checkQuantity(
  item: StockItem,
  quantity: Quantity,
  unitId: string,
  itemIndex: number,
  masters: InventoryMasters,
): { readonly base: Quantity | undefined; readonly errors: ItemLineError[] } {
  const unit = masters.units.get(unitId);
  const base = toBaseQuantity(item, quantity, unitId);
  if (!unit || base === undefined) {
    return { base: undefined, errors: [{ code: "UNIT_NOT_ALLOWED", itemIndex, unitId }] };
  }
  const baseUnit = masters.units.get(item.baseUnitId);
  const fits = fitsUnit(quantity, unit) || (baseUnit !== undefined && fitsUnit(base, baseUnit));
  return quantity > 0 && base > 0 && fits
    ? { base, errors: [] }
    : { base, errors: [{ code: "QUANTITY_INVALID", itemIndex }] };
}

/** Quantity x rate less the line discount: the taxable value. */
export function lineValue(line: Pick<ItemLineInput, "quantity" | "rate" | "discountBp">): Paise {
  return afterDiscount(lineAmount(line.quantity, line.rate), line.discountBp ?? 0);
}

export function isValidDiscount(discountBp: number | undefined): boolean {
  return (
    discountBp === undefined ||
    (Number.isSafeInteger(discountBp) && discountBp >= 0 && discountBp <= 10_000)
  );
}

/** Checks everything about item lines that does not depend on the kind of document. */
export function checkItemLines(
  lines: readonly ItemLineInput[],
  masters: InventoryMasters,
): ItemLineError[] {
  const seen = new Set<string>();
  return lines.flatMap((line, itemIndex) => {
    const errors = checkStockPlace(line, itemIndex, masters);
    const item = masters.items.get(line.itemId);
    if (item) {
      errors.push(...checkQuantity(item, line.quantity, line.unitId, itemIndex, masters).errors);
    }
    if (!isValidDiscount(line.discountBp)) errors.push({ code: "DISCOUNT_INVALID", itemIndex });
    if (seen.has(line.lineId)) errors.push({ code: "LINE_ID_REPEATED", itemIndex });
    seen.add(line.lineId);
    return errors;
  });
}
