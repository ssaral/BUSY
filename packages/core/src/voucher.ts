/**
 * The voucher: one shape for every accounting transaction, and the rules each type must follow.
 * See docs/ENGINE.md ("The voucher").
 */
import { type BillAllocation, type BillAllocationError, checkBillAllocations } from "./bills.ts";
import type { Company } from "./company.ts";
import type { DateOnly } from "./dates.ts";
import { type GroupTree, isUnder } from "./groups.ts";
import { isCashOrBank, type Ledger } from "./ledgers.ts";
import { err, ok, type Result } from "./result.ts";
import { type BalanceError, checkBalanced, type LedgerLine, type Side } from "./voucher-balance.ts";

export const VOUCHER_TYPES = [
  "sales",
  "purchase",
  "receipt",
  "payment",
  "journal",
  "contra",
  "creditNote",
  "debitNote",
] as const;

export type VoucherType = (typeof VOUCHER_TYPES)[number];

export interface VoucherLine extends LedgerLine {
  /** How a party line is matched to bills. Must add up to the line amount. */
  readonly bills?: readonly BillAllocation[];
}

/** What the user enters: everything except identity, number and state. */
export interface VoucherContent {
  readonly type: VoucherType;
  readonly date: DateOnly;
  /** The customer or supplier (or cash) on invoices and notes. */
  readonly partyLedgerId?: string;
  /** The other side's document, such as a supplier's invoice number. */
  readonly reference?: string;
  readonly referenceDate?: DateOnly;
  readonly narration?: string;
  readonly lines: readonly VoucherLine[];
}

/** Masters needed to validate vouchers. */
export interface BooksContext {
  readonly company: Company;
  readonly tree: GroupTree;
  readonly ledgers: ReadonlyMap<string, Ledger>;
}

export type VoucherError =
  | BalanceError
  | BillAllocationError
  | { readonly code: "LEDGER_NOT_FOUND"; readonly lineIndex: number; readonly ledgerId: string }
  | { readonly code: "BEFORE_BOOKS_BEGIN"; readonly booksBeginOn: DateOnly }
  | { readonly code: "PARTY_REQUIRED" }
  | { readonly code: "PARTY_LINE_MISSING"; readonly expectedSide: Side }
  | { readonly code: "CASH_OR_BANK_REQUIRED"; readonly expectedSide: Side }
  | { readonly code: "CASH_OR_BANK_NOT_ALLOWED"; readonly lineIndex: number }
  | { readonly code: "ONLY_CASH_OR_BANK_ALLOWED"; readonly lineIndex: number }
  | { readonly code: "SALES_LINE_MISSING" }
  | { readonly code: "PURCHASE_LINE_MISSING" };

/** The side the party's line takes on invoices and notes. */
export const PARTY_SIDE = {
  sales: "Dr",
  purchase: "Cr",
  creditNote: "Cr",
  debitNote: "Dr",
} as const satisfies Partial<Record<VoucherType, Side>>;

export type InvoiceType = keyof typeof PARTY_SIDE;

export function isInvoiceType(type: VoucherType): type is InvoiceType {
  return type in PARTY_SIDE;
}

export const oppositeSide = (side: Side): Side => (side === "Dr" ? "Cr" : "Dr");

function checkTypeRules(content: VoucherContent, books: BooksContext): VoucherError[] {
  const errors: VoucherError[] = [];
  const { type, lines } = content;
  const cashOrBank = lines.map((line) => {
    const ledger = books.ledgers.get(line.ledgerId);
    return ledger !== undefined && isCashOrBank(ledger, books.tree);
  });

  if (type === "contra") {
    lines.forEach((line, lineIndex) => {
      if (books.ledgers.has(line.ledgerId) && !cashOrBank[lineIndex]) {
        errors.push({ code: "ONLY_CASH_OR_BANK_ALLOWED", lineIndex });
      }
    });
  } else if (type === "journal") {
    cashOrBank.forEach((found, lineIndex) => {
      if (found) errors.push({ code: "CASH_OR_BANK_NOT_ALLOWED", lineIndex });
    });
  } else if (type === "receipt" || type === "payment") {
    const moneySide: Side = type === "receipt" ? "Dr" : "Cr";
    if (!lines.some((line, i) => cashOrBank[i] && line.side === moneySide)) {
      errors.push({ code: "CASH_OR_BANK_REQUIRED", expectedSide: moneySide });
    }
    // Money on both sides would be a transfer, which belongs in a contra.
    lines.forEach((line, lineIndex) => {
      if (cashOrBank[lineIndex] && line.side !== moneySide) {
        errors.push({ code: "CASH_OR_BANK_NOT_ALLOWED", lineIndex });
      }
    });
  } else if (isInvoiceType(type)) {
    const partySide = PARTY_SIDE[type];
    if (content.partyLedgerId === undefined) {
      errors.push({ code: "PARTY_REQUIRED" });
    } else if (!lines.some((l) => l.ledgerId === content.partyLedgerId && l.side === partySide)) {
      errors.push({ code: "PARTY_LINE_MISSING", expectedSide: partySide });
    }
    const selling = type === "sales" || type === "creditNote";
    const hasTradingLine = lines.some((line) => {
      const groupId = books.ledgers.get(line.ledgerId)?.groupId;
      if (groupId === undefined || line.side !== oppositeSide(partySide)) return false;
      return selling
        ? isUnder(books.tree, groupId, "salesAccounts", "directIncomes", "indirectIncomes")
        : isUnder(
            books.tree,
            groupId,
            "purchaseAccounts",
            "directExpenses",
            "indirectExpenses",
            "fixedAssets",
          );
    });
    if (!hasTradingLine) {
      errors.push({ code: selling ? "SALES_LINE_MISSING" : "PURCHASE_LINE_MISSING" });
    }
  }
  return errors;
}

/**
 * Checks a voucher against the books: debits equal credits (R2), known ledgers, dates, bill
 * allocations and the rules of its type. Returns every problem, not just the first.
 */
export function validateVoucher(
  content: VoucherContent,
  books: BooksContext,
): Result<VoucherContent, readonly VoucherError[]> {
  const errors: VoucherError[] = [];
  const balanced = checkBalanced(content.lines);
  if (!balanced.ok) errors.push(...balanced.error);
  if (content.date < books.company.booksBeginOn) {
    errors.push({ code: "BEFORE_BOOKS_BEGIN", booksBeginOn: books.company.booksBeginOn });
  }
  content.lines.forEach((line, lineIndex) => {
    const ledger = books.ledgers.get(line.ledgerId);
    if (!ledger) {
      errors.push({ code: "LEDGER_NOT_FOUND", lineIndex, ledgerId: line.ledgerId });
    } else {
      errors.push(
        ...checkBillAllocations(
          line,
          lineIndex,
          books.company.features.billWise && ledger.billWise,
        ),
      );
    }
  });
  errors.push(...checkTypeRules(content, books));
  return errors.length > 0 ? err(errors) : ok(content);
}
