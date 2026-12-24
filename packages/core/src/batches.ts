/** Batches: lots of one item with their own number and expiry. */
import { type DateOnly, daysBetween } from "./dates.ts";
import { nameKey } from "./names.ts";
import { err, ok, type Result } from "./result.ts";
import type { StockItem } from "./stock-items.ts";

export interface Batch {
  readonly id: string;
  readonly itemId: string;
  /** Printed batch number. Unique per item, not across items. */
  readonly number: string;
  readonly manufacturedOn?: DateOnly;
  readonly expiresOn?: DateOnly;
}

export type BatchError =
  | { readonly code: "BATCH_NUMBER_REQUIRED" }
  | { readonly code: "BATCH_NUMBER_IN_USE"; readonly byId: string }
  | { readonly code: "ITEM_HAS_NO_BATCHES" }
  | { readonly code: "EXPIRY_REQUIRED" }
  | { readonly code: "EXPIRY_BEFORE_MANUFACTURE" };

/** Validates a batch of `item` against the other batches. */
export function validateBatch(
  batch: Batch,
  item: StockItem,
  existing: Iterable<Batch>,
): Result<Batch, readonly BatchError[]> {
  const errors: BatchError[] = [];
  const key = nameKey(batch.number);
  if (key === "") errors.push({ code: "BATCH_NUMBER_REQUIRED" });
  for (const other of existing) {
    if (other.id !== batch.id && other.itemId === batch.itemId && nameKey(other.number) === key) {
      errors.push({ code: "BATCH_NUMBER_IN_USE", byId: other.id });
    }
  }
  if (!item.tracksBatches) errors.push({ code: "ITEM_HAS_NO_BATCHES" });
  if (item.tracksExpiry && batch.expiresOn === undefined) errors.push({ code: "EXPIRY_REQUIRED" });
  if (batch.manufacturedOn && batch.expiresOn && batch.expiresOn < batch.manufacturedOn) {
    errors.push({ code: "EXPIRY_BEFORE_MANUFACTURE" });
  }
  return errors.length > 0 ? err(errors) : ok(batch);
}

/** Days until a batch expires; negative once expired. A batch is good through its expiry date. */
export function daysToExpiry(batch: Batch, today: DateOnly): number | undefined {
  return batch.expiresOn === undefined ? undefined : daysBetween(today, batch.expiresOn);
}

/** Orders batches so the first to expire is used first; batches without expiry come last. */
export function compareExpiry(a: Batch, b: Batch): number {
  const [x, y] = [a.expiresOn ?? "9999", b.expiresOn ?? "9999"];
  if (x !== y) return x < y ? -1 : 1;
  return a.number < b.number ? -1 : a.number > b.number ? 1 : 0;
}
