/** Negative stock: allowed but always reported, because offline devices can oversell (ADR 0005). */
import type { DateOnly } from "./dates.ts";
import type { StockPlace } from "./item-lines.ts";
import { addQuantity, type Quantity, quantity, ZERO_QUANTITY } from "./quantity.ts";
import { compareMovements, type StockMovement } from "./stock-movements.ts";
import { placeKey } from "./stock-vouchers.ts";

export interface NegativeStock extends StockPlace {
  /** The day this place first went below zero. */
  readonly since: DateOnly;
  /** The document that took it below zero. */
  readonly documentId: string;
  readonly lowest: Quantity;
  readonly current: Quantity;
  /** True when it is still below zero now. */
  readonly stillNegative: boolean;
}

/** Every item, godown and batch that ever went negative, those still negative first. */
export function negativeStock(movements: Iterable<StockMovement>): NegativeStock[] {
  const running = new Map<string, Quantity>();
  const found = new Map<string, NegativeStock>();
  for (const movement of [...movements].sort(compareMovements)) {
    const key = placeKey(movement);
    const current = addQuantity(running.get(key) ?? ZERO_QUANTITY, movement.quantity);
    running.set(key, current);
    const known = found.get(key);
    if (known) {
      const lowest = quantity(Math.min(current, known.lowest));
      found.set(key, { ...known, current, lowest, stillNegative: current < 0 });
    } else if (current < 0) {
      found.set(key, {
        itemId: movement.itemId,
        godownId: movement.godownId,
        ...(movement.batchId === undefined ? {} : { batchId: movement.batchId }),
        since: movement.date,
        documentId: movement.documentId,
        lowest: current,
        current,
        stillNegative: true,
      });
    }
  }
  return [...found.values()].sort(
    (a, b) =>
      Number(b.stillNegative) - Number(a.stillNegative) ||
      (a.since < b.since ? -1 : a.since > b.since ? 1 : 0),
  );
}
