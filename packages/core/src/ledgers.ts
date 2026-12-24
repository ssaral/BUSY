/** Ledgers: every account in the books, including parties and tax accounts. */

import type { DateOnly } from "./dates.ts";
import { type GroupTree, isUnder } from "./groups.ts";
import { gstState } from "./gst-states.ts";
import { type GstinError, isPan, panFromGstin, validateGstin } from "./gstin.ts";
import type { Paise } from "./money.ts";
import { checkName, type NameError } from "./names.ts";
import { err, ok, type Result } from "./result.ts";
import type { Side } from "./voucher-balance.ts";

/** How a party is registered under GST. */
export type RegistrationType = "regular" | "composition" | "unregistered" | "consumer" | "sez";

export interface PartyDetails {
  readonly registrationType: RegistrationType;
  /** Two-digit GST state code. */
  readonly stateCode: string;
  readonly gstin?: string;
  readonly pan?: string;
  readonly address?: string;
  readonly pincode?: string;
  readonly phone?: string;
  readonly email?: string;
}

export type TaxComponent = "CGST" | "SGST" | "IGST" | "CESS";

/** What a tax or round-off ledger is for. "SGST" also covers UTGST. */
export type LedgerPurpose =
  | {
      readonly kind: "tax";
      readonly component: TaxComponent;
      readonly direction: "input" | "output";
    }
  | { readonly kind: "round-off" };

export interface OpeningBalance {
  readonly side: Side;
  readonly amount: Paise;
}

/** An unpaid bill carried in from earlier books. */
export interface OpeningBill {
  readonly ref: string;
  readonly date: DateOnly;
  readonly dueDate?: DateOnly;
  readonly side: Side;
  readonly amount: Paise;
}

export interface Ledger {
  readonly id: string;
  readonly name: string;
  readonly alias?: string;
  readonly groupId: string;
  /** As of the company's books-beginning date. Left out when zero. */
  readonly opening?: OpeningBalance;
  /** Bills that make up the opening balance. Any remainder counts as on account. */
  readonly openingBills?: readonly OpeningBill[];
  /** Track each invoice of this party separately. */
  readonly billWise: boolean;
  readonly creditDays?: number;
  readonly creditLimit?: Paise;
  readonly party?: PartyDetails;
  readonly purpose?: LedgerPurpose;
  /** Default price level for a customer (Stage 2). */
  readonly priceLevelId?: string;
}

export type PartyError =
  | GstinError
  | { readonly code: "UNKNOWN_STATE"; readonly stateCode: string }
  | { readonly code: "GSTIN_REQUIRED"; readonly registrationType: RegistrationType }
  | { readonly code: "GSTIN_NOT_ALLOWED"; readonly registrationType: RegistrationType }
  | { readonly code: "GSTIN_STATE_MISMATCH"; readonly gstinState: string }
  | { readonly code: "PAN_FORMAT"; readonly input: string }
  | { readonly code: "PAN_MISMATCH"; readonly gstinPan: string };

export type LedgerError =
  | NameError
  | PartyError
  | { readonly code: "GROUP_NOT_FOUND"; readonly groupId: string }
  | { readonly code: "NEGATIVE_VALUE"; readonly field: "opening" | "creditDays" | "creditLimit" }
  | { readonly code: "BILL_WISE_NEEDS_PARTY_GROUP" }
  | { readonly code: "TAX_LEDGER_GROUP" };

export function isRegistered(type: RegistrationType): boolean {
  return type === "regular" || type === "composition" || type === "sez";
}

/** Checks a party's GST details. Every problem is reported. */
export function validateParty(party: PartyDetails): PartyError[] {
  const errors: PartyError[] = [];
  if (!gstState(party.stateCode)) {
    errors.push({ code: "UNKNOWN_STATE", stateCode: party.stateCode });
  }
  if (party.pan !== undefined && !isPan(party.pan)) {
    errors.push({ code: "PAN_FORMAT", input: party.pan });
  }
  const { registrationType, gstin } = party;
  if (gstin === undefined) {
    if (isRegistered(registrationType)) errors.push({ code: "GSTIN_REQUIRED", registrationType });
    return errors;
  }
  if (!isRegistered(registrationType)) {
    errors.push({ code: "GSTIN_NOT_ALLOWED", registrationType });
  }
  const checked = validateGstin(gstin);
  if (!checked.ok) return [...errors, checked.error];
  const gstinState = checked.value.slice(0, 2);
  if (gstinState !== party.stateCode) errors.push({ code: "GSTIN_STATE_MISMATCH", gstinState });
  const gstinPan = panFromGstin(checked.value);
  if (party.pan !== undefined && party.pan !== gstinPan) {
    errors.push({ code: "PAN_MISMATCH", gstinPan });
  }
  return errors;
}

export function isParty(ledger: Ledger, tree: GroupTree): boolean {
  return isUnder(tree, ledger.groupId, "sundryDebtors", "sundryCreditors");
}

export function isCashOrBank(ledger: Ledger, tree: GroupTree): boolean {
  return isUnder(tree, ledger.groupId, "cashInHand", "bankAccounts", "bankOd");
}

/** Validates a new or altered ledger against the company's groups and other ledgers. */
export function validateLedger(
  ledger: Ledger,
  tree: GroupTree,
  existing: Iterable<Ledger>,
): Result<Ledger, readonly LedgerError[]> {
  const errors: LedgerError[] = checkName(ledger, existing);
  if (!tree.byId.has(ledger.groupId)) {
    errors.push({ code: "GROUP_NOT_FOUND", groupId: ledger.groupId });
  }
  for (const field of ["creditDays", "creditLimit"] as const) {
    if ((ledger[field] ?? 0) < 0) errors.push({ code: "NEGATIVE_VALUE", field });
  }
  if (ledger.opening && ledger.opening.amount <= 0) {
    errors.push({ code: "NEGATIVE_VALUE", field: "opening" });
  }
  if (ledger.billWise && !isParty(ledger, tree)) {
    errors.push({ code: "BILL_WISE_NEEDS_PARTY_GROUP" });
  }
  if (ledger.purpose?.kind === "tax" && !isUnder(tree, ledger.groupId, "dutiesTaxes")) {
    errors.push({ code: "TAX_LEDGER_GROUP" });
  }
  if (ledger.party) errors.push(...validateParty(ledger.party));
  return errors.length > 0 ? err(errors) : ok(ledger);
}
