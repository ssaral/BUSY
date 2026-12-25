/** Stock reports: summary, by godown, by batch and expiry, movement analysis and reordering. */
import { compareExpiry, daysToExpiry } from "./batches.ts";
import { addDays, type DateOnly, isWithin, type Period } from "./dates.ts";
import { ancestorIds } from "./hierarchy.ts";
import type { StockPlace } from "./item-lines.ts";
import type { InventoryMasters, Masters } from "./masters.ts";
import { add, multiplyRatio, negate, type Paise, subtract, ZERO } from "./money.ts";
import { type Fulfilment, type Order, orderStatus, pendingLines } from "./orders.ts";
import {
  addQuantity,
  type Quantity,
  quantity,
  subtractQuantity,
  ZERO_QUANTITY,
} from "./quantity.ts";
import { type MovementKind, type StockMovement, stockBalances } from "./stock-movements.ts";
import {
  type ItemValuation,
  NO_POSITION,
  positionOn,
  type StockPosition,
  type StockValuation,
} from "./valuation.ts";
import { effectiveVouchers } from "./voucher-lifecycle.ts";

export interface StockSummaryRow {
  readonly itemId: string;
  readonly opening: StockPosition;
  readonly inward: StockPosition;
  readonly outward: StockPosition;
  /**
   * Value change not explained by goods moving: price corrections and the settling of goods that
   * were sold before they arrived.
   */
  readonly corrections: Paise;
  readonly closing: StockPosition;
}

const plus = (a: StockPosition, qty: Quantity, value: Paise): StockPosition => ({
  quantity: addQuantity(a.quantity, qty),
  value: add(a.value, value),
});

function summarise(valuation: ItemValuation, period: Period): StockSummaryRow {
  const opening = positionOn(valuation, addDays(period.from, -1));
  const closing = positionOn(valuation, period.to);
  let inward = NO_POSITION;
  let outward = NO_POSITION;
  for (const { movement, cost } of valuation.entries) {
    if (!isWithin(movement.date, period)) continue;
    if (movement.quantity > 0) inward = plus(inward, movement.quantity, cost);
    else if (movement.quantity < 0) outward = plus(outward, quantity(-movement.quantity), cost);
  }
  const expected = subtract(add(opening.value, inward.value), outward.value);
  const { itemId } = valuation;
  return {
    itemId,
    opening,
    inward,
    outward,
    corrections: subtract(closing.value, expected),
    closing,
  };
}

/** Opening, inward, outward and closing stock of every item that has any, in our own godowns. */
export function stockSummary(valuation: StockValuation, period: Period): StockSummaryRow[] {
  return [...valuation.values()]
    .map((item) => summarise(item, period))
    .filter((r) =>
      [r.opening, r.inward, r.outward, r.closing].some((p) => p.quantity !== 0 || p.value !== 0),
    );
}

/** Closing value per stock group, each including its sub-groups. Ungrouped items are under "". */
export function valueByStockGroup(
  rows: readonly StockSummaryRow[],
  masters: Pick<InventoryMasters, "items"> & {
    readonly stockGroups: Parameters<typeof ancestorIds>[0];
  },
): ReadonlyMap<string, Paise> {
  const totals = new Map<string, Paise>();
  for (const row of rows) {
    const groupId = masters.items.get(row.itemId)?.stockGroupId;
    const groups = groupId === undefined ? [""] : ancestorIds(masters.stockGroups, groupId);
    for (const id of groups) totals.set(id, add(totals.get(id) ?? ZERO, row.closing.value));
  }
  return totals;
}

export interface GodownStockRow extends StockPlace {
  readonly quantity: Quantity;
  /** Share of the item's total value. Undefined for stock held for others. */
  readonly value?: Paise;
}

/** Stock in every godown and batch at the end of a day, valued at each item's average cost. */
export function godownStock(
  movements: Iterable<StockMovement>,
  valuation: StockValuation,
  masters: InventoryMasters,
  asOf: DateOnly,
): GodownStockRow[] {
  const shared = new Map<string, StockPosition>();
  return stockBalances(movements, asOf).map((balance) => {
    if (masters.godowns.get(balance.godownId)?.thirdParty) return balance;
    const total = positionOn(valuation.get(balance.itemId), asOf);
    if (total.quantity === 0) return { ...balance, value: ZERO };
    // Rounding the running total, not each row, makes the rows add up to the item's value.
    const before = shared.get(balance.itemId) ?? NO_POSITION;
    const upTo = addQuantity(before.quantity, balance.quantity);
    const valueUpTo = multiplyRatio(total.value, upTo, total.quantity);
    shared.set(balance.itemId, { quantity: upTo, value: valueUpTo });
    return { ...balance, value: subtract(valueUpTo, before.value) };
  });
}

export interface BatchStockRow extends StockPlace {
  readonly batchId: string;
  readonly batchNumber: string;
  readonly quantity: Quantity;
  readonly expiresOn?: DateOnly;
  /** Negative once expired. */
  readonly daysLeft?: number;
}

/** Stock by batch, first to expire first. */
export function batchStock(
  movements: Iterable<StockMovement>,
  masters: InventoryMasters,
  asOf: DateOnly,
): BatchStockRow[] {
  return stockBalances(movements, asOf)
    .flatMap((balance) => {
      const batch =
        balance.batchId === undefined ? undefined : masters.batches.get(balance.batchId);
      return batch ? [{ balance, batch }] : [];
    })
    .sort((a, b) => compareExpiry(a.batch, b.batch))
    .map(({ balance, batch }) => {
      const daysLeft = daysToExpiry(batch, asOf);
      return {
        ...balance,
        batchId: batch.id,
        batchNumber: batch.number,
        ...(batch.expiresOn === undefined ? {} : { expiresOn: batch.expiresOn }),
        ...(daysLeft === undefined ? {} : { daysLeft }),
      };
    });
}

/** Batches in stock that have expired or will expire within `days`. */
export function expiringWithin(rows: readonly BatchStockRow[], days: number): BatchStockRow[] {
  return rows.filter((r) => r.quantity > 0 && r.daysLeft !== undefined && r.daysLeft <= days);
}

export interface MovementTotal {
  readonly kind: MovementKind;
  /** Signed: positive in, negative out. */
  readonly quantity: Quantity;
  /** Cost of the net quantity, in the direction it moved. */
  readonly cost: Paise;
}

/** How one item's stock changed over a period, by kind of movement. */
export function movementAnalysis(
  valuation: ItemValuation | undefined,
  period: Period,
): MovementTotal[] {
  const totals = new Map<MovementKind, MovementTotal>();
  for (const { movement, cost } of valuation?.entries ?? []) {
    if (!isWithin(movement.date, period)) continue;
    const { kind } = movement;
    const known = totals.get(kind);
    totals.set(kind, {
      kind,
      quantity: addQuantity(known?.quantity ?? ZERO_QUANTITY, movement.quantity),
      cost: add(known?.cost ?? ZERO, movement.quantity < 0 ? negate(cost) : cost),
    });
  }
  return [...totals.values()].map((t) => (t.quantity < 0 ? { ...t, cost: negate(t.cost) } : t));
}

export interface PendingOrderLine {
  readonly orderId: string;
  readonly number?: string;
  readonly date: DateOnly;
  readonly dueDate?: DateOnly;
  readonly partyLedgerId: string;
  readonly itemId: string;
  readonly lineId: string;
  readonly ordered: Quantity;
  readonly pending: Quantity;
}

/** Lines still to be supplied on open orders of one type. */
export function pendingOrders(
  orders: Iterable<Order>,
  type: Order["type"],
  taken: Fulfilment,
  masters: Masters,
): PendingOrderLine[] {
  return effectiveVouchers(orders).flatMap((order) => {
    const status = orderStatus(order, taken, masters);
    if (order.type !== type || (status !== "open" && status !== "partlyFulfilled")) return [];
    return pendingLines(order, taken, masters)
      .filter((line) => line.pending > 0)
      .map((line) => ({
        orderId: order.id,
        date: order.date,
        partyLedgerId: order.partyLedgerId,
        itemId: line.itemId,
        lineId: line.lineId,
        ordered: line.ordered,
        pending: line.pending,
        ...(order.number === undefined ? {} : { number: order.number }),
        ...(order.dueDate === undefined ? {} : { dueDate: order.dueDate }),
      }));
  });
}

export interface ReorderRow {
  readonly itemId: string;
  readonly inStock: Quantity;
  /** Pending on sales orders. */
  readonly promised: Quantity;
  /** Pending on purchase orders. */
  readonly onOrder: Quantity;
  /** In stock, less promised, plus on order. */
  readonly available: Quantity;
  readonly reorderLevel: Quantity;
  /** Buy at least this much: the usual order size, or more if that is not enough. */
  readonly suggested: Quantity;
}

/** Items whose available stock is at or below their reorder level. */
export function reorderStatus(
  valuation: StockValuation,
  masters: InventoryMasters,
  pendingSales: readonly PendingOrderLine[],
  pendingPurchases: readonly PendingOrderLine[],
  asOf: DateOnly,
): ReorderRow[] {
  const totalFor = (lines: readonly PendingOrderLine[], itemId: string) =>
    lines.reduce((t, l) => (l.itemId === itemId ? addQuantity(t, l.pending) : t), ZERO_QUANTITY);
  return [...masters.items.values()].flatMap((item) => {
    if (item.reorderLevel === undefined) return [];
    const inStock = positionOn(valuation.get(item.id), asOf).quantity;
    const promised = totalFor(pendingSales, item.id);
    const onOrder = totalFor(pendingPurchases, item.id);
    const available = addQuantity(subtractQuantity(inStock, promised), onOrder);
    if (available > item.reorderLevel) return [];
    const needed = subtractQuantity(item.reorderLevel, available);
    const suggested = quantity(Math.max(needed, item.reorderQuantity ?? 0));
    return [
      {
        itemId: item.id,
        inStock,
        promised,
        onOrder,
        available,
        reorderLevel: item.reorderLevel,
        suggested,
      },
    ];
  });
}
