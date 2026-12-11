/**
 * The most important rule in double-entry accounting: total debits equal total credits.
 * Every voucher must pass `checkBalanced` before it can be posted. See docs/RULES.md (R2).
 *
 * Lines store a side (Dr/Cr) and a positive amount, matching how accountants read vouchers.
 * Conversions to signed amounts (for example Tally XML, where debits are negative) happen only
 * at integration boundaries, never inside the engine.
 */
import { add, type Paise, paise, subtract, ZERO } from "./money.ts";
import { err, ok, type Result } from "./result.ts";

export type Side = "Dr" | "Cr";

export interface LedgerLine {
  readonly ledgerId: string;
  readonly side: Side;
  /** Always greater than zero. The side carries the direction. */
  readonly amount: Paise;
}

export type BalanceError =
  | { readonly code: "TOO_FEW_LINES"; readonly count: number }
  | { readonly code: "NON_POSITIVE_AMOUNT"; readonly lineIndex: number }
  | {
      readonly code: "UNBALANCED";
      readonly debit: Paise;
      readonly credit: Paise;
      /** debit minus credit */
      readonly difference: Paise;
    };

export interface BalanceTotals {
  readonly debit: Paise;
  readonly credit: Paise;
}

/** Returns the totals if the lines form a valid balanced entry, or every problem found. */
export function checkBalanced(
  lines: readonly LedgerLine[],
): Result<BalanceTotals, readonly BalanceError[]> {
  const errors: BalanceError[] = [];
  if (lines.length < 2) errors.push({ code: "TOO_FEW_LINES", count: lines.length });

  let debit = ZERO;
  let credit = ZERO;
  lines.forEach((line, lineIndex) => {
    if (line.amount <= 0) {
      errors.push({ code: "NON_POSITIVE_AMOUNT", lineIndex });
      return;
    }
    if (line.side === "Dr") debit = add(debit, line.amount);
    else credit = add(credit, line.amount);
  });

  if (debit !== credit) {
    errors.push({ code: "UNBALANCED", debit, credit, difference: subtract(debit, credit) });
  }
  return errors.length > 0 ? err(errors) : ok({ debit, credit });
}

/** Signed view of a line: debit positive, credit negative. Useful for running balances. */
export function signedAmount(line: LedgerLine): Paise {
  return line.side === "Dr" ? line.amount : paise(-line.amount);
}
