import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { amountInWords } from "./amount-in-words.ts";
import { paise } from "./money.ts";

describe("amounts in words", () => {
  it.each([
    [0, "Rupees Zero Only"],
    [5, "Rupees Zero and Five Paise Only"],
    [1_900, "Rupees Nineteen Only"],
    [10_502_050, "Rupees One Lakh Five Thousand Twenty and Fifty Paise Only"],
    [
      99_999_999_99,
      "Rupees Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine and Ninety Nine Paise Only",
    ],
    [
      1_23_45_67_89_000_00,
      "Rupees Twelve Thousand Three Hundred Forty Five Crore Sixty Seven Lakh Eighty Nine Thousand Only",
    ],
    [-100, "Minus Rupees One Only"],
  ])("writes %i paise", (amount, words) => {
    expect(amountInWords(paise(amount))).toBe(words);
  });

  it("gives different amounts different words", () => {
    const amount = fc.integer({ min: 0, max: 1e13 }).map(paise);
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        expect(amountInWords(a) === amountInWords(b)).toBe(a === b);
        expect(amountInWords(a)).not.toMatch(/undefined| {2}/);
      }),
    );
  });
});
