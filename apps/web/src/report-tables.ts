/** How each report is laid out. The figures all come from the engine through the API. */
import type { ReportName, ReportRequest, ReportResults } from "@distro/api";
import {
  type CompanyMasters,
  formatDate,
  formatQuantity,
  type GroupRow,
  type LedgerStatement,
  marginBp,
  type Paise,
  type PendingOrderLine,
  sum,
} from "@distro/core";
import { DOCUMENTS } from "./documents.ts";
import type { Column, Row, Table } from "./table.tsx";
import { nameOf } from "./workspace.tsx";

const text = (title: string): Column => ({ title, kind: "text" });
const date = (title: string): Column => ({ title, kind: "date" });
const amount = (title: string): Column => ({ title, kind: "amount" });
const balance = (title: string): Column => ({ title, kind: "balance" });
const quantity = (title: string): Column => ({ title, kind: "quantity" });

export interface ReportKind {
  readonly name: string;
  readonly section: "Accounts" | "Outstanding" | "Stock" | "Orders and profit";
  /** Asks for a ledger first. */
  readonly needs?: "ledger" | "item";
  /** Shown as on the last day of the period, not over it. */
  readonly asOn?: boolean;
  /** Counts days, so a period that ends in the future is cut off at today. */
  readonly countsDays?: boolean;
  readonly request?: Partial<ReportRequest>;
  readonly report: ReportName;
}

export const REPORTS = {
  trialBalance: { name: "Trial Balance", section: "Accounts", report: "trialBalance" },
  profitAndLoss: { name: "Profit & Loss", section: "Accounts", report: "profitAndLoss" },
  balanceSheet: { name: "Balance Sheet", section: "Accounts", report: "balanceSheet", asOn: true },
  ledger: { name: "Ledger", section: "Accounts", report: "ledger", needs: "ledger" },
  cashBook: { name: "Cash Book", section: "Accounts", report: "cashBook" },
  bankBook: { name: "Bank Book", section: "Accounts", report: "bankBook" },
  receivables: {
    name: "Receivables",
    section: "Outstanding",
    report: "outstanding",
    asOn: true,
    countsDays: true,
  },
  payables: {
    name: "Payables",
    section: "Outstanding",
    report: "outstanding",
    asOn: true,
    countsDays: true,
  },
  ageing: {
    name: "Ageing",
    section: "Outstanding",
    report: "outstanding",
    asOn: true,
    countsDays: true,
  },
  stockSummary: { name: "Stock Summary", section: "Stock", report: "stockSummary" },
  godownStock: { name: "Godown Stock", section: "Stock", report: "godownStock", asOn: true },
  batchStock: {
    name: "Batches and Expiry",
    section: "Stock",
    report: "batchStock",
    asOn: true,
    countsDays: true,
  },
  movementAnalysis: {
    name: "Item Movements",
    section: "Stock",
    report: "movementAnalysis",
    needs: "item",
  },
  negativeStock: { name: "Negative Stock", section: "Stock", report: "negativeStock", asOn: true },
  reorder: { name: "Reorder Status", section: "Stock", report: "reorder", asOn: true },
  pendingSales: {
    name: "Pending Sales Orders",
    section: "Orders and profit",
    report: "pendingOrders",
    asOn: true,
    request: { type: "salesOrder" },
  },
  pendingPurchases: {
    name: "Pending Purchase Orders",
    section: "Orders and profit",
    report: "pendingOrders",
    asOn: true,
    request: { type: "purchaseOrder" },
  },
  profitByInvoice: {
    name: "Profit by Invoice",
    section: "Orders and profit",
    report: "grossProfit",
  },
  profitByItem: { name: "Profit by Item", section: "Orders and profit", report: "grossProfit" },
} as const satisfies Readonly<Record<string, ReportKind>>;
export type ReportKey = keyof typeof REPORTS;
export const REPORT_KEYS = Object.keys(REPORTS) as ReportKey[];

const total = (key: string, ...cells: Row["cells"]): Row => ({ key, cells, strong: true });

/** Groups with what is inside them, leaving out branches where nothing happened. */
function groupRows(
  groups: readonly GroupRow[],
  cells: (row: GroupRow["balances"]) => Row["cells"],
  level = 0,
): Row[] {
  return groups.flatMap((g): Row[] => {
    const inside = [
      ...groupRows(g.groups, cells, level + 1),
      ...g.ledgers
        .filter(({ balances: b }) => b.opening !== 0 || b.debit !== 0 || b.credit !== 0)
        .map((l) => ({
          key: l.ledgerId,
          cells: [l.name, ...cells(l.balances)],
          level: level + 1,
          target: { ledger: l.ledgerId },
        })),
    ];
    if (inside.length === 0) return [];
    return [
      { key: g.group.id, cells: [g.group.name, ...cells(g.balances)], level, strong: true },
      ...inside,
    ];
  });
}

function statementRows(statement: LedgerStatement, masters: CompanyMasters): Row[] {
  return statement.entries.map((e, i) => ({
    key: `${e.voucherId}|${i}`,
    cells: [
      e.date,
      e.otherLedgerIds.map((id) => nameOf(masters.ledgers, id)).join(", ") || (e.narration ?? ""),
      DOCUMENTS[e.type].name,
      e.number,
      e.side === "Dr" ? e.amount : undefined,
      e.side === "Cr" ? e.amount : undefined,
      e.balance,
    ],
    target: { document: e.voucherId },
  }));
}
const STATEMENT_COLUMNS = [
  date("Date"),
  text("Particulars"),
  text("Voucher"),
  text("Number"),
  amount("Debit"),
  amount("Credit"),
  balance("Balance"),
];

type Builder<K extends ReportName> = (
  result: ReportResults[K],
  masters: CompanyMasters,
  request: ReportRequest,
) => Omit<Table, "title">;
type Builders = { readonly [K in ReportKey]: Builder<(typeof REPORTS)[K]["report"]> };

const moneyBook: Builder<"cashBook"> & Builder<"bankBook"> = (result, masters) => ({
  columns: STATEMENT_COLUMNS,
  rows: result.flatMap(({ statement: s }) => [
    {
      key: s.ledgerId,
      cells: [
        undefined,
        `${nameOf(masters.ledgers, s.ledgerId)}: opening`,
        "",
        "",
        undefined,
        undefined,
        s.opening,
      ],
      strong: true,
      target: { ledger: s.ledgerId },
    },
    ...statementRows(s, masters).map((r) => ({ ...r, key: `${s.ledgerId}|${r.key}` })),
    total(`${s.ledgerId}|closing`, undefined, "Closing", "", "", s.debit, s.credit, s.closing),
  ]),
});

const outstandingBills =
  (sign: 1 | -1): Builder<"outstanding"> =>
  (result, masters) => {
    const parties = result.filter((p) => p.total * sign > 0);
    return {
      columns: [
        text("Party and bill"),
        date("Date"),
        date("Due"),
        text("Days overdue"),
        amount("Bill amount"),
        amount("Pending"),
      ],
      rows: parties.flatMap((p) => [
        {
          key: p.ledgerId,
          cells: [
            nameOf(masters.ledgers, p.ledgerId),
            undefined,
            undefined,
            "",
            undefined,
            p.total * sign,
          ],
          strong: true,
          target: { ledger: p.ledgerId },
        },
        ...p.bills.map((b) => ({
          key: `${p.ledgerId}|${b.ref}`,
          level: 1,
          cells: [
            b.ref,
            b.date,
            b.dueDate,
            b.overdueDays > 0 ? String(b.overdueDays) : "",
            b.billAmount * sign,
            b.pending * sign,
          ],
          ...(b.voucherId === undefined ? {} : { target: { document: b.voucherId } }),
        })),
        ...(p.onAccount === 0
          ? []
          : [
              {
                key: `${p.ledgerId}|on-account`,
                level: 1,
                cells: ["On account", undefined, undefined, "", undefined, p.onAccount * sign],
              },
            ]),
      ]),
      totals: [
        total(
          "total",
          "Total",
          undefined,
          undefined,
          "",
          undefined,
          sum(parties.map((p) => p.total)) * sign,
        ),
      ],
    };
  };

const pending: Builder<"pendingOrders"> = (result: readonly PendingOrderLine[], masters) => ({
  columns: [
    text("Party"),
    text("Order"),
    date("Date"),
    date("Due"),
    text("Item"),
    quantity("Ordered"),
    quantity("Pending"),
  ],
  rows: result.map((r) => ({
    key: `${r.orderId}|${r.lineId}`,
    cells: [
      nameOf(masters.ledgers, r.partyLedgerId),
      r.number,
      r.date,
      r.dueDate,
      nameOf(masters.items, r.itemId),
      r.ordered,
      r.pending,
    ],
    target: { document: r.orderId },
  })),
});

const MOVES: Readonly<Record<string, string>> = {
  opening: "Opening",
  purchase: "Purchases",
  purchaseReturn: "Purchase returns",
  sale: "Sales",
  salesReturn: "Sales returns",
  delivery: "Delivered, not billed",
  receipt: "Received, not billed",
  adjustment: "Adjustments",
  count: "Stock count differences",
  revaluation: "Price corrections",
  transfer: "Transfers",
};

export const REPORT_TABLES: Builders = {
  trialBalance: (r) => {
    const cells = (b: GroupRow["balances"]) => [
      b.opening,
      b.debit,
      b.credit,
      Math.max(b.closing, 0),
      Math.max(-b.closing, 0),
    ];
    const extra = (key: string, name: string, value: number): Row[] =>
      value === 0
        ? []
        : [
            total(
              key,
              name,
              undefined,
              undefined,
              undefined,
              Math.max(value, 0),
              Math.max(-value, 0),
            ),
          ];
    return {
      columns: [
        text("Particulars"),
        balance("Opening"),
        amount("Debit"),
        amount("Credit"),
        amount("Closing Dr"),
        amount("Closing Cr"),
      ],
      rows: [
        ...groupRows(r.groups, cells),
        ...extra("stock", "Opening stock", r.openingStock),
        ...extra("profit", "Profit brought forward", r.profitBroughtForward),
        ...extra("difference", "Difference in opening balances", r.openingDifference),
      ],
      totals: [
        total("total", "Total", undefined, undefined, undefined, r.totalDebit, r.totalCredit),
      ],
    };
  },
  profitAndLoss: (r, masters) => {
    // From the first day of the books, opening balances of income and expenses count too.
    const fromStart = r.period.from <= masters.company.booksBeginOn;
    const moved = (b: GroupRow["balances"]) => b.closing - (fromStart ? 0 : b.opening);
    const expense = (b: GroupRow["balances"]) => [moved(b), undefined];
    const income = (b: GroupRow["balances"]) => [undefined, -moved(b)];
    const result = (key: string, name: string, value: number) =>
      total(
        key,
        `${name} ${value < 0 ? "loss" : "profit"}`,
        value < 0 ? -value : undefined,
        value < 0 ? undefined : value,
      );
    return {
      columns: [text("Particulars"), amount("Expense"), amount("Income")],
      rows: [
        total("opening", "Opening stock", r.openingStock, undefined),
        ...groupRows(r.tradingExpenses, expense),
        ...groupRows(r.tradingIncome, income),
        total("closing", "Closing stock", undefined, r.closingStock),
        result("gross", "Gross", r.grossProfit),
        ...groupRows(r.indirectExpenses, expense),
        ...groupRows(r.indirectIncome, income),
      ],
      totals: [result("net", "Net", r.netProfit)],
    };
  },
  balanceSheet: (r) => {
    // Signs are kept, so a loss is a negative liability and each column adds up to its total.
    const owed = (key: string, name: string, value: number): Row[] =>
      value === 0 ? [] : [total(key, name, value, undefined)];
    const owned = (key: string, name: string, value: number): Row[] =>
      value === 0 ? [] : [total(key, name, undefined, value)];
    const difference = "Difference in opening balances";
    return {
      columns: [text("Particulars"), amount("Liabilities"), amount("Assets")],
      rows: [
        ...groupRows(r.liabilities, (b) => [-b.closing, undefined]),
        ...owed("brought", "Profit brought forward", r.profitBroughtForward),
        ...owed(
          "current",
          r.currentProfit < 0 ? "Loss this year" : "Profit this year",
          r.currentProfit,
        ),
        ...owed("difference", difference, Math.max(-r.openingDifference, 0)),
        ...groupRows(r.assets, (b) => [undefined, b.closing]),
        ...owned("stock", "Closing stock", r.closingStock),
        ...owned("difference", difference, Math.max(r.openingDifference, 0)),
      ],
      totals: [total("total", "Total", r.totalLiabilities, r.totalAssets)],
    };
  },
  ledger: (s, masters) => ({
    columns: STATEMENT_COLUMNS,
    rows: [
      {
        key: "opening",
        cells: [undefined, "Opening balance", "", "", undefined, undefined, s.opening],
        strong: true,
      },
      ...statementRows(s, masters),
    ],
    totals: [total("closing", undefined, "Closing balance", "", "", s.debit, s.credit, s.closing)],
  }),
  cashBook: moneyBook,
  bankBook: moneyBook,
  receivables: outstandingBills(1),
  payables: outstandingBills(-1),
  ageing: (result, masters) => ({
    columns: [
      text("Party"),
      balance("Up to 30 days"),
      balance("31 to 60"),
      balance("61 to 90"),
      balance("Over 90"),
      balance("On account"),
      balance("Total"),
    ],
    rows: result.map((p) => ({
      key: p.ledgerId,
      cells: [nameOf(masters.ledgers, p.ledgerId), ...p.ageing, p.onAccount, p.total],
      target: { ledger: p.ledgerId },
    })),
    totals: [
      total(
        "total",
        "Total",
        ...[0, 1, 2, 3].map((i) => sum(result.map((p) => p.ageing[i] ?? (0 as Paise)))),
        sum(result.map((p) => p.onAccount)),
        sum(result.map((p) => p.total)),
      ),
    ],
  }),
  stockSummary: (result, masters) => ({
    columns: [
      text("Item"),
      quantity("Opening qty"),
      amount("Opening value"),
      quantity("In qty"),
      amount("In value"),
      quantity("Out qty"),
      amount("Out value"),
      amount("Corrections"),
      quantity("Closing qty"),
      amount("Closing value"),
    ],
    rows: result.map((r) => ({
      key: r.itemId,
      cells: [
        nameOf(masters.items, r.itemId),
        r.opening.quantity,
        r.opening.value,
        r.inward.quantity,
        r.inward.value,
        r.outward.quantity,
        r.outward.value,
        r.corrections,
        r.closing.quantity,
        r.closing.value,
      ],
      target: { item: r.itemId },
    })),
    totals: [
      total(
        "total",
        "Total",
        undefined,
        sum(result.map((r) => r.opening.value)),
        undefined,
        sum(result.map((r) => r.inward.value)),
        undefined,
        sum(result.map((r) => r.outward.value)),
        undefined,
        sum(result.map((r) => r.closing.value)),
      ),
    ],
  }),
  godownStock: (result, masters) => {
    const godownIds = [...new Set(result.map((r) => r.godownId))];
    return {
      columns: [text("Godown and item"), text("Batch"), quantity("Quantity"), amount("Value")],
      rows: godownIds.flatMap((godownId) => {
        const rows = result.filter((r) => r.godownId === godownId);
        return [
          total(
            godownId,
            nameOf(masters.godowns, godownId),
            "",
            undefined,
            sum(rows.map((r) => r.value ?? (0 as Paise))),
          ),
          ...rows.map((r) => ({
            key: `${godownId}|${r.itemId}|${r.batchId ?? ""}`,
            level: 1,
            cells: [
              nameOf(masters.items, r.itemId),
              masters.batches.get(r.batchId ?? "")?.number,
              r.quantity,
              r.value,
            ],
            target: { item: r.itemId },
          })),
        ];
      }),
    };
  },
  batchStock: (result, masters) => ({
    columns: [
      text("Item"),
      text("Batch"),
      text("Godown"),
      quantity("Quantity"),
      date("Expires"),
      text("Days left"),
    ],
    rows: result.map((r) => ({
      key: `${r.batchId}|${r.godownId}`,
      cells: [
        nameOf(masters.items, r.itemId),
        r.batchNumber,
        nameOf(masters.godowns, r.godownId),
        r.quantity,
        r.expiresOn,
        r.daysLeft === undefined ? "" : r.daysLeft < 0 ? "Expired" : String(r.daysLeft),
      ],
      target: { item: r.itemId },
    })),
  }),
  movementAnalysis: (result, _masters, request) => ({
    columns: [text("Movement"), quantity("Quantity"), amount("Cost")],
    rows: result.map((r) => ({
      key: r.kind,
      cells: [MOVES[r.kind] ?? r.kind, r.quantity, r.cost],
      ...(request.itemId === undefined ? {} : { target: { item: request.itemId } }),
    })),
  }),
  negativeStock: (result, masters) => ({
    columns: [
      text("Item"),
      text("Godown"),
      text("Batch"),
      date("Since"),
      quantity("Lowest"),
      quantity("Now"),
    ],
    rows: result.map((r) => ({
      key: `${r.itemId}|${r.godownId}|${r.batchId ?? ""}`,
      cells: [
        nameOf(masters.items, r.itemId),
        nameOf(masters.godowns, r.godownId),
        masters.batches.get(r.batchId ?? "")?.number,
        r.since,
        r.lowest,
        r.current,
      ],
      ...(r.documentId === "" || masters.items.has(r.documentId)
        ? {}
        : { target: { document: r.documentId } }),
    })),
  }),
  reorder: (result, masters) => ({
    columns: [
      text("Item"),
      quantity("In stock"),
      quantity("Promised"),
      quantity("On order"),
      quantity("Available"),
      quantity("Reorder level"),
      quantity("Suggested order"),
    ],
    rows: result.map((r) => ({
      key: r.itemId,
      cells: [
        nameOf(masters.items, r.itemId),
        r.inStock,
        r.promised,
        r.onOrder,
        r.available,
        r.reorderLevel,
        r.suggested,
      ],
      target: { item: r.itemId },
    })),
  }),
  pendingSales: pending,
  pendingPurchases: pending,
  profitByInvoice: ({ invoices }, masters) => ({
    columns: [
      text("Items"),
      amount("Sales"),
      amount("Cost"),
      amount("Profit"),
      { title: "Margin", kind: "percent" },
    ],
    rows: invoices.map((r) => ({
      key: r.documentId,
      cells: [
        r.lines
          .map((l) => `${nameOf(masters.items, l.itemId)} × ${formatQuantity(l.quantity)}`)
          .join(", "),
        r.sales,
        r.cost,
        r.profit,
        marginBp(r),
      ],
      target: { document: r.documentId },
    })),
    totals: [
      total(
        "total",
        "Total",
        sum(invoices.map((r) => r.sales)),
        sum(invoices.map((r) => r.cost)),
        sum(invoices.map((r) => r.profit)),
      ),
    ],
  }),
  profitByItem: ({ items }, masters) => ({
    columns: [
      text("Item"),
      quantity("Quantity"),
      amount("Sales"),
      amount("Cost"),
      amount("Profit"),
      { title: "Margin", kind: "percent" },
    ],
    rows: items.map((r) => ({
      key: r.itemId,
      cells: [nameOf(masters.items, r.itemId), r.quantity, r.sales, r.cost, r.profit, marginBp(r)],
      target: { item: r.itemId },
    })),
    totals: [
      total(
        "total",
        "Total",
        undefined,
        sum(items.map((r) => r.sales)),
        sum(items.map((r) => r.cost)),
        sum(items.map((r) => r.profit)),
      ),
    ],
  }),
};

/** Lays out a report's result as a table. */
export function reportTable(
  key: ReportKey,
  result: unknown,
  masters: CompanyMasters,
  request: ReportRequest,
): Table {
  const kind: ReportKind = REPORTS[key];
  const subject =
    kind.needs === "ledger"
      ? nameOf(masters.ledgers, request.ledgerId)
      : kind.needs === "item"
        ? nameOf(masters.items, request.itemId)
        : "";
  const when = kind.asOn
    ? `as on ${formatDate(request.to)}`
    : `${formatDate(request.from)} to ${formatDate(request.to)}`;
  const build = REPORT_TABLES[key] as Builder<ReportName>;
  return {
    title: `${kind.name}${subject && `: ${subject}`}, ${when}`,
    ...build(result as never, masters, request),
  };
}
