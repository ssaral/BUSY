/** Cash book and bank book: money accounts day by day. */
import type { Books } from "./books.ts";
import type { DateOnly, Period } from "./dates.ts";
import { isUnder } from "./groups.ts";
import { type LedgerStatement, ledgerStatement } from "./ledger-statement.ts";
import { add, type Paise, sum, ZERO } from "./money.ts";

export interface DayTotal {
  readonly date: DateOnly;
  readonly receipts: Paise;
  readonly payments: Paise;
  /** Balance at the end of the day. Signed; a negative cash balance signals a mistake. */
  readonly closing: Paise;
}

export interface MoneyBook {
  readonly statement: LedgerStatement;
  /** Only days that have entries. */
  readonly days: readonly DayTotal[];
}

/** Totals a statement by day. */
export function dailyTotals(statement: LedgerStatement): DayTotal[] {
  const days = new Map<DateOnly, DayTotal>();
  for (const entry of statement.entries) {
    const day = days.get(entry.date);
    const [receipt, payment] = entry.side === "Dr" ? [entry.amount, ZERO] : [ZERO, entry.amount];
    days.set(entry.date, {
      date: entry.date,
      receipts: add(day?.receipts ?? ZERO, receipt),
      payments: add(day?.payments ?? ZERO, payment),
      closing: entry.balance,
    });
  }
  return [...days.values()];
}

function moneyBooks(books: Books, period: Period, kind: "cash" | "bank"): MoneyBook[] {
  const keys = kind === "cash" ? (["cashInHand"] as const) : (["bankAccounts", "bankOd"] as const);
  return [...books.ledgers.values()]
    .filter((ledger) => isUnder(books.tree, ledger.groupId, ...keys))
    .map((ledger) => {
      const statement = ledgerStatement(books, ledger, period);
      return { statement, days: dailyTotals(statement) };
    });
}

/** One book per cash ledger. */
export function cashBook(books: Books, period: Period): MoneyBook[] {
  return moneyBooks(books, period, "cash");
}

/** One book per bank account or overdraft. */
export function bankBook(books: Books, period: Period): MoneyBook[] {
  return moneyBooks(books, period, "bank");
}

/** The combined closing balance of several books. */
export function totalClosing(books: readonly MoneyBook[]): Paise {
  return sum(books.map((b) => b.statement.closing));
}
