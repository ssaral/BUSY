/** Trial balance and the group tree of balances that the other statements reuse. */
import {
  type ActivityByLedger,
  isProfitAndLoss,
  NO_ACTIVITY,
  openingAmount,
  openingForPeriod,
  yearStartOf,
} from "./activity.ts";
import type { Books } from "./books.ts";
import type { Period } from "./dates.ts";
import type { Group } from "./groups.ts";
import { add, negate, type Paise, subtract, sum, ZERO } from "./money.ts";
import { nameKey } from "./names.ts";

/** Balances over a period. Opening and closing are signed, debit positive. */
export interface Balances {
  readonly opening: Paise;
  readonly debit: Paise;
  readonly credit: Paise;
  readonly closing: Paise;
}

export const NO_BALANCES: Balances = { opening: ZERO, debit: ZERO, credit: ZERO, closing: ZERO };

export function addBalances(a: Balances, b: Balances): Balances {
  return {
    opening: add(a.opening, b.opening),
    debit: add(a.debit, b.debit),
    credit: add(a.credit, b.credit),
    closing: add(a.closing, b.closing),
  };
}

export interface LedgerRow {
  readonly ledgerId: string;
  readonly name: string;
  readonly balances: Balances;
}

/** A group with its own ledgers and sub-groups. Its balances include everything below it. */
export interface GroupRow {
  readonly group: Group;
  readonly balances: Balances;
  readonly groups: readonly GroupRow[];
  readonly ledgers: readonly LedgerRow[];
}

/**
 * Value of stock on the dates a report needs. Stage 1 takes these as input; the inventory engine
 * computes them from stock movements. All are values at the start of the named day.
 */
export interface StockValues {
  readonly booksBegin: Paise;
  readonly yearStart: Paise;
  readonly periodStart: Paise;
  /** Value at the end of the period's last day. */
  readonly periodEnd: Paise;
}

export const NO_STOCK: StockValues = {
  booksBegin: ZERO,
  yearStart: ZERO,
  periodStart: ZERO,
  periodEnd: ZERO,
};

/**
 * Stock values with dates before the books began replaced by the value they began with. A company
 * that starts mid-year has no books, and so no stock value, on 1 April of its first year.
 */
export function stockFromBooksBegin(books: Books, period: Period, stock: StockValues): StockValues {
  const { booksBeginOn } = books.company;
  return {
    ...stock,
    yearStart: yearStartOf(period.from) <= booksBeginOn ? stock.booksBegin : stock.yearStart,
    periodStart: period.from <= booksBeginOn ? stock.booksBegin : stock.periodStart,
  };
}

const byName = (a: string, b: string) => (nameKey(a) < nameKey(b) ? -1 : 1);

/** Every primary group with balances rolled up from ledgers, groups in creation order. */
export function balancesByGroup(
  books: Books,
  activity: ActivityByLedger,
  period: Period,
): GroupRow[] {
  const ledgersOf = new Map<string, LedgerRow[]>();
  for (const ledger of books.ledgers.values()) {
    const own = activity.get(ledger.id) ?? NO_ACTIVITY;
    const opening = openingForPeriod(books, ledger, own, period);
    const { debit, credit } = own;
    const closing = subtract(add(opening, debit), credit);
    const row = {
      ledgerId: ledger.id,
      name: ledger.name,
      balances: { opening, debit, credit, closing },
    };
    const rows = ledgersOf.get(ledger.groupId);
    if (rows) rows.push(row);
    else ledgersOf.set(ledger.groupId, [row]);
  }
  const build = (group: Group): GroupRow => {
    const groups = (books.tree.childrenOf.get(group.id) ?? []).map(build);
    const ledgers = (ledgersOf.get(group.id) ?? []).sort((a, b) => byName(a.name, b.name));
    const balances = [...groups, ...ledgers].reduce(
      (t, r) => addBalances(t, r.balances),
      NO_BALANCES,
    );
    return { group, balances, groups, ledgers };
  };
  return (books.tree.childrenOf.get(null) ?? []).map(build);
}

/**
 * Profit of all earlier financial years, as a signed balance (a profit is a credit, so negative).
 * It is what income and expense ledgers held before this year, less the growth in stock value.
 */
export function profitBroughtForward(
  books: Books,
  activity: ActivityByLedger,
  period: Period,
  stock: StockValues,
): Paise {
  if (yearStartOf(period.from) <= yearStartOf(books.company.booksBeginOn)) return ZERO;
  let total = ZERO;
  for (const ledger of books.ledgers.values()) {
    if (!isProfitAndLoss(books.tree, ledger)) continue;
    const before = (activity.get(ledger.id) ?? NO_ACTIVITY).beforeYear;
    total = sum([total, openingAmount(ledger), before]);
  }
  return subtract(total, subtract(stock.yearStart, stock.booksBegin));
}

export interface TrialBalance {
  readonly period: Period;
  readonly groups: readonly GroupRow[];
  /** Stock held at the start of the financial year, always a debit. */
  readonly openingStock: Paise;
  readonly profitBroughtForward: Paise;
  /**
   * What the opening balances fail to add up to, shown the way Tally shows "Difference in opening
   * balances". Zero for a properly started company. Signed so that everything adds up to zero.
   */
  readonly openingDifference: Paise;
  /** Sum of all debit closing balances; always equal to `totalCredit`. */
  readonly totalDebit: Paise;
  readonly totalCredit: Paise;
}

/** Collects every ledger row under the given groups. */
export function allLedgerRows(groups: readonly GroupRow[]): LedgerRow[] {
  return groups.flatMap((g) => [...g.ledgers, ...allLedgerRows(g.groups)]);
}

/**
 * Trial balance for a period, by group with ledgers underneath. Total debits always equal total
 * credits; if the opening balances did not, the gap appears as its own row instead of hiding.
 */
export function trialBalance(
  books: Books,
  activity: ActivityByLedger,
  period: Period,
  stockValues: StockValues = NO_STOCK,
): TrialBalance {
  const stock = stockFromBooksBegin(books, period, stockValues);
  const groups = balancesByGroup(books, activity, period);
  const broughtForward = profitBroughtForward(books, activity, period, stock);
  const openings = sum([...books.ledgers.values()].map(openingAmount));
  const openingDifference = negate(add(openings, stock.booksBegin));
  const closings = [
    ...allLedgerRows(groups).map((r) => r.balances.closing),
    stock.yearStart,
    broughtForward,
    openingDifference,
  ];
  return {
    period,
    groups,
    openingStock: stock.yearStart,
    profitBroughtForward: broughtForward,
    openingDifference,
    totalDebit: sum(closings.filter((c) => c > 0)),
    totalCredit: negate(sum(closings.filter((c) => c < 0))),
  };
}
