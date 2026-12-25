/** Reports: sums from the database, everything else from the engine. */
import {
  type Books,
  balanceSheet,
  bankBook,
  batchStock,
  cashBook,
  type DateOnly,
  defaultGodown,
  financialYearPeriod,
  financialYearStart,
  fulfilment,
  godownStock,
  type ItemLineInput,
  isCashOrBank,
  isUnder,
  ledgerStatement,
  linesFromNote,
  linesFromOrder,
  movementAnalysis,
  negativeStock,
  type Order,
  openingMovements,
  type Period,
  partyOutstanding,
  pendingOrders,
  profitAndLoss,
  profitByInvoice,
  profitByItem,
  reorderStatus,
  type StockDocument,
  type StockMovement,
  stockSummary,
  stockValuesFor,
  trialBalance,
  valueStock,
} from "@distro/core";
import {
  billVouchers,
  ledgerActivity,
  postedDocuments,
  type Scope,
  type StoredMasters,
  stockMovements,
  vouchersOfLedgers,
} from "@distro/db";
import { ApiError } from "./errors.ts";
import type { ReportName } from "./permissions.ts";

export interface ReportRequest extends Period {
  readonly ledgerId?: string;
  readonly itemId?: string;
  /** Outstanding as if this document did not exist, for altering it. */
  readonly exceptId?: string;
  readonly type?: "salesOrder" | "purchaseOrder" | "deliveryNote" | "receiptNote";
}

/** An order or note with goods left to supply or bill, ready to copy into a new document. */
export interface UnbilledSource {
  readonly documentId: string;
  readonly number: string;
  readonly date: DateOnly;
  readonly lines: readonly ItemLineInput[];
}

/** Every report's result, by name. All plain data that survives JSON. */
export interface ReportResults {
  trialBalance: ReturnType<typeof trialBalance>;
  profitAndLoss: ReturnType<typeof profitAndLoss>;
  balanceSheet: ReturnType<typeof balanceSheet>;
  ledger: ReturnType<typeof ledgerStatement>;
  cashBook: ReturnType<typeof cashBook>;
  bankBook: ReturnType<typeof bankBook>;
  outstanding: ReturnType<typeof partyOutstanding>;
  stockSummary: ReturnType<typeof stockSummary>;
  godownStock: ReturnType<typeof godownStock>;
  batchStock: ReturnType<typeof batchStock>;
  movementAnalysis: ReturnType<typeof movementAnalysis>;
  negativeStock: ReturnType<typeof negativeStock>;
  reorder: ReturnType<typeof reorderStatus>;
  pendingOrders: ReturnType<typeof pendingOrders>;
  unbilled: readonly UnbilledSource[];
  grossProfit: {
    readonly invoices: ReturnType<typeof profitByInvoice>;
    readonly items: ReturnType<typeof profitByItem>;
  };
}

type Report<K extends ReportName> = (c: {
  readonly scope: Scope;
  readonly masters: StoredMasters;
  readonly request: ReportRequest;
}) => Promise<ReportResults[K]>;

const need = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) throw new ApiError(400, "MISSING_FIELD", { field: name });
  return value;
};

async function movements(
  scope: Scope,
  masters: StoredMasters,
  to: Period["to"],
  itemIds?: string[],
): Promise<StockMovement[]> {
  const stored = await stockMovements(scope, { to, ...(itemIds ? { itemIds } : {}) });
  const wanted = itemIds && new Set(itemIds);
  const opening = openingMovements(masters).filter((m) => !wanted || wanted.has(m.itemId));
  return [...opening, ...stored];
}

const books = (masters: StoredMasters, vouchers: Books["vouchers"] = []): Books => ({
  ...masters,
  vouchers,
});

async function money(scope: Scope, masters: StoredMasters, period: Period) {
  const [activity, moved] = [
    await ledgerActivity(scope, period),
    await movements(scope, masters, period.to),
  ];
  return { activity, stock: stockValuesFor(valueStock(moved, masters), masters.company, period) };
}

async function openOrders(
  scope: Scope,
  masters: StoredMasters,
  to: Period["to"],
  type: Order["type"],
) {
  const orders = (await postedDocuments(scope, [type], { to })) as Order[];
  if (orders.length === 0) return [];
  const suppliedBy = await postedDocuments(
    scope,
    type === "salesOrder" ? ["sales", "deliveryNote"] : ["purchase", "receiptNote"],
    { to },
  );
  return pendingOrders(orders, type, fulfilment(suppliedBy as StockDocument[], masters), masters);
}

const moneyBooks =
  (book: typeof cashBook, cash: boolean): Report<"cashBook"> & Report<"bankBook"> =>
  async ({ scope, masters, request }) => {
    const ids = [...masters.ledgers.values()]
      .filter(
        (l) =>
          isCashOrBank(l, masters.tree) && isUnder(masters.tree, l.groupId, "cashInHand") === cash,
      )
      .map((l) => l.id);
    return book(books(masters, await vouchersOfLedgers(scope, ids, request.to)), request);
  };

const REPORTS: { readonly [K in ReportName]: Report<K> } = {
  async trialBalance({ scope, masters, request }) {
    const { activity, stock } = await money(scope, masters, request);
    return trialBalance(books(masters), activity, request, stock);
  },
  async profitAndLoss({ scope, masters, request }) {
    const { activity, stock } = await money(scope, masters, request);
    return profitAndLoss(books(masters), activity, request, stock);
  },
  async balanceSheet({ scope, masters, request }) {
    // A balance sheet is always as on one day, counted from the start of that financial year.
    const from = financialYearPeriod(financialYearStart(request.to)).from;
    const period = { from, to: request.to };
    const { activity, stock } = await money(scope, masters, period);
    return balanceSheet(books(masters), activity, period, stock);
  },
  async ledger({ scope, masters, request }) {
    const ledger = need(masters.ledgers.get(need(request.ledgerId, "ledgerId")), "ledgerId");
    const vouchers = await vouchersOfLedgers(scope, [ledger.id], request.to);
    return ledgerStatement(books(masters, vouchers), ledger, request);
  },
  cashBook: moneyBooks(cashBook, true),
  bankBook: moneyBooks(bankBook, false),
  async outstanding({ scope, masters, request }) {
    const { ledgerId, exceptId, to } = request;
    const parties = [...masters.ledgers.values()].filter(
      (l) => l.billWise && (ledgerId === undefined || l.id === ledgerId),
    );
    const partyIds = parties.map((l) => l.id);
    const vouchers = await billVouchers(scope, to, partyIds);
    const counted = vouchers.filter((v) => v.id !== exceptId);
    const all = partyOutstanding(parties, counted, {
      asOf: to,
      booksBeginOn: masters.company.booksBeginOn,
    });
    return all.filter((p) => p.total !== 0 || p.bills.length > 0);
  },
  async stockSummary({ scope, masters, request }) {
    return stockSummary(valueStock(await movements(scope, masters, request.to), masters), request);
  },
  async godownStock({ scope, masters, request }) {
    const moved = await movements(scope, masters, request.to);
    return godownStock(moved, valueStock(moved, masters), masters, request.to);
  },
  async batchStock({ scope, masters, request }) {
    return batchStock(await movements(scope, masters, request.to), masters, request.to);
  },
  async movementAnalysis({ scope, masters, request }) {
    const itemId = need(request.itemId, "itemId");
    const moved = await movements(scope, masters, request.to, [itemId]);
    return movementAnalysis(valueStock(moved, masters).get(itemId), request);
  },
  async negativeStock({ scope, masters, request }) {
    return negativeStock(await movements(scope, masters, request.to));
  },
  async reorder({ scope, masters, request }) {
    const valuation = valueStock(await movements(scope, masters, request.to), masters);
    const sales = await openOrders(scope, masters, request.to, "salesOrder");
    const purchases = await openOrders(scope, masters, request.to, "purchaseOrder");
    return reorderStatus(valuation, masters, sales, purchases, request.to);
  },
  pendingOrders: ({ scope, masters, request }) =>
    openOrders(
      scope,
      masters,
      request.to,
      request.type === "purchaseOrder" ? "purchaseOrder" : "salesOrder",
    ),
  async unbilled({ scope, masters, request }) {
    const partyLedgerId = need(request.ledgerId, "ledgerId");
    const type = need(request.type, "type");
    const defaultGodownId = need(defaultGodown(masters.godowns), "godown").id;
    const filter = { to: request.to, partyLedgerId };
    const sources = await postedDocuments(scope, [type], filter);
    if (sources.length === 0) return [];
    const selling = type === "salesOrder" || type === "deliveryNote";
    const using = await postedDocuments(
      scope,
      selling ? ["sales", "deliveryNote"] : ["purchase", "receiptNote"],
      filter,
    );
    const taken = fulfilment(using as StockDocument[], masters);
    return sources.flatMap((source): UnbilledSource[] => {
      // Line ids only need to be unique inside the new document.
      let n = 0;
      const options = { ids: { next: () => `${source.id}:${++n}` }, defaultGodownId };
      if ("closedShort" in source && source.closedShort) return [];
      const lines =
        source.type === "deliveryNote" || source.type === "receiptNote"
          ? linesFromNote(source, taken, masters, options)
          : linesFromOrder(source as Order, taken, masters, options);
      if (lines.length === 0) return [];
      return [{ documentId: source.id, number: source.number ?? "", date: source.date, lines }];
    });
  },
  async grossProfit({ scope, masters, request }) {
    const documents = await postedDocuments(scope, ["sales", "creditNote"], request);
    const valuation = valueStock(await movements(scope, masters, request.to), masters);
    const invoices = profitByInvoice(documents as StockDocument[], valuation, request);
    return { invoices, items: profitByItem(invoices) };
  },
};

export function runReport<K extends ReportName>(
  name: K,
  scope: Scope,
  masters: StoredMasters,
  request: ReportRequest,
): Promise<ReportResults[K]> {
  if (request.from > request.to) throw new ApiError(400, "PERIOD_INVALID");
  if (request.from < masters.company.booksBeginOn && name !== "balanceSheet") {
    throw new ApiError(400, "BEFORE_BOOKS_BEGIN", { booksBeginOn: masters.company.booksBeginOn });
  }
  return REPORTS[name]({ scope, masters, request });
}
