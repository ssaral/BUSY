import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  allocate,
  applyBasisPoints,
  divideRoundHalfAwayFromZero,
  formatRupees,
  multiplyRatio,
  type Paise,
  paise,
  parseRupees,
  sum,
} from "./money.ts";

const LIMIT = 10_000_000_000_000; // 1 lakh crore rupees in paise, well inside the safe range
const anyPaise = fc.integer({ min: -LIMIT, max: LIMIT }).map(paise);

describe("paise", () => {
  it("rejects fractional values", () => {
    expect(() => paise(10.5)).toThrow(RangeError);
  });

  it("normalises negative zero", () => {
    expect(Object.is(paise(-0), 0)).toBe(true);
  });
});

describe("parseRupees", () => {
  it.each([
    ["0", 0],
    ["1", 100],
    ["1.5", 150],
    ["1.05", 105],
    ["-12.34", -1234],
    ["1,23,456.78", 12345678],
    ["123,456.78", 12345678],
    ["₹ 2,500", 250000],
    ["Rs. 99.99", 9999],
    ["  42  ", 4200],
    ["-₹1.50", -150],
    ["₹-1.50", -150],
  ])("parses %s", (input, expected) => {
    expect(parseRupees(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ["", "EMPTY"],
    ["abc", "INVALID_FORMAT"],
    ["1.2.3", "INVALID_FORMAT"],
    ["-₹-5", "INVALID_FORMAT"],
    ["-", "INVALID_FORMAT"],
    ["1.234", "TOO_MANY_DECIMALS"],
    ["999999999999999999", "OUT_OF_RANGE"],
  ])("rejects %s", (input, code) => {
    const result = parseRupees(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
  });
});

describe("formatRupees", () => {
  it.each([
    [0, "₹0.00"],
    [5, "₹0.05"],
    [100000, "₹1,000.00"],
    [12345678, "₹1,23,456.78"],
    [1000000000, "₹1,00,00,000.00"],
    [-150, "-₹1.50"],
  ])("formats %d paise as %s", (value, expected) => {
    expect(formatRupees(paise(value))).toBe(expected);
  });

  it("can omit the symbol", () => {
    expect(formatRupees(paise(12345678), { symbol: false })).toBe("1,23,456.78");
  });

  it("round-trips through parseRupees", () => {
    fc.assert(
      fc.property(anyPaise, (amount) => {
        expect(parseRupees(formatRupees(amount))).toEqual({ ok: true, value: amount });
      }),
    );
  });
});

describe("rounding", () => {
  it.each([
    [5n, 2n, 3n],
    [-5n, 2n, -3n],
    [4n, 3n, 1n],
    [5n, 3n, 2n],
    [-5n, 3n, -2n],
    [7n, -2n, -4n],
  ])("divides %d / %d half away from zero to %d", (n, d, expected) => {
    expect(divideRoundHalfAwayFromZero(n, d)).toBe(expected);
  });

  it("applies GST-style basis points", () => {
    expect(applyBasisPoints(paise(10000), 1800)).toBe(1800); // 18% of Rs 100
    expect(applyBasisPoints(paise(333), 1800)).toBe(60); // 59.94 -> 60
    expect(applyBasisPoints(paise(25), 1800)).toBe(5); // 4.5 -> 5
  });

  it("multiplies without floating point drift", () => {
    expect(multiplyRatio(paise(LIMIT), 3, 7)).toBe(4285714285714);
  });
});

describe("allocate", () => {
  it("splits evenly with remainder going to the earliest parts", () => {
    expect(allocate(paise(100), [1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("handles negative totals", () => {
    expect(allocate(paise(-100), [1, 1, 1])).toEqual([-34, -33, -33]);
  });

  it("always sums back to the total", () => {
    fc.assert(
      fc.property(
        anyPaise,
        fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 20 }),
        (total, weights) => {
          fc.pre(weights.some((w) => w > 0));
          const parts: Paise[] = allocate(total, weights);
          expect(sum(parts)).toBe(total);
          expect(parts).toHaveLength(weights.length);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
