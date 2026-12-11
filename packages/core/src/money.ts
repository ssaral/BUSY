/**
 * Money is always an integer number of paise (1 rupee = 100 paise). Never use floating point
 * for money. See docs/decisions/0002-money-as-integer-paise.md.
 *
 * Values are stored as JavaScript numbers that must be safe integers (|x| <= 2^53 - 1 paise,
 * roughly 90 lakh crore rupees). Multiplication and division go through BigInt internally so
 * intermediate products cannot lose precision.
 */
import { err, ok, type Result } from "./result.ts";

declare const paiseBrand: unique symbol;

/** An integer amount of paise. Create with `paise()` or `parseRupees()`, never with a cast. */
export type Paise = number & { readonly [paiseBrand]: true };

export const ZERO: Paise = 0 as Paise;

/** Wraps an integer as Paise. Throws on non-integers: passing one is a programmer error. */
export function paise(value: number): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Paise must be a safe integer, got ${value}`);
  }
  // Normalise -0 to 0 so equality checks behave.
  return (value === 0 ? 0 : value) as Paise;
}

export function add(a: Paise, b: Paise): Paise {
  return paise(a + b);
}

export function subtract(a: Paise, b: Paise): Paise {
  return paise(a - b);
}

export function negate(a: Paise): Paise {
  return paise(-a);
}

export function abs(a: Paise): Paise {
  return paise(Math.abs(a));
}

export function sum(values: Iterable<Paise>): Paise {
  let total = ZERO;
  for (const v of values) total = add(total, v);
  return total;
}

export function compare(a: Paise, b: Paise): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Integer division rounding half away from zero (2.5 -> 3, -2.5 -> -3).
 * This is the single rounding rule used for money in packages/core.
 * TODO(S1.10): confirm GST rounding rules with the CA reviewer before relying on this for tax.
 */
export function divideRoundHalfAwayFromZero(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError("Division by zero");
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  let quotient = n / d;
  if ((n % d) * 2n >= d) quotient += 1n;
  return negative ? -quotient : quotient;
}

function fromBigInt(value: bigint): Paise {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`Amount out of safe range: ${value} paise`);
  }
  return paise(Number(value));
}

/** Multiplies an amount by numerator/denominator, rounding half away from zero. */
export function multiplyRatio(amount: Paise, numerator: number, denominator: number): Paise {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) {
    throw new RangeError("Ratio parts must be safe integers");
  }
  return fromBigInt(
    divideRoundHalfAwayFromZero(BigInt(amount) * BigInt(numerator), BigInt(denominator)),
  );
}

/**
 * Applies a percentage expressed in basis points (1% = 100 bp, 18% = 1800 bp, 0.25% = 25 bp).
 * Example: applyBasisPoints(paise(10000), 1800) === 1800 paise (18% of Rs 100 is Rs 18).
 */
export function applyBasisPoints(amount: Paise, basisPoints: number): Paise {
  return multiplyRatio(amount, basisPoints, 10_000);
}

/**
 * Splits `total` across `weights` so the parts always add up to exactly `total`
 * (largest-remainder method; ties go to the earlier index). Use this to spread an invoice-level
 * discount or round-off across lines without losing or creating a paisa.
 */
export function allocate(total: Paise, weights: readonly number[]): Paise[] {
  if (weights.length === 0) throw new RangeError("allocate needs at least one weight");
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new RangeError("Weights must be non-negative safe integers");
    }
  }
  const weightSum = weights.reduce((s, w) => s + BigInt(w), 0n);
  if (weightSum === 0n) throw new RangeError("Weights must not all be zero");

  const sign = total < 0 ? -1n : 1n;
  const magnitude = BigInt(Math.abs(total));
  const floors = weights.map((w) => (magnitude * BigInt(w)) / weightSum);
  const remainders = weights.map((w, i) => ({
    i,
    r: (magnitude * BigInt(w)) % weightSum,
  }));
  let leftover = magnitude - floors.reduce((s, f) => s + f, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (leftover === 0n) break;
    floors[i] = (floors[i] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return floors.map((f) => fromBigInt(f * sign));
}

export type MoneyParseError =
  | { readonly code: "EMPTY" }
  | { readonly code: "INVALID_FORMAT"; readonly input: string }
  | { readonly code: "TOO_MANY_DECIMALS"; readonly input: string }
  | { readonly code: "OUT_OF_RANGE"; readonly input: string };

const AMOUNT_PATTERN = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Parses a rupee amount typed by a user or read from a file, without floating point.
 * Accepts an optional "₹" or "Rs"/"Rs." prefix, commas in any grouping, and up to 2 decimals.
 * More than 2 decimals is an error rather than a silent rounding.
 */
export function parseRupees(input: string): Result<Paise, MoneyParseError> {
  let rest = input.trim();
  if (rest === "") return err({ code: "EMPTY" });

  // A sign may come before the symbol ("-₹1.50", as formatRupees writes it) or after it ("₹-1.50").
  let outerSign: string | undefined;
  if (rest.startsWith("-") || rest.startsWith("+")) {
    outerSign = rest[0];
    rest = rest.slice(1).trimStart();
  }
  const cleaned = rest.replace(/^(₹|rs\.?)\s*/i, "").replace(/,/g, "");

  const match = AMOUNT_PATTERN.exec(cleaned);
  if (!match) return err({ code: "INVALID_FORMAT", input });
  const [, innerSign, rupeePart = "0", decimalPart = ""] = match;
  if (outerSign !== undefined && innerSign !== undefined) {
    return err({ code: "INVALID_FORMAT", input });
  }
  if (decimalPart.length > 2) return err({ code: "TOO_MANY_DECIMALS", input });

  const magnitude = BigInt(rupeePart) * 100n + BigInt(decimalPart.padEnd(2, "0"));
  const value = (outerSign ?? innerSign) === "-" ? -magnitude : magnitude;
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    return err({ code: "OUT_OF_RANGE", input });
  }
  return ok(paise(Number(value)));
}

/** Groups digits the Indian way: 12345678 -> "1,23,45,678". */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${lastThree}`;
}

/** Formats paise as rupees with Indian digit grouping, e.g. 12345678 -> "₹1,23,456.78". */
export function formatRupees(amount: Paise, options: { symbol?: boolean } = {}): string {
  const symbol = options.symbol ?? true;
  const negative = amount < 0;
  const magnitude = Math.abs(amount);
  const rupees = Math.floor(magnitude / 100).toString();
  const decimals = (magnitude % 100).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${symbol ? "₹" : ""}${groupIndian(rupees)}.${decimals}`;
}
