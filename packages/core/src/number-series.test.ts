import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nextVoucherNumber } from "./number-series.ts";

describe("nextVoucherNumber (GST-INV-01)", () => {
  const series = { prefix: "D1", financialYear: 2026, lastUsed: 0 };

  it("starts at one and counts up", () => {
    expect(nextVoucherNumber(series)).toEqual({
      ok: true,
      value: { number: "D1/26-27/0001", counter: 1 },
    });
    expect(nextVoucherNumber({ ...series, lastUsed: 9999 })).toMatchObject({
      value: { number: "D1/26-27/10000" },
    });
  });

  it("refuses characters GST does not allow", () => {
    expect(nextVoucherNumber({ ...series, prefix: "D 1" })).toMatchObject({
      error: { code: "PREFIX_INVALID" },
    });
    expect(nextVoucherNumber({ ...series, prefix: "" }).ok).toBe(false);
  });

  it("refuses a seventeenth character instead of cutting the number short", () => {
    expect(nextVoucherNumber({ ...series, prefix: "ABCDE" }).ok).toBe(true);
    expect(nextVoucherNumber({ ...series, prefix: "ABCDEF" })).toMatchObject({
      error: { code: "NUMBER_TOO_LONG" },
    });
  });

  it("never repeats a number across devices, years or counters", () => {
    const one = fc.record({
      prefix: fc.constantFrom("D1", "D2", "D1CN"),
      financialYear: fc.integer({ min: 2020, max: 2060 }),
      lastUsed: fc.nat(9998),
    });
    fc.assert(
      fc.property(one, one, (a, b) => {
        const first = nextVoucherNumber(a);
        const second = nextVoucherNumber(b);
        const same = JSON.stringify(a) === JSON.stringify(b);
        expect(first.ok && second.ok && first.value.number === second.value.number).toBe(same);
      }),
      { numRuns: 1000 },
    );
  });
});
