/**
 * Quantities and rates as fixed-scale integers, and the one place where they become money.
 * See docs/ENGINE.md ("Values") and docs/RULES.md (R1).
 */
import { type DecimalParseError, formatFixed, parseFixed } from "./fixed-decimal.ts";
import {
  applyBasisPoints,
  divideRoundHalfAwayFromZero,
  type Paise,
  paise,
  subtract,
} from "./money.ts";
import type { Result } from "./result.ts";

declare const quantityBrand: unique symbol;
declare const rateBrand: unique symbol;

/** An integer number of thousandths of a unit. Create with `quantity()` or `parseQuantity()`. */
export type Quantity = number & { readonly [quantityBrand]: true };

/** A price per unit in ten-thousandths of a rupee. Create with `rate()` or `parseRate()`. */
export type Rate = number & { readonly [rateBrand]: true };

export const QUANTITY_DECIMALS = 3;
export const RATE_DECIMALS = 4;
export const ZERO_QUANTITY: Quantity = 0 as Quantity;

const QUANTITY_SCALE = 1000n;
/** One paisa is 100 ten-thousandths of a rupee. */
const RATE_UNITS_PER_PAISA = 100n;
const FULL_BASIS_POINTS = 10_000;

function assertSafe(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer, got ${value}`);
  }
  return value === 0 ? 0 : value;
}

function safeNumber(value: bigint, name: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`${name} out of safe range: ${value}`);
  }
  return Number(value);
}

/** Wraps an integer number of thousandths as a Quantity. Throws on non-integers. */
export function quantity(thousandths: number): Quantity {
  return assertSafe(thousandths, "Quantity") as Quantity;
}

/** A whole number of units: `wholeUnits(12)` is 12.000. */
export function wholeUnits(units: number): Quantity {
  assertSafe(units, "Units");
  return quantity(units * Number(QUANTITY_SCALE));
}

/** Wraps an integer number of ten-thousandths of a rupee as a Rate. Rates are never negative. */
export function rate(tenThousandths: number): Rate {
  if (tenThousandths < 0) throw new RangeError("Rate must not be negative");
  return assertSafe(tenThousandths, "Rate") as Rate;
}

/** The rate for a whole-paisa price per unit: Rs 118.50 is `rateFromPaise(paise(11850))`. */
export function rateFromPaise(pricePerUnit: Paise): Rate {
  return rate(pricePerUnit * Number(RATE_UNITS_PER_PAISA));
}

export function addQuantity(a: Quantity, b: Quantity): Quantity {
  return quantity(a + b);
}

export function subtractQuantity(a: Quantity, b: Quantity): Quantity {
  return quantity(a - b);
}

export function negateQuantity(a: Quantity): Quantity {
  return quantity(-a);
}

export function sumQuantity(values: Iterable<Quantity>): Quantity {
  let total = ZERO_QUANTITY;
  for (const v of values) total = addQuantity(total, v);
  return total;
}

/** Quantity x rate, computed exactly and rounded once to the paisa, half away from zero. */
export function lineAmount(qty: Quantity, unitRate: Rate): Paise {
  const exact = BigInt(qty) * BigInt(unitRate);
  return paise(
    safeNumber(divideRoundHalfAwayFromZero(exact, QUANTITY_SCALE * RATE_UNITS_PER_PAISA), "Amount"),
  );
}

/** The rate that gives `amount` for `qty`, rounded to 4 decimals. Throws when `qty` is zero. */
export function rateFromAmount(amount: Paise, qty: Quantity): Rate {
  return rate(
    safeNumber(
      divideRoundHalfAwayFromZero(
        BigInt(amount) * QUANTITY_SCALE * RATE_UNITS_PER_PAISA,
        BigInt(qty),
      ),
      "Rate",
    ),
  );
}

/** Scales a quantity by a ratio (used for unit conversion), rounding to the third decimal. */
export function scaleQuantity(qty: Quantity, numerator: number, denominator: number): Quantity {
  assertSafe(numerator, "Numerator");
  assertSafe(denominator, "Denominator");
  return quantity(
    safeNumber(
      divideRoundHalfAwayFromZero(BigInt(qty) * BigInt(numerator), BigInt(denominator)),
      "Quantity",
    ),
  );
}

/** The discount on `amount` for a percentage in basis points (0 to 100%). */
export function discountAmount(amount: Paise, discountBp: number): Paise {
  if (!Number.isSafeInteger(discountBp) || discountBp < 0 || discountBp > FULL_BASIS_POINTS) {
    throw new RangeError("Discount must be between 0 and 10000 basis points");
  }
  return applyBasisPoints(amount, discountBp);
}

/** The amount left after a percentage discount. Discount and net always add up to `amount`. */
export function afterDiscount(amount: Paise, discountBp: number): Paise {
  return subtract(amount, discountAmount(amount, discountBp));
}

/** Parses a typed quantity such as "2.5" or "1,200". At most 3 decimals. */
export function parseQuantity(input: string): Result<Quantity, DecimalParseError> {
  return parseFixed(input, QUANTITY_DECIMALS) as Result<Quantity, DecimalParseError>;
}

/** Parses a typed rate such as "118.50". At most 4 decimals; negative rates are invalid. */
export function parseRate(input: string): Result<Rate, DecimalParseError> {
  const parsed = parseFixed(input, RATE_DECIMALS);
  if (parsed.ok && parsed.value < 0) {
    return { ok: false, error: { code: "INVALID_FORMAT", input } };
  }
  return parsed as Result<Rate, DecimalParseError>;
}

/** Formats a quantity without needless zeros: 2500 -> "2.5". */
export function formatQuantity(qty: Quantity, minDecimals = 0): string {
  return formatFixed(qty, QUANTITY_DECIMALS, minDecimals);
}

/** Formats a rate with at least two decimals: 1185000 -> "118.50". */
export function formatRate(value: Rate): string {
  return formatFixed(value, RATE_DECIMALS, 2);
}
