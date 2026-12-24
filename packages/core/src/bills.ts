/** Bill-wise details: matching party amounts to specific invoices. */
import type { DateOnly } from "./dates.ts";
import { type Paise, sum } from "./money.ts";

/**
 * How part of a party line is matched, with Tally's meanings:
 * new = New Ref, against = Agst Ref, advance = Advance, onAccount = On Account.
 */
export type BillAllocation =
  | {
      readonly kind: "new";
      readonly ref: string;
      readonly amount: Paise;
      /** Left out when the party's credit period decides it. */
      readonly dueDate?: DateOnly;
    }
  | { readonly kind: "against" | "advance"; readonly ref: string; readonly amount: Paise }
  | { readonly kind: "onAccount"; readonly amount: Paise };

export type BillAllocationError =
  | { readonly code: "BILLS_NOT_ALLOWED"; readonly lineIndex: number }
  | { readonly code: "BILLS_REQUIRED"; readonly lineIndex: number }
  | { readonly code: "BILL_REF_REQUIRED"; readonly lineIndex: number; readonly billIndex: number }
  | { readonly code: "BILL_AMOUNT_INVALID"; readonly lineIndex: number; readonly billIndex: number }
  | {
      readonly code: "BILLS_DO_NOT_ADD_UP";
      readonly lineIndex: number;
      readonly expected: Paise;
      readonly actual: Paise;
    };

/** Checks one line's allocations: needed for bill-wise ledgers only, and adding up exactly. */
export function checkBillAllocations(
  line: { readonly amount: Paise; readonly bills?: readonly BillAllocation[] },
  lineIndex: number,
  billWise: boolean,
): BillAllocationError[] {
  const bills = line.bills ?? [];
  if (!billWise) return bills.length > 0 ? [{ code: "BILLS_NOT_ALLOWED", lineIndex }] : [];
  if (bills.length === 0) return [{ code: "BILLS_REQUIRED", lineIndex }];
  const errors: BillAllocationError[] = [];
  bills.forEach((bill, billIndex) => {
    if (bill.kind !== "onAccount" && bill.ref.trim() === "") {
      errors.push({ code: "BILL_REF_REQUIRED", lineIndex, billIndex });
    }
    if (bill.amount <= 0) errors.push({ code: "BILL_AMOUNT_INVALID", lineIndex, billIndex });
  });
  const actual = sum(bills.map((b) => b.amount));
  if (actual !== line.amount) {
    errors.push({ code: "BILLS_DO_NOT_ADD_UP", lineIndex, expected: line.amount, actual });
  }
  return errors;
}
