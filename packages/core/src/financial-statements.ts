/** Profit and loss account and balance sheet, laid out the way Tally does. */
import type { ActivityByLedger } from "./activity.ts";
import type { Books } from "./books.ts";
import type { Period } from "./dates.ts";
import { add, negate, type Paise, paise, subtract, sum } from "./money.ts";
import {
  balancesByGroup,
  type GroupRow,
  profitBroughtForward,
  type StockValues,
  stockFromBooksBegin,
  trialBalance,
} from "./trial-balance.ts";

export interface ProfitAndLoss {
  readonly period: Period;
  readonly openingStock: Paise;
  readonly closingStock: Paise;
  /** Groups above the gross profit line: purchases and direct expenses, sales and direct income. */
  readonly tradingExpenses: readonly GroupRow[];
  readonly tradingIncome: readonly GroupRow[];
  readonly indirectExpenses: readonly GroupRow[];
  readonly indirectIncome: readonly GroupRow[];
  /** Positive is a profit, negative a loss. */
  readonly grossProfit: Paise;
  readonly netProfit: Paise;
}

/** What a group earned (income) or cost (expenses) during the period, as a signed debit. */
function movement(row: GroupRow): Paise {
  return subtract(row.balances.debit, row.balances.credit);
}

/**
 * Profit and loss for a period: gross profit from trading, then net profit after indirect items.
 * Amounts come from movements inside the period, plus opening balances of income and expense
 * ledgers when the period reaches back to the start of the books.
 */
export function profitAndLoss(
  books: Books,
  activity: ActivityByLedger,
  period: Period,
  stockValues: StockValues,
): ProfitAndLoss {
  const stock = stockFromBooksBegin(books, period, stockValues);
  const rows = balancesByGroup(books, activity, period);
  const pick = (nature: "Income" | "Expenses", trading: boolean) =>
    rows.filter((r) => r.group.nature === nature && r.group.affectsGrossProfit === trading);
  const fromStart = period.from <= books.company.booksBeginOn;
  const result = (selected: readonly GroupRow[]) =>
    negate(sum(selected.map((r) => (fromStart ? r.balances.closing : movement(r)))));

  const tradingExpenses = pick("Expenses", true);
  const tradingIncome = pick("Income", true);
  const indirectExpenses = pick("Expenses", false);
  const indirectIncome = pick("Income", false);
  const stockGrowth = subtract(stock.periodEnd, stock.periodStart);
  const grossProfit = add(result([...tradingIncome, ...tradingExpenses]), stockGrowth);
  return {
    period,
    openingStock: stock.periodStart,
    closingStock: stock.periodEnd,
    tradingExpenses,
    tradingIncome,
    indirectExpenses,
    indirectIncome,
    grossProfit,
    netProfit: add(grossProfit, result([...indirectIncome, ...indirectExpenses])),
  };
}

export interface BalanceSheet {
  readonly period: Period;
  readonly liabilities: readonly GroupRow[];
  readonly assets: readonly GroupRow[];
  readonly closingStock: Paise;
  /** Profit of earlier years, positive for a profit. */
  readonly profitBroughtForward: Paise;
  /** Profit from the start of this financial year, positive for a profit. */
  readonly currentProfit: Paise;
  /** See `TrialBalance.openingDifference`. Positive sits with the assets. */
  readonly openingDifference: Paise;
  readonly totalLiabilities: Paise;
  readonly totalAssets: Paise;
}

/**
 * Balance sheet at the end of `period`, which must start on the first day of a financial year
 * (use `financialYearPeriod(...).from`). Total assets always equal total liabilities.
 */
export function balanceSheet(
  books: Books,
  activity: ActivityByLedger,
  period: Period,
  stockValues: StockValues,
): BalanceSheet {
  const stock = stockFromBooksBegin(books, period, stockValues);
  const trial = trialBalance(books, activity, period, stock);
  const liabilities = trial.groups.filter((g) => g.group.nature === "Liabilities");
  const assets = trial.groups.filter((g) => g.group.nature === "Assets");
  const earned = trial.groups.filter(
    (g) => g.group.nature === "Income" || g.group.nature === "Expenses",
  );
  const currentProfit = add(
    negate(sum(earned.map((g) => g.balances.closing))),
    subtract(stock.periodEnd, stock.yearStart),
  );
  const broughtForward = negate(profitBroughtForward(books, activity, period, stock));
  const { openingDifference } = trial;
  const positive = (amount: Paise) => paise(Math.max(0, amount));
  return {
    period,
    liabilities,
    assets,
    closingStock: stock.periodEnd,
    profitBroughtForward: broughtForward,
    currentProfit,
    openingDifference,
    totalLiabilities: sum([
      negate(sum(liabilities.map((g) => g.balances.closing))),
      broughtForward,
      currentProfit,
      positive(negate(openingDifference)),
    ]),
    totalAssets: sum([
      ...assets.map((g) => g.balances.closing),
      stock.periodEnd,
      positive(openingDifference),
    ]),
  };
}
