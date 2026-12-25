/** Party outstanding: which bills are unpaid, and how old they are. */
import type { BillAllocation } from "./bills.ts";
import { addDays, type DateOnly, daysBetween } from "./dates.ts";
import type { Ledger } from "./ledgers.ts";
import { abs, add, negate, type Paise, paise, subtract, sum, ZERO } from "./money.ts";
import { signedAmount } from "./voucher-balance.ts";
import { effectiveVouchers, type Voucher } from "./voucher-lifecycle.ts";

/** Upper limits of the ageing buckets in days; the last bucket is everything beyond. */
export const DEFAULT_AGEING_DAYS: readonly number[] = [30, 60, 90];

export interface OutstandingBill {
  readonly ref: string;
  readonly date: DateOnly;
  readonly dueDate: DateOnly;
  /** The bill's first amount. Signed: positive means the party owes us. */
  readonly billAmount: Paise;
  /** What is still open, with the same sign convention. */
  readonly pending: Paise;
  /** Days past the due date; zero or less means not yet due. */
  readonly overdueDays: number;
  /** True when payments quote this reference but no bill was ever raised for it. */
  readonly unmatched: boolean;
  readonly voucherId?: string;
}

export interface PartyOutstanding {
  readonly ledgerId: string;
  /** Open bills, oldest first. */
  readonly bills: readonly OutstandingBill[];
  /** Amounts not matched to any bill. Signed. */
  readonly onAccount: Paise;
  /** Bills plus on-account: always the party's ledger balance. */
  readonly total: Paise;
  /** Pending bill amounts by age, one more entry than the bucket limits. */
  readonly ageing: readonly Paise[];
}

export interface OutstandingOptions {
  readonly asOf: DateOnly;
  readonly booksBeginOn: DateOnly;
  readonly ageingDays?: readonly number[];
  /** Count age from the bill date (default) or from the due date. */
  readonly ageFrom?: "billDate" | "dueDate";
  readonly includeProvisional?: boolean;
}

interface OpenBill {
  date: DateOnly;
  dueDate: DateOnly | undefined;
  billAmount: Paise;
  pending: Paise;
  raised: boolean;
  voucherId: string | undefined;
}

/** Works out every open bill of the given parties. Pass all vouchers; others are ignored. */
export function partyOutstanding(
  parties: Iterable<Ledger>,
  vouchers: Iterable<Voucher>,
  options: OutstandingOptions,
): PartyOutstanding[] {
  const states = new Map<
    string,
    { ledger: Ledger; bills: Map<string, OpenBill>; onAccount: Paise }
  >();
  const record = (
    ledgerId: string,
    allocation: BillAllocation,
    sign: 1 | -1,
    date: DateOnly,
    voucherId?: string,
  ) => {
    const state = states.get(ledgerId);
    if (!state) return;
    const amount = sign === 1 ? allocation.amount : negate(allocation.amount);
    if (allocation.kind === "onAccount") {
      state.onAccount = add(state.onAccount, amount);
      return;
    }
    const bill = state.bills.get(allocation.ref);
    const raises = allocation.kind !== "against";
    const dueDate = allocation.kind === "new" ? allocation.dueDate : undefined;
    // A number used again after its bill was settled is a new bill, as in a supplier's new year.
    const reused = bill?.raised === true && bill.pending === 0 && raises;
    if (!bill || reused) {
      state.bills.set(allocation.ref, {
        date,
        dueDate,
        billAmount: raises ? amount : ZERO,
        pending: amount,
        raised: raises,
        voucherId,
      });
      return;
    }
    bill.pending = add(bill.pending, amount);
    if (raises && !bill.raised) {
      bill.raised = true;
      bill.date = date;
      bill.dueDate = dueDate;
      bill.billAmount = amount;
      bill.voucherId = voucherId;
    }
  };

  for (const ledger of parties) {
    states.set(ledger.id, { ledger, bills: new Map(), onAccount: ZERO });
    let unallocated = ledger.opening
      ? signedAmount({ ...ledger.opening, ledgerId: ledger.id })
      : ZERO;
    for (const bill of ledger.openingBills ?? []) {
      const sign = bill.side === "Dr" ? 1 : -1;
      unallocated = subtract(unallocated, paise(sign * bill.amount));
      const { ref, amount, dueDate } = bill;
      record(
        ledger.id,
        { kind: "new", ref, amount, ...(dueDate ? { dueDate } : {}) },
        sign,
        bill.date,
      );
    }
    const state = states.get(ledger.id);
    if (state) state.onAccount = add(state.onAccount, unallocated);
  }

  const inOrder = effectiveVouchers(vouchers, options).sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
  for (const voucher of inOrder) {
    if (voucher.date > options.asOf) continue;
    for (const line of voucher.lines) {
      const sign = line.side === "Dr" ? 1 : -1;
      const bills = line.bills ?? [{ kind: "onAccount", amount: line.amount } as const];
      for (const bill of bills) record(line.ledgerId, bill, sign, voucher.date, voucher.id);
    }
  }

  const limits = options.ageingDays ?? DEFAULT_AGEING_DAYS;
  return [...states.values()].map(({ ledger, bills, onAccount }) => {
    const ageing: Paise[] = Array.from({ length: limits.length + 1 }, () => ZERO);
    const open: OutstandingBill[] = [];
    for (const [ref, bill] of bills) {
      if (bill.pending === 0) continue;
      const dueDate = bill.dueDate ?? addDays(bill.date, ledger.creditDays ?? 0);
      const age = daysBetween(options.ageFrom === "dueDate" ? dueDate : bill.date, options.asOf);
      const found = limits.findIndex((limit) => age <= limit);
      const bucket = found === -1 ? limits.length : found;
      ageing[bucket] = add(ageing[bucket] ?? ZERO, bill.pending);
      open.push({
        ref,
        date: bill.date,
        dueDate,
        billAmount: bill.billAmount,
        pending: bill.pending,
        overdueDays: daysBetween(dueDate, options.asOf),
        unmatched: !bill.raised,
        ...(bill.voucherId === undefined ? {} : { voucherId: bill.voucherId }),
      });
    }
    open.sort((a, b) => (a.date === b.date ? (a.ref < b.ref ? -1 : 1) : a.date < b.date ? -1 : 1));
    const total = add(sum(open.map((b) => b.pending)), onAccount);
    return { ledgerId: ledger.id, bills: open, onAccount, total, ageing };
  });
}

/**
 * Suggests how to match a receipt or payment: oldest bills first, any extra on account. `side` is
 * the side of the new party line, so a receipt (Cr) settles what the party owes us.
 */
export function allocateOldestFirst(
  bills: readonly OutstandingBill[],
  amount: Paise,
  side: "Dr" | "Cr",
): BillAllocation[] {
  const result: BillAllocation[] = [];
  let left = amount;
  for (const bill of bills) {
    if (left <= 0) break;
    const settles = side === "Cr" ? bill.pending > 0 : bill.pending < 0;
    if (!settles) continue;
    const open = abs(bill.pending);
    const used = paise(Math.min(open, left));
    result.push({ kind: "against", ref: bill.ref, amount: used });
    left = subtract(left, used);
  }
  if (left > 0) result.push({ kind: "onAccount", amount: left });
  return result;
}

export interface CreditCheck {
  readonly balance: Paise;
  readonly limit: Paise;
  /** How far the new balance would be over the limit; zero when within it. */
  readonly excess: Paise;
}

/** Compares a customer's balance plus a new invoice with their credit limit, if they have one. */
export function checkCredit(
  ledger: Ledger,
  outstanding: Paise,
  newInvoice: Paise,
): CreditCheck | undefined {
  if (ledger.creditLimit === undefined) return undefined;
  const balance = add(outstanding, newInvoice);
  const excess = paise(Math.max(0, subtract(balance, ledger.creditLimit)));
  return { balance, limit: ledger.creditLimit, excess };
}
