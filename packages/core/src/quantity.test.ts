import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { add, paise } from "./money.ts";
import {
  afterDiscount,
  discountAmount,
  formatQuantity,
  formatRate,
  lineAmount,
  parseQuantity,
  parseRate,
  quantity,
  rate,
  rateFromAmount,
  rateFromPaise,
  scaleQuantity,
  wholeUnits,
} from "./quantity.ts";

describe("lineAmount", () => {
  it("multiplies a fractional quantity by a rate", () => {
    // 2.5 Kg at Rs 118.50 = Rs 296.25
    expect(lineAmount(quantity(2500), rateFromPaise(paise(11850)))).toBe(29625);
  });

  it("handles rates below one paisa", () => {
    // 10,000 screws at Rs 0.0125 = Rs 125.00
    expect(lineAmount(wholeUnits(10_000), rate(125))).toBe(12500);
  });

  it("rounds half a paisa away from zero, for returns as well as sales", () => {
    expect(lineAmount(quantity(500), rateFromPaise(paise(1)))).toBe(1);
    expect(lineAmount(quantity(-500), rateFromPaise(paise(1)))).toBe(-1);
    expect(lineAmount(quantity(499), rateFromPaise(paise(1)))).toBe(0);
  });

  it("stays exact when the intermediate product exceeds the safe integer range", () => {
    // 90,00,000 units at Rs 9,999.9999 = Rs 8,999,99,99,100
    expect(lineAmount(wholeUnits(9_000_000), rate(99_999_999))).toBe(8_999_999_910_000);
  });

  it("is exact for whole units and whole-paisa prices", () => {
    fc.assert(
      fc.property(fc.nat(100_000), fc.nat(10_000_000), (units, price) => {
        expect(lineAmount(wholeUnits(units), rateFromPaise(paise(price)))).toBe(units * price);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("rateFromAmount", () => {
  it("finds the rate behind an amount", () => {
    expect(rateFromAmount(paise(29625), quantity(2500))).toBe(1_185_000);
  });

  it("reproduces the amount for everyday quantities", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5000 }), fc.nat(100_000_000), (units, amount) => {
        const qty = wholeUnits(units);
        const again = lineAmount(qty, rateFromAmount(paise(amount), qty));
        // A 4-decimal rate is off by at most 0.005 paise per unit.
        expect(Math.abs(again - amount)).toBeLessThanOrEqual(Math.ceil(units / 200));
      }),
    );
  });
});

describe("discounts", () => {
  it("takes a percentage off", () => {
    expect(discountAmount(paise(10000), 750)).toBe(750);
    expect(afterDiscount(paise(10000), 750)).toBe(9250);
  });

  it("rejects discounts outside 0 to 100%", () => {
    expect(() => discountAmount(paise(100), 10_001)).toThrow(RangeError);
    expect(() => discountAmount(paise(100), -1)).toThrow(RangeError);
  });

  it("splits every amount into discount and net without losing a paisa", () => {
    fc.assert(
      fc.property(fc.nat(1_000_000_000), fc.integer({ min: 0, max: 10_000 }), (amount, bp) => {
        const a = paise(amount);
        expect(add(discountAmount(a, bp), afterDiscount(a, bp))).toBe(a);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("scaleQuantity", () => {
  it("converts boxes to pieces and back", () => {
    expect(scaleQuantity(quantity(2500), 12, 1)).toBe(30_000);
    expect(scaleQuantity(wholeUnits(30), 1, 12)).toBe(2500);
  });
});

describe("parsing and formatting", () => {
  it("reads typed quantities and rates", () => {
    expect(parseQuantity(" 1,200.5 ")).toEqual({ ok: true, value: 1_200_500 });
    expect(parseQuantity("-3")).toEqual({ ok: true, value: -3000 });
    expect(parseRate("118.50")).toEqual({ ok: true, value: 1_185_000 });
    expect(parseQuantity("2.5000")).toEqual({ ok: true, value: 2500 });
  });

  it("refuses rather than rounds", () => {
    expect(parseQuantity("1.2345")).toMatchObject({ error: { code: "TOO_MANY_DECIMALS" } });
    expect(parseRate("0.12345")).toMatchObject({ error: { code: "TOO_MANY_DECIMALS" } });
    expect(parseRate("-1")).toMatchObject({ error: { code: "INVALID_FORMAT" } });
    expect(parseQuantity("")).toMatchObject({ error: { code: "EMPTY" } });
    expect(parseQuantity("1e3")).toMatchObject({ error: { code: "INVALID_FORMAT" } });
    expect(parseQuantity("99999999999999999")).toMatchObject({ error: { code: "OUT_OF_RANGE" } });
  });

  it("drops needless zeros but keeps two decimals on rates", () => {
    expect(formatQuantity(quantity(2500))).toBe("2.5");
    expect(formatQuantity(quantity(-50))).toBe("-0.05");
    expect(formatQuantity(wholeUnits(12), 2)).toBe("12.00");
    expect(formatRate(rate(1_185_000))).toBe("118.50");
    expect(formatRate(rate(125))).toBe("0.0125");
  });

  it("round-trips every quantity and rate", () => {
    fc.assert(
      fc.property(fc.maxSafeInteger(), (n) => {
        expect(parseQuantity(formatQuantity(quantity(n)))).toEqual({ ok: true, value: n });
        const r = Math.abs(n);
        expect(parseRate(formatRate(rate(r)))).toEqual({ ok: true, value: r });
      }),
      { numRuns: 1000 },
    );
  });
});

describe("constructors", () => {
  it("reject fractions and negative rates", () => {
    expect(() => quantity(1.5)).toThrow(RangeError);
    expect(() => rate(-1)).toThrow(RangeError);
  });
});
