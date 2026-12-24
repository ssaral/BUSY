/** Price levels (such as Wholesale and Retail) with date-effective prices and quantity slabs. */
import type { DateOnly } from "./dates.ts";
import type { Ledger } from "./ledgers.ts";
import type { Named } from "./names.ts";
import { type Quantity, type Rate, ZERO_QUANTITY } from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";
import { rateInUnit, type StockItem } from "./stock-items.ts";

export interface PriceLevel extends Named {}

/** One price in a level. Several entries from the same date make quantity slabs. */
export interface PriceEntry {
  readonly id: string;
  readonly priceLevelId: string;
  readonly itemId: string;
  readonly from: DateOnly;
  /** The slab starts at this many base units. Left out means from the first unit. */
  readonly minQuantity?: Quantity;
  /** Per base unit, before tax. */
  readonly rate: Rate;
  readonly discountBp?: number;
}

export type PriceEntryError =
  | { readonly code: "PRICE_LEVEL_NOT_FOUND"; readonly id: string }
  | { readonly code: "ITEM_NOT_FOUND"; readonly itemId: string }
  | { readonly code: "DISCOUNT_INVALID" }
  | { readonly code: "SLAB_INVALID" }
  | { readonly code: "PRICE_REPEATED"; readonly byId: string };

/** Validates a price entry against the levels, items and other entries. */
export function validatePriceEntry(
  entry: PriceEntry,
  context: {
    readonly levels: ReadonlyMap<string, PriceLevel>;
    readonly items: ReadonlyMap<string, StockItem>;
    readonly entries: Iterable<PriceEntry>;
  },
): Result<PriceEntry, readonly PriceEntryError[]> {
  const errors: PriceEntryError[] = [];
  if (!context.levels.has(entry.priceLevelId)) {
    errors.push({ code: "PRICE_LEVEL_NOT_FOUND", id: entry.priceLevelId });
  }
  if (!context.items.has(entry.itemId))
    errors.push({ code: "ITEM_NOT_FOUND", itemId: entry.itemId });
  const discount = entry.discountBp ?? 0;
  if (!Number.isSafeInteger(discount) || discount < 0 || discount > 10_000) {
    errors.push({ code: "DISCOUNT_INVALID" });
  }
  if ((entry.minQuantity ?? 0) < 0) errors.push({ code: "SLAB_INVALID" });
  for (const other of context.entries) {
    if (
      other.id !== entry.id &&
      other.priceLevelId === entry.priceLevelId &&
      other.itemId === entry.itemId &&
      other.from === entry.from &&
      (other.minQuantity ?? 0) === (entry.minQuantity ?? 0)
    ) {
      errors.push({ code: "PRICE_REPEATED", byId: other.id });
    }
  }
  return errors.length > 0 ? err(errors) : ok(entry);
}

/**
 * The entry that applies: from the latest price list in force on the date, the highest slab the
 * quantity reaches. A newer list replaces the older one entirely, slabs included.
 */
export function findPrice(
  entries: Iterable<PriceEntry>,
  wanted: {
    readonly priceLevelId: string;
    readonly itemId: string;
    readonly date: DateOnly;
    /** In base units. */
    readonly quantity: Quantity;
  },
): PriceEntry | undefined {
  const inForce = [...entries].filter(
    (e) =>
      e.priceLevelId === wanted.priceLevelId && e.itemId === wanted.itemId && e.from <= wanted.date,
  );
  const latest = inForce
    .map((e) => e.from)
    .sort()
    .at(-1);
  let found: PriceEntry | undefined;
  for (const entry of inForce) {
    const slab = entry.minQuantity ?? ZERO_QUANTITY;
    if (entry.from !== latest || slab > wanted.quantity) continue;
    if (!found || slab > (found.minQuantity ?? ZERO_QUANTITY)) found = entry;
  }
  return found;
}

export interface SuggestedPrice {
  /** Per `unitId`. */
  readonly rate: Rate;
  readonly discountBp: number;
  readonly from: "priceLevel" | "standardPrice";
}

/** The price to offer for a line: the party's price level first, then the item's standard price. */
export function suggestPrice(
  item: StockItem,
  party: Pick<Ledger, "priceLevelId"> | undefined,
  entries: Iterable<PriceEntry>,
  line: { readonly date: DateOnly; readonly quantity: Quantity; readonly unitId: string },
): SuggestedPrice | undefined {
  const entry =
    party?.priceLevelId === undefined
      ? undefined
      : findPrice(entries, { ...line, priceLevelId: party.priceLevelId, itemId: item.id });
  const baseRate = entry?.rate ?? item.standardPrice;
  const rate = baseRate === undefined ? undefined : rateInUnit(item, baseRate, line.unitId);
  if (rate === undefined) return undefined;
  return { rate, discountBp: entry?.discountBp ?? 0, from: entry ? "priceLevel" : "standardPrice" };
}
