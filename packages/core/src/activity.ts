/**
 * Ledger activity: the per-ledger sums every financial report starts from.
 *
 * Income and expense ledgers start each financial year at zero; what they held before moves to
 * profit brought forward. So activity keeps amounts from before the year apart.
 */
import type { Books } from "./books.ts";
import { type DateOnly, financialYearPeriod, financialYearStart, type Period } from "./dates.ts";
import { type Group, type GroupTree, groupPath } from "./groups.ts";
import type { Ledger } from "./ledgers.ts";
import { add, type Paise, sum, ZERO } from "./money.ts";
import { signedAmount } from "./voucher-balance.ts";
import { effectiveVouchers } from "./voucher-lifecycle.ts";

export interface LedgerActivity {
  /** Vouchers before the financial year in which the period starts. Signed, debit positive. */
  readonly beforeYear: Paise;
  /** Vouchers from the start of that year up to the day before the period. Signed. */
  readonly yearToPeriod: Paise;
  /** Total debits inside the period. */
  readonly debit: Paise;
  /** Total credits inside the period. */
  readonly credit: Paise;
}

export const NO_ACTIVITY: LedgerActivity = {
  beforeYear: ZERO,
  yearToPeriod: ZERO,
  debit: ZERO,
  credit: ZERO,
};

/**
 * Activity by ledger ID. A database may compute the same four sums itself for speed; a test must
 * then prove it agrees with `activityFromVouchers`.
 */
export type ActivityByLedger = ReadonlyMap<string, LedgerActivity>;

/** The first day of the financial year in which a report period starts. */
export function yearStartOf(date: DateOnly): DateOnly {
  return financialYearPeriod(financialYearStart(date)).from;
}

/** Sums effective vouchers per ledger for a report period. */
export function activityFromVouchers(books: Books, period: Period): ActivityByLedger {
  const yearStart = yearStartOf(period.from);
  const totals = new Map<string, { -readonly [K in keyof LedgerActivity]: Paise }>();
  for (const voucher of effectiveVouchers(books.vouchers, books)) {
    if (voucher.date > period.to) continue;
    for (const line of voucher.lines) {
      let row = totals.get(line.ledgerId);
      if (!row) {
        row = { ...NO_ACTIVITY };
        totals.set(line.ledgerId, row);
      }
      if (voucher.date >= period.from) {
        if (line.side === "Dr") row.debit = add(row.debit, line.amount);
        else row.credit = add(row.credit, line.amount);
      } else {
        const key = voucher.date < yearStart ? "beforeYear" : "yearToPeriod";
        row[key] = add(row[key], signedAmount(line));
      }
    }
  }
  return totals;
}

/** A ledger's opening balance when the books began. Signed, debit positive. */
export function openingAmount(ledger: Ledger): Paise {
  return ledger.opening ? signedAmount({ ...ledger.opening, ledgerId: ledger.id }) : ZERO;
}

/** True for income and expense ledgers, which restart at zero every financial year. */
export function isProfitAndLoss(tree: GroupTree, ledger: Ledger): boolean {
  const primary: Group | undefined = groupPath(tree, ledger.groupId).at(-1);
  return primary?.nature === "Income" || primary?.nature === "Expenses";
}

/**
 * A ledger's balance at the start of the period. Income and expense ledgers carry only what
 * happened since the financial year began.
 */
export function openingForPeriod(
  books: Books,
  ledger: Ledger,
  activity: LedgerActivity,
  period: Period,
): Paise {
  const carriesForward =
    !isProfitAndLoss(books.tree, ledger) ||
    yearStartOf(period.from) <= yearStartOf(books.company.booksBeginOn);
  return carriesForward
    ? sum([openingAmount(ledger), activity.beforeYear, activity.yearToPeriod])
    : activity.yearToPeriod;
}
