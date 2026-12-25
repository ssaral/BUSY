/**
 * Stock valuation: weighted average (moving) or FIFO, per item (ADR 0010).
 *
 * An item is valued across all our own godowns together, so transfers never change its value.
 * Stock held for others is left out.
 */

import { yearStartOf } from "./activity.ts";
import type { Company } from "./company.ts";
import { addDays, type DateOnly, type Period } from "./dates.ts";
import type { Masters } from "./masters.ts";
import { add, multiplyRatio, negate, type Paise, subtract, sum, ZERO } from "./money.ts";
import { lineAmount, type Quantity, quantity } from "./quantity.ts";
import type { StockItem } from "./stock-items.ts";
import { compareMovements, type StockMovement } from "./stock-movements.ts";
import type { StockValues } from "./trial-balance.ts";

export interface StockPosition {
  readonly quantity: Quantity;
  readonly value: Paise;
}

export const NO_POSITION: StockPosition = { quantity: quantity(0), value: ZERO };

export interface CostedMovement {
  readonly movement: StockMovement;
  /** Cost of the goods moved, always zero or more except for a downward revaluation. */
  readonly cost: Paise;
  /** Position of the item across our godowns after this movement. */
  readonly after: StockPosition;
}

export interface ItemValuation {
  readonly itemId: string;
  /** In running order. Transfers are left out because they change nothing here. */
  readonly entries: readonly CostedMovement[];
}

/** A cost for some quantity, used to price other quantities at the same rate. */
interface CostRate {
  readonly quantity: Quantity;
  readonly value: Paise;
}

const at = (rate: CostRate | undefined, qty: number): Paise =>
  rate === undefined || rate.quantity === 0 ? ZERO : multiplyRatio(rate.value, qty, rate.quantity);

/** The running state of one method. Kept private and rebuilt on every call. */
interface Method {
  position(): StockPosition;
  /** Returns the cost used. */
  receive(qty: Quantity, value: Paise | undefined): Paise;
  issue(qty: Quantity): Paise;
  revalue(value: Paise, forQuantity: Quantity): Paise;
}

/** The part of a price correction that belongs to goods still in stock. */
function shareInStock(value: Paise, forQuantity: Quantity, held: number): Paise {
  if (held <= 0) return ZERO;
  if (forQuantity <= 0 || held >= forQuantity) return value;
  return multiplyRatio(value, held, forQuantity);
}

/**
 * Moving average. When stock is negative, goods sold are costed at the last known cost; the next
 * receipt then sets the value of whatever remains.
 */
function averageMethod(standard: CostRate | undefined): Method {
  let held = 0;
  let value = ZERO;
  let last = standard;
  return {
    position: () => ({ quantity: quantity(held), value }),
    receive(qty, stated) {
      const known = held > 0 ? { quantity: quantity(held), value } : last;
      const cost = stated ?? at(known, qty);
      last = { quantity: qty, value: cost };
      const before = held;
      held += qty;
      value = before < 0 ? multiplyRatio(cost, held, qty) : add(value, cost);
      return cost;
    },
    issue(qty) {
      const fromStock = Math.min(qty, Math.max(held, 0));
      const covered =
        fromStock === 0 ? ZERO : fromStock === held ? value : multiplyRatio(value, fromStock, held);
      if (held > 0) last = { quantity: quantity(held), value };
      const cost = add(covered, at(last, qty - fromStock));
      held -= qty;
      value = subtract(value, cost);
      return cost;
    },
    revalue(amount, forQuantity) {
      const share = shareInStock(amount, forQuantity, held);
      const change = add(value, share) < 0 ? negate(value) : share;
      value = add(value, change);
      return change;
    },
  };
}

/** First in, first out. Goods sold before they arrive are costed at the last known cost. */
function fifoMethod(standard: CostRate | undefined): Method {
  // Used-up layers stay in the list, before `first`, so that a long history stays quick.
  const layers: { quantity: number; value: Paise }[] = [];
  let first = 0;
  let held = 0;
  let heldValue = ZERO;
  let shortBy = 0;
  let shortValue = ZERO;
  let last = standard;
  return {
    position: () => ({
      quantity: quantity(held - shortBy),
      value: subtract(heldValue, shortValue),
    }),
    receive(qty, stated) {
      const cost = stated ?? at(last, qty);
      last = { quantity: qty, value: cost };
      const filled = Math.min(qty, shortBy);
      shortBy -= filled;
      shortValue = at(last, shortBy);
      if (qty > filled) {
        const kept = filled === 0 ? cost : subtract(cost, at(last, filled));
        layers.push({ quantity: qty - filled, value: kept });
        held += qty - filled;
        heldValue = add(heldValue, kept);
      }
      return cost;
    },
    issue(qty) {
      let left: number = qty;
      let cost = ZERO;
      while (left > 0) {
        const layer = layers[first];
        if (!layer) break;
        const used = Math.min(left, layer.quantity);
        const usedValue =
          used === layer.quantity ? layer.value : multiplyRatio(layer.value, used, layer.quantity);
        cost = add(cost, usedValue);
        left -= used;
        if (used === layer.quantity) first++;
        else {
          layers[first] = {
            quantity: layer.quantity - used,
            value: subtract(layer.value, usedValue),
          };
        }
      }
      held -= qty - left;
      heldValue = subtract(heldValue, cost);
      if (qty > left) last = { quantity: quantity(qty - left), value: cost };
      if (left > 0) {
        const extra = at(last, left);
        shortBy += left;
        shortValue = add(shortValue, extra);
        cost = add(cost, extra);
      }
      return cost;
    },
    revalue(amount, forQuantity) {
      const share = shareInStock(amount, forQuantity, held);
      let left = share;
      // The goods just received are the newest. What a layer cannot absorb goes to the one before.
      for (let i = layers.length - 1; i >= first && left !== 0; i--) {
        const layer = layers[i];
        if (!layer) break;
        const change = add(layer.value, left) < 0 ? negate(layer.value) : left;
        layers[i] = { ...layer, value: add(layer.value, change) };
        left = subtract(left, change);
      }
      const applied = subtract(share, left);
      heldValue = add(heldValue, applied);
      return applied;
    },
  };
}

/** Values one item from its movements. */
export function valueItem(item: StockItem, movements: Iterable<StockMovement>): ItemValuation {
  const one = quantity(1000);
  const standard: CostRate | undefined =
    item.standardCost === undefined
      ? undefined
      : { quantity: one, value: lineAmount(one, item.standardCost) };
  const method = item.valuation === "fifo" ? fifoMethod(standard) : averageMethod(standard);
  const entries: CostedMovement[] = [];
  for (const movement of [...movements].sort(compareMovements)) {
    if (movement.kind === "transfer") continue;
    const { quantity: qty, value } = movement;
    const cost =
      qty > 0
        ? method.receive(qty, value)
        : qty < 0
          ? method.issue(quantity(-qty))
          : method.revalue(value ?? ZERO, movement.revalues ?? quantity(0));
    entries.push({ movement, cost, after: method.position() });
  }
  return { itemId: item.id, entries };
}

export type StockValuation = ReadonlyMap<string, ItemValuation>;

/** Values every item, leaving out stock we hold for others. */
export function valueStock(movements: Iterable<StockMovement>, masters: Masters): StockValuation {
  const byItem = new Map<string, StockMovement[]>();
  for (const movement of movements) {
    if (masters.godowns.get(movement.godownId)?.thirdParty) continue;
    const list = byItem.get(movement.itemId);
    if (list) list.push(movement);
    else byItem.set(movement.itemId, [movement]);
  }
  const result = new Map<string, ItemValuation>();
  for (const [itemId, list] of byItem) {
    const item = masters.items.get(itemId);
    if (item) result.set(itemId, valueItem(item, list));
  }
  return result;
}

/** An item's quantity and value at the end of a day. */
export function positionOn(valuation: ItemValuation | undefined, date: DateOnly): StockPosition {
  let position = NO_POSITION;
  for (const entry of valuation?.entries ?? []) {
    if (entry.movement.date > date) break;
    position = entry.after;
  }
  return position;
}

/** Value of all stock at the end of a day. */
export function stockValueOn(valuation: StockValuation, date: DateOnly): Paise {
  return sum([...valuation.values()].map((item) => positionOn(item, date).value));
}

/** The stock values that the trial balance, P&L and balance sheet need for a period. */
export function stockValuesFor(
  valuation: StockValuation,
  company: Company,
  period: Period,
): StockValues {
  const startOf = (date: DateOnly) => stockValueOn(valuation, addDays(date, -1));
  return {
    booksBegin: startOf(company.booksBeginOn),
    yearStart: startOf(yearStartOf(period.from)),
    periodStart: startOf(period.from),
    periodEnd: stockValueOn(valuation, period.to),
  };
}
