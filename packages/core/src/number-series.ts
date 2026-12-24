/** Voucher number series (ADR 0006, R11). Pure: takes the last number used, returns the next. */
import { financialYearShortLabel } from "./dates.ts";
import { err, ok, type Result } from "./result.ts";

/** GST-INV-01: a tax invoice number has at most 16 characters. */
export const MAX_VOUCHER_NUMBER_LENGTH = 16;
const ALLOWED = /^[A-Za-z0-9/-]+$/;

/** One consecutive run of numbers: one device, one voucher type, one financial year. */
export interface NumberSeries {
  /** Unique per device and voucher type, for example `D1` or `D1CN`. */
  readonly prefix: string;
  /** Calendar year in which the financial year starts. */
  readonly financialYear: number;
  /** The last counter used; 0 when the series is new. */
  readonly lastUsed: number;
  /** Minimum digits in the counter. Longer counters simply grow. */
  readonly digits?: number;
}

export type NumberSeriesError =
  | { readonly code: "PREFIX_INVALID"; readonly prefix: string }
  | { readonly code: "NUMBER_TOO_LONG"; readonly number: string; readonly maxLength: number };

export interface IssuedNumber {
  readonly number: string;
  /** Store this as the series' new `lastUsed`. */
  readonly counter: number;
}

/** Writes a number such as `D1/26-27/0001`. */
export function formatVoucherNumber(series: NumberSeries, counter: number): string {
  const digits = counter.toString().padStart(series.digits ?? 4, "0");
  return `${series.prefix}/${financialYearShortLabel(series.financialYear)}/${digits}`;
}

/**
 * The next number in a series. Implements GST-INV-01: letters, digits, hyphen and slash only, and
 * at most 16 characters.
 */
export function nextVoucherNumber(series: NumberSeries): Result<IssuedNumber, NumberSeriesError> {
  if (!Number.isSafeInteger(series.lastUsed) || series.lastUsed < 0) {
    throw new RangeError(`lastUsed must be a non-negative integer, got ${series.lastUsed}`);
  }
  if (!ALLOWED.test(series.prefix)) return err({ code: "PREFIX_INVALID", prefix: series.prefix });
  const counter = series.lastUsed + 1;
  const number = formatVoucherNumber(series, counter);
  if (number.length > MAX_VOUCHER_NUMBER_LENGTH) {
    return err({ code: "NUMBER_TOO_LONG", number, maxLength: MAX_VOUCHER_NUMBER_LENGTH });
  }
  return ok({ number, counter });
}
