/** Units of measure, simple and compound, and conversion between units. */
import { checkName, type NameError } from "./names.ts";
import { QUANTITY_DECIMALS, type Quantity, quantity, scaleQuantity } from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";

/** A unit counted on its own, such as Pcs or Kg. */
export interface SimpleUnit {
  readonly kind: "simple";
  readonly id: string;
  /** Short name shown next to quantities. */
  readonly name: string;
  readonly formalName?: string;
  /** Decimal places allowed: 0 for Pcs, 3 for Kg. */
  readonly decimals: number;
  /** GST unit quantity code, reported in returns. */
  readonly uqc: string;
}

/** A unit made of another, such as "Box of 12 Pcs". */
export interface CompoundUnit {
  readonly kind: "compound";
  readonly id: string;
  readonly name: string;
  readonly mainUnitId: string;
  readonly subUnitId: string;
  /** How many sub-units make one main unit. */
  readonly subPerMain: number;
}

export type Unit = SimpleUnit | CompoundUnit;

/** GST unit quantity codes (GST-UQC-01 in docs/compliance/gst.md). NEEDS CA REVIEW. */
export const UQC_CODES: ReadonlySet<string> = new Set(
  (
    "BAG BAL BDL BKL BOU BOX BTL BUN CAN CBM CCM CMS CTN DOZ DRM GGK GMS GRS GYD KGS KLR KME LTR " +
    "MLT MTR MTS NOS OTH PAC PCS PRS QTL ROL SET SQF SQM SQY TBS TGM THD TON TUB UGS UNT YDS"
  ).split(" "),
);

export type UnitError =
  | NameError
  | { readonly code: "UNKNOWN_UQC"; readonly uqc: string }
  | { readonly code: "DECIMALS_OUT_OF_RANGE"; readonly max: number }
  | { readonly code: "UNIT_NOT_FOUND"; readonly unitId: string }
  | { readonly code: "COMPOUND_NEEDS_SIMPLE_UNITS" }
  | { readonly code: "CONVERSION_INVALID" };

/** Validates a new or altered unit. A compound unit must join two different simple units. */
export function validateUnit(
  unit: Unit,
  existing: ReadonlyMap<string, Unit>,
): Result<Unit, readonly UnitError[]> {
  const errors: UnitError[] = checkName(unit, existing.values());
  if (unit.kind === "simple") {
    if (!UQC_CODES.has(unit.uqc)) errors.push({ code: "UNKNOWN_UQC", uqc: unit.uqc });
    if (
      !Number.isInteger(unit.decimals) ||
      unit.decimals < 0 ||
      unit.decimals > QUANTITY_DECIMALS
    ) {
      errors.push({ code: "DECIMALS_OUT_OF_RANGE", max: QUANTITY_DECIMALS });
    }
  } else {
    const parts = [unit.mainUnitId, unit.subUnitId].map((unitId) => {
      const found = existing.get(unitId);
      if (!found) errors.push({ code: "UNIT_NOT_FOUND", unitId });
      return found;
    });
    if (unit.mainUnitId === unit.subUnitId || parts.some((p) => p?.kind === "compound")) {
      errors.push({ code: "COMPOUND_NEEDS_SIMPLE_UNITS" });
    }
    if (!Number.isSafeInteger(unit.subPerMain) || unit.subPerMain < 2) {
      errors.push({ code: "CONVERSION_INVALID" });
    }
  }
  return errors.length > 0 ? err(errors) : ok(unit);
}

/** True when the quantity has no more decimals than the unit allows (no half pieces). */
export function fitsUnit(qty: Quantity, unit: Unit): boolean {
  const decimals = unit.kind === "simple" ? unit.decimals : 0;
  return qty % 10 ** (QUANTITY_DECIMALS - decimals) === 0;
}

/** Converts whole main units plus loose sub-units into sub-units: 2 Box 3 Pcs -> 27 Pcs. */
export function compoundToSub(unit: CompoundUnit, main: Quantity, sub: Quantity): Quantity {
  return quantity(scaleQuantity(main, unit.subPerMain, 1) + sub);
}

/** Splits sub-units into whole main units and the rest: 27 Pcs -> 2 Box 3 Pcs. */
export function subToCompound(
  unit: CompoundUnit,
  sub: Quantity,
): { readonly main: Quantity; readonly sub: Quantity } {
  const perMain = unit.subPerMain * 10 ** QUANTITY_DECIMALS;
  const mains = Math.trunc(sub / perMain);
  return { main: quantity(mains * 10 ** QUANTITY_DECIMALS), sub: quantity(sub - mains * perMain) };
}
