/** Ledger statement, day book, cash book and bank book. */
import { activityFromVouchers, NO_ACTIVITY, openingForPeriod } from "./activity.ts";
import type { Books } from "./books.ts";
import { type DateOnly, isWithin, type Period } from "./dates.ts";
import type { Ledger } from "./ledgers.ts";
import { add, type Paise, ZERO } from "./money.ts";
import type { VoucherType } from "./voucher.ts";
import { type Side, signedAmount } from "./voucher-balance.ts";
import { effectiveVouchers, latestVersions, type Voucher } from "./voucher-lifecycle.ts";

export interface StatementEntry {
  readonly voucherId: string;
  readonly date: DateOnly;
  readonly type: VoucherType;
  readonly number?: string;
  readonly narration?: string;
  readonly side: Side;
  readonly amount: Paise;
  /** The ledgers on the other side of the voucher, for the "Particulars" column. */
  readonly otherLedgerIds: readonly string[];
  /** Balance after this entry. Signed, debit positive. */
  readonly balance: Paise;
}

export interface LedgerStatement {
  readonly ledgerId: string;
  readonly period: Period;
  readonly opening: Paise;
  readonly entries: readonly StatementEntry[];
  readonly debit: Paise;
  readonly credit: Paise;
  readonly closing: Paise;
}

/** Order vouchers appear in reports: by date, then by when they were made. */
export function compareVouchers(a: Voucher, b: Voucher): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** One ledger's entries over a period, with opening, running and closing balances. */
export function ledgerStatement(books: Books, ledger: Ledger, period: Period): LedgerStatement {
  const activity = activityFromVouchers(books, period).get(ledger.id) ?? NO_ACTIVITY;
  const opening = openingForPeriod(books, ledger, activity, period);
  const entries: StatementEntry[] = [];
  let balance = opening;
  const vouchers = effectiveVouchers(books.vouchers, books)
    .filter((v) => isWithin(v.date, period))
    .sort(compareVouchers);
  for (const voucher of vouchers) {
    for (const line of voucher.lines) {
      if (line.ledgerId !== ledger.id) continue;
      balance = add(balance, signedAmount(line));
      const others = voucher.lines.filter((l) => l.side !== line.side).map((l) => l.ledgerId);
      entries.push({
        voucherId: voucher.id,
        date: voucher.date,
        type: voucher.type,
        side: line.side,
        amount: line.amount,
        otherLedgerIds: [...new Set(others)],
        balance,
        ...(voucher.number === undefined ? {} : { number: voucher.number }),
        ...(voucher.narration === undefined ? {} : { narration: voucher.narration }),
      });
    }
  }
  return {
    ledgerId: ledger.id,
    period,
    opening,
    entries,
    debit: activity.debit,
    credit: activity.credit,
    closing: balance,
  };
}

export interface DayBookEntry {
  readonly voucher: Voucher;
  /** The voucher total (its debits). Zero for a cancelled voucher, which stays listed. */
  readonly amount: Paise;
}

/** Every voucher in the period, in order, including cancelled ones so numbers have no gaps. */
export function dayBook(books: Books, period: Period, type?: VoucherType): DayBookEntry[] {
  return latestVersions(books.vouchers)
    .filter(
      (v) =>
        (v.status === "posted" ||
          v.status === "cancelled" ||
          (v.status === "provisional" && books.includeProvisional === true)) &&
        isWithin(v.date, period) &&
        (type === undefined || v.type === type),
    )
    .sort(compareVouchers)
    .map((voucher) => ({
      voucher,
      amount:
        voucher.status === "cancelled"
          ? ZERO
          : voucher.lines.reduce((t, l) => (l.side === "Dr" ? add(t, l.amount) : t), ZERO),
    }));
}
