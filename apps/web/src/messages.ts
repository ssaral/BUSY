/** Every refusal in plain English. A code without a message is shown as it is, never hidden. */
import { ApiFailure } from "@distro/api";
import { type DateOnly, formatDate, formatRupees, type Paise } from "@distro/core";

const MESSAGES: Readonly<Record<string, string>> = {
  NO_CONNECTION: "Cannot reach the server. Check the network and try again.",
  NOT_SIGNED_IN: "Your session has ended. Sign in again.",
  WRONG_EMAIL_OR_PASSWORD:
    "The email or password is wrong. After five wrong tries, wait 15 minutes.",
  TOO_MANY_REQUESTS: "Too many tries. Wait a minute.",
  EMAIL_IN_USE: "This email already has an account. Sign in instead.",
  NOT_ALLOWED: "Your role does not allow this.",
  NOT_FOUND: "This was not found.",
  CHANGED_BY_SOMEONE_ELSE:
    "Someone else changed this while you had it open. Open it again to see their change.",
  SERVER_ERROR: "Something went wrong on the server. Nothing was saved.",
  REQUEST_NOT_VALID: "Some of what you entered is not valid.",
  BEFORE_BOOKS_BEGIN: "This is before the books begin.",
  PERIOD_INVALID: "The period ends before it starts.",

  NAME_REQUIRED: "Enter a name.",
  NAME_IN_USE: "This name is already used.",
  GROUP_NOT_FOUND: "Choose a group.",
  PARENT_NOT_FOUND: "Choose what this belongs under.",
  GROUP_CYCLE: "A group cannot be under itself.",
  PARENT_CYCLE: "This cannot be under itself.",
  NATURE_DIFFERS_FROM_PARENT: "The nature must match the parent group.",
  PREDEFINED_GROUP_CHANGED: "This built-in group cannot be moved.",
  GSTIN_FORMAT: "The GSTIN is not in the right form (15 characters).",
  GSTIN_STATE: "The GSTIN starts with an unknown state code.",
  GSTIN_CHECKSUM: "The GSTIN has a typing mistake: its last character does not match.",
  GSTIN_REQUIRED: "A registered party needs a GSTIN.",
  GSTIN_NOT_ALLOWED: "An unregistered party cannot have a GSTIN.",
  GSTIN_STATE_MISMATCH: "The GSTIN belongs to a different state.",
  PAN_FORMAT: "The PAN is not in the right form.",
  PAN_MISMATCH: "The PAN does not match the GSTIN.",
  UNKNOWN_STATE: "Choose a state.",
  BILL_WISE_NEEDS_PARTY_GROUP: "Only customers and suppliers can be tracked bill by bill.",
  TAX_LEDGER_GROUP: "A tax ledger must be under Duties & Taxes.",
  LOGO_INVALID: "The logo must be a PNG or JPEG picture under 150 KB.",
  UNKNOWN_UQC: "Choose a GST unit code from the list.",
  DECIMALS_OUT_OF_RANGE: "A unit can have 0 to 3 decimals.",
  UNIT_NOT_FOUND: "Choose a unit.",
  CONVERSION_INVALID: "The conversion must be more than zero.",
  ALTERNATE_UNIT_INVALID: "The second unit needs a conversion and must differ from the main unit.",
  HSN_FORMAT: "The HSN must be 4, 6 or 8 digits.",
  TAX_RATE_REQUIRED: "Enter a GST rate.",
  TAX_RATE_INVALID: "The GST rate is not valid.",
  TAX_RATE_DATE_REPEATED: "Two GST rates start on the same date.",
  EXPIRY_NEEDS_BATCHES: "Expiry dates need batches turned on.",
  OPENING_BATCH_REQUIRED: "The opening stock needs a batch.",
  NEGATIVE_VALUE: "A figure cannot be negative.",
  DEFAULT_REQUIRED: "One godown must be the main one.",
  DEFAULT_IS_THIRD_PARTY: "The main godown must hold our own stock.",
  BATCH_NUMBER_REQUIRED: "Enter the batch number.",
  BATCH_NUMBER_IN_USE: "This item already has a batch with this number.",
  ITEM_HAS_NO_BATCHES: "This item does not use batches.",
  EXPIRY_REQUIRED: "Enter the expiry date.",
  EXPIRY_BEFORE_MANUFACTURE: "The expiry date is before the manufacturing date.",
  PRICE_REPEATED: "There is already a price for this item, date and quantity.",
  FIELD_CANNOT_CHANGE: "Something here cannot change any more.",

  NON_POSITIVE_AMOUNT: "Enter an amount more than zero.",
  UNBALANCED: "Debits and credits are not equal.",
  TOO_FEW_LINES: "Enter at least two lines.",
  LEDGER_NOT_FOUND: "Choose a ledger.",
  PARTY_REQUIRED: "Choose the party.",
  PARTY_NOT_FOUND: "Choose the party.",
  PARTY_LINE_MISSING: "The party has no line on the right side.",
  CASH_OR_BANK_REQUIRED: "A cash or bank ledger is needed.",
  CASH_OR_BANK_NOT_ALLOWED:
    "Cash and bank do not go in this voucher. Use Receipt, Payment or Contra.",
  ONLY_CASH_OR_BANK_ALLOWED: "Only cash and bank ledgers go in this voucher.",
  SALES_LINE_MISSING: "A sales ledger is needed.",
  PURCHASE_LINE_MISSING: "A purchase ledger is needed.",
  BILLS_DO_NOT_ADD_UP: "The bills do not add up to the amount.",
  BILLS_REQUIRED: "Say which bills this settles.",
  BILL_REF_REQUIRED: "Enter the bill's name.",
  BILL_AMOUNT_INVALID: "A bill amount must be more than zero.",
  INVOICE_EMPTY: "Enter at least one item.",
  ORDER_EMPTY: "Enter at least one item.",
  STOCK_VOUCHER_EMPTY: "Enter at least one line.",
  ITEM_NOT_FOUND: "Choose an item.",
  GODOWN_NOT_FOUND: "Choose a godown.",
  UNIT_NOT_ALLOWED: "This item is not sold in that unit.",
  QUANTITY_INVALID: "Enter a quantity that fits the unit.",
  DISCOUNT_INVALID: "The discount must be from 0 to 100%.",
  BATCH_REQUIRED: "Choose a batch.",
  BATCH_NOT_ALLOWED: "This item does not use batches.",
  BATCH_NOT_FOUND: "Choose a batch of this item.",
  BATCH_EXPIRED: "This batch has expired.",
  NO_TAX_RATE: "This item has no GST rate for that date.",
  CHARGE_INVALID: "A charge needs a ledger and an amount.",
  POSTING_LEDGER_MISSING: "A tax or round-off ledger is missing from the ledgers.",
  BILL_TOTAL_TOO_FAR: "The total is too far from the supplier's bill to be rounding.",
  SAME_GODOWN: "The two godowns must differ.",
  TRANSFER_CHANGES_OWNER: "Stock held for others cannot be moved into or out of our own stock.",
  PLACE_COUNTED_TWICE: "This place is counted twice.",
  DUE_BEFORE_ORDER: "The due date is before the order date.",
  SOURCE_EXCEEDED: "This is more than the note has left to bill.",
  SOURCE_NOT_FOUND: "The order or note this came from is no longer there.",
  SOURCE_LINE_NOT_FOUND: "The order or note this came from no longer has this item.",
  NOTE_PLACE_DIFFERS: "The godown and batch must be the ones on the note.",
  NEEDS_JOURNAL_RIGHT:
    "Your role can put only cash or bank on this side. Ask an accountant to enter this one.",
  USED_BY_OTHER_DOCUMENTS: "Other documents were made from this one. Change or cancel those first.",
  WRONG_STATUS: "This is already cancelled.",
  FINANCIAL_YEAR_CANNOT_CHANGE:
    "The date must stay in the same financial year, because the number belongs to it.",
  NUMBER_TOO_LARGE: "A figure is too large.",
  XML_INVALID: "This is not a readable XML file.",
  XML_DOCTYPE_NOT_ALLOWED: "This file contains instructions that are not safe to read.",
};

interface Reason {
  readonly code?: string;
  readonly message?: string;
  readonly path?: string;
  readonly [detail: string]: unknown;
}

/** One reason in words, naming the line it is about. */
export function explainReason(reason: Reason): string {
  const text =
    (reason.code && MESSAGES[reason.code]) ?? reason.message ?? reason.code ?? "Unknown problem";
  const index = reason.itemIndex ?? reason.lineIndex ?? reason.chargeIndex;
  const line = typeof index === "number" ? `Line ${index + 1}: ` : "";
  const details = [
    typeof reason.name === "string" ? ` (${reason.name})` : "",
    typeof reason.booksBeginOn === "string"
      ? ` Books begin on ${formatDate(reason.booksBeginOn as DateOnly)}.`
      : "",
    typeof reason.computed === "number"
      ? ` It comes to ${formatRupees(reason.computed as Paise)}.`
      : "",
    reason.code === undefined && reason.path ? ` (${reason.path})` : "",
  ];
  return `${line}${text}${details.join("")}`;
}

/** Everything wrong, for showing in a list. */
export function explain(error: unknown): string[] {
  if (!(error instanceof ApiFailure))
    return ["Something went wrong in this window. Reload the page and try again."];
  const { code, details } = error;
  if (Array.isArray(details) && details.length > 0)
    return [...new Set((details as Reason[]).map(explainReason))];
  return [explainReason({ ...(typeof details === "object" ? details : {}), code })];
}
