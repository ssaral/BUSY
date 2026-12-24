/** Company settings: who keeps these books, from when, and which features are on. */
import { type DateOnly, financialYearStart } from "./dates.ts";
import type { GstinError } from "./gstin.ts";
import { type PartyError, type RegistrationType, validateParty } from "./ledgers.ts";
import { nameKey } from "./names.ts";
import { err, ok, type Result } from "./result.ts";

export interface CompanyFeatures {
  readonly billWise: boolean;
  readonly multipleGodowns: boolean;
  readonly batches: boolean;
}

export interface Company {
  readonly id: string;
  readonly legalName: string;
  readonly tradeName?: string;
  readonly address?: string;
  readonly phone?: string;
  readonly email?: string;
  readonly registrationType: Extract<RegistrationType, "regular" | "composition" | "unregistered">;
  readonly gstin?: string;
  /** Two-digit GST state code of the place of business. */
  readonly stateCode: string;
  /** Opening balances are as of this date, and no voucher may be dated before it. */
  readonly booksBeginOn: DateOnly;
  /** Only INR for now; other currencies are out of scope (docs/VISION.md). */
  readonly baseCurrency: "INR";
  readonly features: CompanyFeatures;
  /** Round invoice totals to the nearest rupee, posting the difference to a round-off ledger. */
  readonly roundInvoiceTotals: boolean;
  /** Printed at the foot of invoices, such as bank details and terms. */
  readonly invoiceTerms?: string;
  /** Printed on invoices: a small PNG or JPEG picture as a data URL. */
  readonly logo?: string;
}

/** About 150 KB of picture. */
export const MAX_LOGO_LENGTH = 200_000;
const LOGO = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export const DEFAULT_FEATURES: CompanyFeatures = {
  billWise: true,
  multipleGodowns: true,
  batches: true,
};

export type CompanyError =
  | GstinError
  | PartyError
  | { readonly code: "NAME_REQUIRED" }
  | { readonly code: "LOGO_INVALID" };

/** Validates company settings, reporting every problem. */
export function validateCompany(company: Company): Result<Company, readonly CompanyError[]> {
  const errors: CompanyError[] = validateParty({
    registrationType: company.registrationType,
    stateCode: company.stateCode,
    ...(company.gstin === undefined ? {} : { gstin: company.gstin }),
  });
  if (nameKey(company.legalName) === "") errors.push({ code: "NAME_REQUIRED" });
  const { logo } = company;
  if (logo !== undefined && (logo.length > MAX_LOGO_LENGTH || !LOGO.test(logo)))
    errors.push({ code: "LOGO_INVALID" });
  return errors.length > 0 ? err(errors) : ok(company);
}

/** Start years of the company's financial years, from the first one to the one holding `today`. */
export function financialYearsOf(company: Company, today: DateOnly): number[] {
  const first = financialYearStart(company.booksBeginOn);
  const last = Math.max(first, financialYearStart(today));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
