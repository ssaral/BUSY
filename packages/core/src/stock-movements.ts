/**
 * Stock movements: the only source of stock figures (docs/RULES.md R5). Every effect a document
 * has on stock is a movement; balances are always sums of movements.
 */
import { addDays, type DateOnly } from "./dates.ts";
import { totalTax } from "./gst.ts";
import { type InvoiceContent, isInvoice } from "./invoice.ts";
import { lineValue, type StockPlace } from "./item-lines.ts";
import type { Masters } from "./masters.ts";
import { add, type Paise, subtract, ZERO } from "./money.ts";
import {
  addQuantity,
  lineAmount,
  negateQuantity,
  type Quantity,
  ZERO_QUANTITY,
} from "./quantity.ts";
import {
  baseQuantityOf,
  countDifference,
  placeKey,
  type StockVoucher,
  type StockVoucherContent,
} from "./stock-vouchers.ts";
import type { VoucherContent } from "./voucher.ts";
import { type DocumentState, effectiveVouchers, type Voucher } from "./voucher-lifecycle.ts";

export type MovementKind =
  | "opening"
  | "purchase"
  | "purchaseReturn"
  | "sale"
  | "salesReturn"
  | "delivery"
  | "receipt"
  | "transfer"
  | "adjustment"
  | "count"
  /** Changes value only: an invoice arrived at a different price than its receipt note. */
  | "revaluation";

export interface StockMovement extends StockPlace {
  readonly documentId: string;
  readonly lineId: string;
  readonly date: DateOnly;
  readonly kind: MovementKind;
  /** In the item's base unit: positive in, negative out. */
  readonly quantity: Quantity;
  /**
   * Cost of stock coming in, when the document states it. Otherwise the valuation method decides
   * (see valuation.ts).
   */
  readonly value?: Paise;
  /** For a revaluation: how many base units the price correction covers. */
  readonly revalues?: Quantity;
}

/** Any document that can affect stock. */
export type StockDocument = Voucher | StockVoucher;

const place = (line: StockPlace): StockPlace => ({
  itemId: line.itemId,
  godownId: line.godownId,
  ...(line.batchId === undefined ? {} : { batchId: line.batchId }),
});

function invoiceMovements(content: InvoiceContent, id: string, masters: Masters): StockMovement[] {
  const taxIsCost = masters.company.registrationType !== "regular";
  const kinds = {
    sales: "sale",
    purchase: "purchase",
    creditNote: "salesReturn",
    debitNote: "purchaseReturn",
  } as const;
  const inward = content.type === "purchase" || content.type === "creditNote";
  const result: StockMovement[] = [];
  for (const line of content.invoice.items) {
    const cost = taxIsCost ? add(line.taxableValue, totalTax(line.taxAmounts)) : line.taxableValue;
    const common = { ...place(line), documentId: id, lineId: line.lineId, date: content.date };
    if (line.source?.kind === "note") {
      // The note already moved the goods. Only a difference in price remains to be recorded.
      const difference = subtract(cost, line.source.noteValue ?? cost);
      if (content.type === "purchase" && difference !== 0) {
        result.push({
          ...common,
          kind: "revaluation",
          quantity: ZERO_QUANTITY,
          value: difference,
          revalues: line.baseQuantity,
        });
      }
      continue;
    }
    result.push({
      ...common,
      kind: kinds[content.type],
      quantity: inward ? line.baseQuantity : negateQuantity(line.baseQuantity),
      ...(content.type === "purchase" ? { value: cost } : {}),
    });
  }
  return result;
}

function stockVoucherMovements(
  content: StockVoucherContent,
  id: string,
  masters: Masters,
): StockMovement[] {
  const base = { documentId: id, date: content.date };
  switch (content.type) {
    case "stockJournal":
      return [
        ...content.transfers.flatMap((line): StockMovement[] => {
          const { itemId, lineId, batchId } = line;
          const common = {
            ...base,
            lineId,
            itemId,
            kind: "transfer" as const,
            ...(batchId === undefined ? {} : { batchId }),
          };
          return [
            { ...common, godownId: line.fromGodownId, quantity: negateQuantity(line.quantity) },
            { ...common, godownId: line.toGodownId, quantity: line.quantity },
          ];
        }),
        ...content.adjustments.map(
          (line): StockMovement => ({
            ...base,
            ...place(line),
            lineId: line.lineId,
            kind: "adjustment",
            quantity: line.direction === "in" ? line.quantity : negateQuantity(line.quantity),
            ...(line.direction === "in" && line.rate !== undefined
              ? { value: lineAmount(line.quantity, line.rate) }
              : {}),
          }),
        ),
      ];
    case "physicalStock":
      return content.counts
        .filter((line) => countDifference(line) !== 0)
        .map((line) => ({
          ...base,
          ...place(line),
          lineId: line.lineId,
          kind: "count",
          quantity: countDifference(line),
        }));
    case "deliveryNote":
    case "receiptNote": {
      const inward = content.type === "receiptNote";
      return content.items.map((line) => {
        const amount = baseQuantityOf(line, masters);
        return {
          ...base,
          ...place(line),
          lineId: line.lineId,
          kind: inward ? "receipt" : "delivery",
          quantity: inward ? amount : negateQuantity(amount),
          ...(inward ? { value: lineValue(line) } : {}),
        };
      });
    }
  }
}

const isStockVoucher = (
  content: VoucherContent | StockVoucherContent,
): content is StockVoucherContent =>
  content.type === "stockJournal" ||
  content.type === "physicalStock" ||
  content.type === "deliveryNote" ||
  content.type === "receiptNote";

/** Every movement one document makes. Vouchers without items make none; orders never do (R7). */
export function movementsOf(
  document: (VoucherContent | StockVoucherContent) & Pick<DocumentState, "id">,
  masters: Masters,
): StockMovement[] {
  if (isStockVoucher(document)) return stockVoucherMovements(document, document.id, masters);
  return isInvoice(document) ? invoiceMovements(document, document.id, masters) : [];
}

/** Opening stock as movements dated the day before the books begin. */
export function openingMovements(masters: Masters): StockMovement[] {
  const date = addDays(masters.company.booksBeginOn, -1);
  return [...masters.items.values()].flatMap((item) =>
    (item.opening ?? []).map((stock, index) => ({
      ...place({ ...stock, itemId: item.id }),
      documentId: item.id,
      lineId: `opening-${index}`,
      date,
      kind: "opening" as const,
      quantity: stock.quantity,
      value: stock.value,
    })),
  );
}

/**
 * Movement order for running balances: by date, stock in before stock out on the same day (goods
 * bought in the morning can be sold in the afternoon), then by document.
 */
export function compareMovements(a: StockMovement, b: StockMovement): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const [outA, outB] = [a.quantity < 0 ? 1 : 0, b.quantity < 0 ? 1 : 0];
  if (outA !== outB) return outA - outB;
  const [keyA, keyB] = [`${a.documentId}|${a.lineId}`, `${b.documentId}|${b.lineId}`];
  return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
}

/** Opening stock plus the movements of every document that counts, in running order. */
export function allMovements(
  documents: Iterable<StockDocument>,
  masters: Masters,
  options: { readonly includeProvisional?: boolean } = {},
): StockMovement[] {
  const moved = effectiveVouchers(documents, options).flatMap((d) => movementsOf(d, masters));
  return [...openingMovements(masters), ...moved].sort(compareMovements);
}

export interface StockBalance extends StockPlace {
  readonly quantity: Quantity;
}

/** Stock per item, godown and batch at the end of a day (or in total). Leaves out zeros. */
export function stockBalances(movements: Iterable<StockMovement>, asOf?: DateOnly): StockBalance[] {
  const balances = new Map<string, StockBalance>();
  for (const movement of movements) {
    if (asOf !== undefined && movement.date > asOf) continue;
    const key = placeKey(movement);
    const quantity = addQuantity(balances.get(key)?.quantity ?? ZERO_QUANTITY, movement.quantity);
    balances.set(key, { ...place(movement), quantity });
  }
  return [...balances.values()].filter((b) => b.quantity !== 0);
}

/** Stock of one place at the end of a day. A physical count records this as the booked figure. */
export function stockAt(
  movements: Iterable<StockMovement>,
  where: StockPlace,
  asOf?: DateOnly,
): Quantity {
  const key = placeKey(where);
  let total = ZERO_QUANTITY;
  for (const movement of movements) {
    if (placeKey(movement) === key && (asOf === undefined || movement.date <= asOf)) {
      total = addQuantity(total, movement.quantity);
    }
  }
  return total;
}

/** Sums the stated cost of movements; used in tests and checks. */
export function statedValue(movements: Iterable<StockMovement>): Paise {
  let total = ZERO;
  for (const movement of movements) total = add(total, movement.value ?? ZERO);
  return total;
}
