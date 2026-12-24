/** Stock items: the products bought and sold. */
import type { DateOnly } from "./dates.ts";
import type { Taxability } from "./gst.ts";
import type { StockCategory, StockGroup } from "./hierarchy.ts";
import { divideRoundHalfAwayFromZero, type Paise, paise } from "./money.ts";
import { checkName, type NameError } from "./names.ts";
import { type Quantity, type Rate, rate, scaleQuantity } from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";
import type { Unit } from "./units.ts";

/** The GST treatment of an item from a date onwards. Rates change, so items keep a history. */
export interface ItemTaxRate {
  readonly from: DateOnly;
  readonly taxability: Taxability;
  /** Total rate in basis points; 0 unless taxable. */
  readonly rateBp: number;
  readonly cessBp?: number;
}

/** A second unit for the item: `alternate` of this unit equal `base` base units. */
export interface AlternateUnit {
  readonly unitId: string;
  readonly alternate: Quantity;
  readonly base: Quantity;
}

export type ValuationMethod = "average" | "fifo";

/** Stock held in one place when the books began. */
export interface OpeningStock {
  readonly godownId: string;
  readonly batchId?: string;
  readonly quantity: Quantity;
  readonly value: Paise;
}

export interface StockItem {
  readonly id: string;
  readonly name: string;
  readonly alias?: string;
  readonly partNumber?: string;
  readonly stockGroupId?: string;
  readonly stockCategoryId?: string;
  /** Stock is always counted in this unit. */
  readonly baseUnitId: string;
  readonly alternateUnit?: AlternateUnit;
  /** HSN code for goods, or SAC for services. */
  readonly hsn?: string;
  readonly taxRates: readonly ItemTaxRate[];
  /** Printed maximum retail price per base unit. */
  readonly mrp?: Paise;
  /** Per base unit. Used only when no real cost is known. */
  readonly standardCost?: Rate;
  readonly standardPrice?: Rate;
  readonly reorderLevel?: Quantity;
  readonly reorderQuantity?: Quantity;
  readonly tracksBatches: boolean;
  /** Batches of this item must carry an expiry date. */
  readonly tracksExpiry: boolean;
  readonly valuation: ValuationMethod;
  readonly opening?: readonly OpeningStock[];
}

export type StockItemError =
  | NameError
  | { readonly code: "UNIT_NOT_FOUND"; readonly unitId: string }
  | { readonly code: "STOCK_GROUP_NOT_FOUND"; readonly id: string }
  | { readonly code: "STOCK_CATEGORY_NOT_FOUND"; readonly id: string }
  | { readonly code: "ALTERNATE_UNIT_INVALID" }
  | { readonly code: "HSN_FORMAT"; readonly input: string }
  | { readonly code: "TAX_RATE_REQUIRED" }
  | { readonly code: "TAX_RATE_INVALID"; readonly index: number }
  | { readonly code: "TAX_RATE_DATE_REPEATED"; readonly from: DateOnly }
  | { readonly code: "EXPIRY_NEEDS_BATCHES" }
  | { readonly code: "NEGATIVE_VALUE"; readonly field: string }
  | { readonly code: "OPENING_BATCH_REQUIRED"; readonly index: number };

export interface StockItemContext {
  readonly items: ReadonlyMap<string, StockItem>;
  readonly units: ReadonlyMap<string, Unit>;
  readonly stockGroups: ReadonlyMap<string, StockGroup>;
  readonly stockCategories: ReadonlyMap<string, StockCategory>;
}

/** Validates a new or altered item. The HSN length rule is GST-INV-03. */
export function validateStockItem(
  item: StockItem,
  context: StockItemContext,
): Result<StockItem, readonly StockItemError[]> {
  const errors: StockItemError[] = checkName(item, context.items.values());
  for (const unitId of [item.baseUnitId, item.alternateUnit?.unitId]) {
    if (unitId !== undefined && !context.units.has(unitId)) {
      errors.push({ code: "UNIT_NOT_FOUND", unitId });
    }
  }
  const { alternateUnit: alternate } = item;
  if (
    alternate &&
    (alternate.unitId === item.baseUnitId || alternate.alternate <= 0 || alternate.base <= 0)
  ) {
    errors.push({ code: "ALTERNATE_UNIT_INVALID" });
  }
  if (item.stockGroupId !== undefined && !context.stockGroups.has(item.stockGroupId)) {
    errors.push({ code: "STOCK_GROUP_NOT_FOUND", id: item.stockGroupId });
  }
  if (item.stockCategoryId !== undefined && !context.stockCategories.has(item.stockCategoryId)) {
    errors.push({ code: "STOCK_CATEGORY_NOT_FOUND", id: item.stockCategoryId });
  }
  if (item.hsn !== undefined && !/^(\d{4}|\d{6}|\d{8})$/.test(item.hsn)) {
    errors.push({ code: "HSN_FORMAT", input: item.hsn });
  }
  if (item.taxRates.length === 0) errors.push({ code: "TAX_RATE_REQUIRED" });
  const dates = new Set<DateOnly>();
  item.taxRates.forEach((tax, index) => {
    const values = [tax.rateBp, tax.cessBp ?? 0];
    const sensible = values.every((v) => Number.isSafeInteger(v) && v >= 0);
    if (!sensible || (tax.taxability !== "taxable" && values.some((v) => v > 0))) {
      errors.push({ code: "TAX_RATE_INVALID", index });
    }
    if (dates.has(tax.from)) errors.push({ code: "TAX_RATE_DATE_REPEATED", from: tax.from });
    dates.add(tax.from);
  });
  if (item.tracksExpiry && !item.tracksBatches) errors.push({ code: "EXPIRY_NEEDS_BATCHES" });
  for (const field of [
    "mrp",
    "standardCost",
    "standardPrice",
    "reorderLevel",
    "reorderQuantity",
  ] as const) {
    if ((item[field] ?? 0) < 0) errors.push({ code: "NEGATIVE_VALUE", field });
  }
  (item.opening ?? []).forEach((stock, index) => {
    if (stock.quantity < 0 || stock.value < 0)
      errors.push({ code: "NEGATIVE_VALUE", field: "opening" });
    if (item.tracksBatches && stock.batchId === undefined) {
      errors.push({ code: "OPENING_BATCH_REQUIRED", index });
    }
  });
  return errors.length > 0 ? err(errors) : ok(item);
}

/**
 * The item's GST treatment on a date (GST-TAX-02): the latest entry starting on or before it.
 * Undefined when the date is earlier than every entry.
 */
export function taxRateOn(item: StockItem, date: DateOnly): ItemTaxRate | undefined {
  let best: ItemTaxRate | undefined;
  for (const tax of item.taxRates) {
    if (tax.from <= date && (!best || tax.from > best.from)) best = tax;
  }
  return best;
}

/** Converts a quantity in one of the item's units to its base unit; undefined for other units. */
export function toBaseQuantity(
  item: StockItem,
  qty: Quantity,
  unitId: string,
): Quantity | undefined {
  if (unitId === item.baseUnitId) return qty;
  const alternate = item.alternateUnit;
  if (alternate?.unitId !== unitId) return undefined;
  return scaleQuantity(qty, alternate.base, alternate.alternate);
}

function scaleRate(value: Rate, numerator: number, denominator: number): Rate {
  return rate(
    Number(divideRoundHalfAwayFromZero(BigInt(value) * BigInt(numerator), BigInt(denominator))),
  );
}

/** The price per `unitId` for a price per base unit: Rs 10 a piece is Rs 120 a box of 12. */
export function rateInUnit(item: StockItem, baseRate: Rate, unitId: string): Rate | undefined {
  if (unitId === item.baseUnitId) return baseRate;
  const alternate = item.alternateUnit;
  if (alternate?.unitId !== unitId) return undefined;
  return scaleRate(baseRate, alternate.base, alternate.alternate);
}

/** Total opening value of an item across all places. */
export function openingStockValue(item: StockItem): Paise {
  return paise((item.opening ?? []).reduce((total, stock) => total + stock.value, 0));
}
