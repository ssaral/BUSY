import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allocate, paise } from "./money.ts";
import { checkBalanced, type LedgerLine } from "./voucher-balance.ts";

const line = (ledgerId: string, side: "Dr" | "Cr", amount: number): LedgerLine => ({
  ledgerId,
  side,
  amount: paise(amount),
});

describe("checkBalanced", () => {
  it("accepts a simple cash sale", () => {
    const result = checkBalanced([line("cash", "Dr", 11800), line("sales", "Cr", 11800)]);
    expect(result).toEqual({ ok: true, value: { debit: 11800, credit: 11800 } });
  });

  it("accepts a GST sale split across several credit lines", () => {
    const result = checkBalanced([
      line("party", "Dr", 11800),
      line("sales", "Cr", 10000),
      line("cgst", "Cr", 900),
      line("sgst", "Cr", 900),
    ]);
    expect(result.ok).toBe(true);
  });

  it("reports the difference when unbalanced", () => {
    const result = checkBalanced([line("party", "Dr", 11800), line("sales", "Cr", 10000)]);
    expect(result).toEqual({
      ok: false,
      error: [{ code: "UNBALANCED", debit: 11800, credit: 10000, difference: 1800 }],
    });
  });

  it("rejects single-line and zero-amount entries", () => {
    const single = checkBalanced([line("cash", "Dr", 100)]);
    expect(single.ok).toBe(false);
    if (!single.ok) expect(single.error.map((e) => e.code)).toContain("TOO_FEW_LINES");

    const zero = checkBalanced([line("cash", "Dr", 0), line("sales", "Cr", 0)]);
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.error.map((e) => e.code)).toContain("NON_POSITIVE_AMOUNT");
  });

  it("accepts any total split into any number of debit and credit lines", () => {
    const weights = fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 10 });
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 1_000_000_000 }),
        weights,
        weights,
        (total, debitWeights, creditWeights) => {
          const debits = allocate(paise(total), debitWeights);
          const credits = allocate(paise(total), creditWeights);
          fc.pre([...debits, ...credits].every((a) => a > 0));
          const lines = [
            ...debits.map((a, i) => line(`dr-${i}`, "Dr", a)),
            ...credits.map((a, i) => line(`cr-${i}`, "Cr", a)),
          ];
          expect(checkBalanced(lines).ok).toBe(true);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("rejects any balanced entry after changing one amount", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 1_000_000_000 }),
        fc.integer({ min: 1, max: 1000 }),
        (total, delta) => {
          const lines = [line("a", "Dr", total), line("b", "Cr", total + delta)];
          expect(checkBalanced(lines).ok).toBe(false);
        },
      ),
    );
  });
});
