/** Gross profit per invoice and per item: sales value less the cost of the goods. */
import { isWithin, type Period } from "./dates.ts";
import { isInvoice } from "./invoice.ts";
import { add, multiplyRatio, negate, type Paise, subtract, ZERO } from "./money.ts";
import { addQuantity, negateQuantity, type Quantity, ZERO_QUANTITY } from "./quantity.ts";
import type { StockDocument } from "./stock-movements.ts";
import type { StockValuation } from "./valuation.ts";
import { effectiveVouchers } from "./voucher-lifecycle.ts";

export interface Profit {
  /** Taxable value, before GST. Negative for a sales return. */
  readonly sales: Paise;
  readonly cost: Paise;
  readonly profit: Paise;
}

export interface LineProfit extends Profit {
  readonly itemId: string;
  readonly quantity: Quantity;
}

export interface InvoiceProfit extends Profit {
  readonly documentId: string;
  readonly lines: readonly LineProfit[];
}

export interface ItemProfit extends Profit {
  readonly itemId: string;
  readonly quantity: Quantity;
}

/** Margin on sales in basis points, or undefined when there were no sales. */
export function marginBp(profit: Profit): number | undefined {
  if (profit.sales <= 0) return undefined;
  return multiplyRatio(profit.profit, 10_000, profit.sales);
}

/**
 * Profit of each sales invoice and credit note in the period. Goods invoiced from a delivery note
 * take their cost from the note, where the stock actually left. Charges such as freight are not
 * included.
 */
export function profitByInvoice(
  documents: Iterable<StockDocument>,
  valuation: StockValuation,
  period: Period,
): InvoiceProfit[] {
  const costs = new Map<string, { quantity: number; cost: Paise }>();
  for (const item of valuation.values()) {
    for (const { movement, cost } of item.entries) {
      costs.set(`${movement.documentId}|${movement.lineId}`, {
        quantity: Math.abs(movement.quantity),
        cost,
      });
    }
  }
  const result: InvoiceProfit[] = [];
  for (const document of effectiveVouchers(documents)) {
    if (!("lines" in document) || !isInvoice(document) || !isWithin(document.date, period))
      continue;
    if (document.type !== "sales" && document.type !== "creditNote") continue;
    const isReturn = document.type === "creditNote";
    let totals: Profit = { sales: ZERO, cost: ZERO, profit: ZERO };
    const lines = document.invoice.items.map((line): LineProfit => {
      const { source } = line;
      const key =
        source?.kind === "note"
          ? `${source.documentId}|${source.lineId}`
          : `${document.id}|${line.lineId}`;
      const moved = costs.get(key);
      const goods =
        moved && moved.quantity > 0
          ? multiplyRatio(moved.cost, line.baseQuantity, moved.quantity)
          : ZERO;
      const sales = isReturn ? negate(line.taxableValue) : line.taxableValue;
      const cost = isReturn ? negate(goods) : goods;
      const profit = subtract(sales, cost);
      totals = {
        sales: add(totals.sales, sales),
        cost: add(totals.cost, cost),
        profit: add(totals.profit, profit),
      };
      const quantity = isReturn ? negateQuantity(line.baseQuantity) : line.baseQuantity;
      return { itemId: line.itemId, quantity, sales, cost, profit };
    });
    result.push({ documentId: document.id, lines, ...totals });
  }
  return result;
}

/** The same profit added up by item. */
export function profitByItem(invoices: readonly InvoiceProfit[]): ItemProfit[] {
  const items = new Map<string, ItemProfit>();
  for (const line of invoices.flatMap((i) => i.lines)) {
    const known = items.get(line.itemId);
    items.set(line.itemId, {
      itemId: line.itemId,
      quantity: addQuantity(known?.quantity ?? ZERO_QUANTITY, line.quantity),
      sales: add(known?.sales ?? ZERO, line.sales),
      cost: add(known?.cost ?? ZERO, line.cost),
      profit: add(known?.profit ?? ZERO, line.profit),
    });
  }
  return [...items.values()];
}
