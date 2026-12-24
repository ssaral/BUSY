import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { quantity, wholeUnits } from "./quantity.ts";
import {
  type CompoundUnit,
  compoundToSub,
  fitsUnit,
  type SimpleUnit,
  subToCompound,
  type Unit,
  validateUnit,
} from "./units.ts";

const pcs: SimpleUnit = { kind: "simple", id: "pcs", name: "Pcs", decimals: 0, uqc: "PCS" };
const box: SimpleUnit = { kind: "simple", id: "box", name: "Box", decimals: 0, uqc: "BOX" };
const kg: SimpleUnit = { kind: "simple", id: "kg", name: "Kg", decimals: 3, uqc: "KGS" };
const boxOf12: CompoundUnit = {
  kind: "compound",
  id: "box12",
  name: "Box of 12 Pcs",
  mainUnitId: "box",
  subUnitId: "pcs",
  subPerMain: 12,
};
const units = new Map<string, Unit>([pcs, box, kg, boxOf12].map((u) => [u.id, u]));
const codes = (unit: Unit) => {
  const result = validateUnit(unit, units);
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("units", () => {
  it("accepts simple and compound units", () => {
    for (const unit of units.values()) expect(codes(unit)).toEqual([]);
  });

  it("rejects unknown GST codes, too many decimals and compounds of compounds", () => {
    expect(codes({ ...pcs, uqc: "PIECE", decimals: 4 })).toEqual([
      "UNKNOWN_UQC",
      "DECIMALS_OUT_OF_RANGE",
    ]);
    expect(codes({ ...boxOf12, id: "x", name: "Case", mainUnitId: "box12" })).toEqual([
      "COMPOUND_NEEDS_SIMPLE_UNITS",
    ]);
    expect(codes({ ...boxOf12, subPerMain: 1, subUnitId: "gone" })).toEqual([
      "UNIT_NOT_FOUND",
      "CONVERSION_INVALID",
    ]);
  });

  it("does not allow half a piece", () => {
    expect(fitsUnit(quantity(2500), pcs)).toBe(false);
    expect(fitsUnit(quantity(2500), kg)).toBe(true);
  });

  it("converts boxes and loose pieces both ways without losing any", () => {
    expect(compoundToSub(boxOf12, wholeUnits(2), wholeUnits(3))).toBe(wholeUnits(27));
    fc.assert(
      fc.property(fc.integer({ min: -100_000, max: 100_000 }), (n) => {
        const split = subToCompound(boxOf12, wholeUnits(n));
        expect(compoundToSub(boxOf12, split.main, split.sub)).toBe(wholeUnits(n));
        expect(Math.abs(split.sub)).toBeLessThan(wholeUnits(12));
      }),
      { numRuns: 1000 },
    );
  });
});
