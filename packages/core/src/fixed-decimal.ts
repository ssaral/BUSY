/**
 * Exact text <-> scaled-integer conversion shared by quantities and rates. No floating point is
 * involved at any step (docs/RULES.md R1).
 */
import { err, ok, type Result } from "./result.ts";

export type DecimalParseError =
  | { readonly code: "EMPTY" }
  | { readonly code: "INVALID_FORMAT"; readonly input: string }
  | { readonly code: "TOO_MANY_DECIMALS"; readonly input: string; readonly maxDecimals: number }
  | { readonly code: "OUT_OF_RANGE"; readonly input: string };

const DECIMAL_PATTERN = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Parses decimal text into an integer scaled by 10^decimals ("2.5" at 3 decimals -> 2500).
 * Commas are ignored. Trailing zeros beyond the scale are fine; other extra digits are an error
 * rather than a silent rounding.
 */
export function parseFixed(input: string, decimals: number): Result<number, DecimalParseError> {
  const cleaned = input.trim().replace(/,/g, "");
  if (cleaned === "") return err({ code: "EMPTY" });
  const match = DECIMAL_PATTERN.exec(cleaned);
  if (!match) return err({ code: "INVALID_FORMAT", input });
  const [, sign, whole = "0", rawFraction = ""] = match;
  const fraction = rawFraction.replace(/0+$/, "");
  if (fraction.length > decimals) {
    return err({ code: "TOO_MANY_DECIMALS", input, maxDecimals: decimals });
  }
  const magnitude = BigInt(whole + fraction.padEnd(decimals, "0"));
  if (magnitude > BigInt(Number.MAX_SAFE_INTEGER)) return err({ code: "OUT_OF_RANGE", input });
  const value = Number(magnitude);
  return ok(sign === "-" && value !== 0 ? -value : value);
}

/** Formats a scaled integer, showing at least `minDecimals` and dropping other trailing zeros. */
export function formatFixed(value: number, decimals: number, minDecimals = 0): string {
  const digits = Math.abs(value)
    .toString()
    .padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits
    .slice(digits.length - decimals)
    .replace(/0+$/, "")
    .padEnd(minDecimals, "0");
  return `${value < 0 ? "-" : ""}${whole}${fraction === "" ? "" : `.${fraction}`}`;
}
