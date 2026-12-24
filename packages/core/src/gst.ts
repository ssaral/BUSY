/**
 * GST on supplies of goods. Each rule cites its ID in docs/compliance/gst.md.
 * All of these rules NEED CA REVIEW (S1.20). Rates are always data passed in (GST-TAX-02).
 */
import type { RegistrationType } from "./ledgers.ts";
import {
  add,
  applyBasisPoints,
  multiplyRatio,
  type Paise,
  paise,
  subtract,
  sum,
  ZERO,
} from "./money.ts";

/** Intra-state supplies carry CGST + SGST (or UTGST); inter-state supplies carry IGST. */
export type SupplyRoute = "intraState" | "interState";

/** How a line is treated. Only "taxable" lines carry tax. */
export type Taxability = "taxable" | "nilRated" | "exempt" | "nonGst";

export interface TaxableLine {
  /** After discounts, before tax. */
  readonly taxableValue: Paise;
  readonly taxability: Taxability;
  /** Total GST rate in basis points: 18% is 1800. Ignored unless taxable. */
  readonly rateBp: number;
  readonly cessBp?: number;
}

export interface TaxAmounts {
  readonly cgst: Paise;
  readonly sgst: Paise;
  readonly igst: Paise;
  readonly cess: Paise;
}

export const NO_TAX: TaxAmounts = { cgst: ZERO, sgst: ZERO, igst: ZERO, cess: ZERO };

/**
 * Place of supply for goods, as a state code. Implements GST-TAX-01 (IGST Act, section 10(1)).
 *
 * - Goods delivered to the buyer: where delivery ends, which is the buyer's state unless
 *   `deliveryStateCode` says otherwise (clause a).
 * - Goods delivered to someone else on the buyer's instruction ("bill to, ship to"): the buyer's
 *   own state, wherever the goods go (clause b).
 * - Unregistered buyer: the state in the address on the invoice, or the supplier's state when
 *   there is no address, such as a counter sale (clause ca).
 */
export function placeOfSupply(supply: {
  readonly supplierStateCode: string;
  readonly buyer?: { readonly registrationType: RegistrationType; readonly stateCode: string };
  readonly deliveryStateCode?: string;
  readonly deliveredToThirdParty?: boolean;
}): string {
  const { buyer } = supply;
  if (!buyer) return supply.supplierStateCode;
  const registered =
    buyer.registrationType !== "unregistered" && buyer.registrationType !== "consumer";
  if (!registered || supply.deliveredToThirdParty) return buyer.stateCode;
  return supply.deliveryStateCode ?? buyer.stateCode;
}

/**
 * Intra-state when supplier and place of supply share a state; supplies to or by an SEZ unit are
 * always inter-state. Implements GST-TAX-01 (IGST Act, sections 7(1), 7(5)(b) and 8(1)).
 */
export function supplyRoute(supply: {
  readonly supplierStateCode: string;
  readonly placeOfSupply: string;
  readonly involvesSez?: boolean;
}): SupplyRoute {
  return supply.supplierStateCode === supply.placeOfSupply && !supply.involvesSez
    ? "intraState"
    : "interState";
}

/**
 * Tax on one line, each component rounded to the paisa (GST-TAX-03). CGST and SGST are each
 * worked out from half the rate, so they are always equal.
 */
export function taxOnLine(line: TaxableLine, route: SupplyRoute): TaxAmounts {
  if (line.taxability !== "taxable") return NO_TAX;
  const { taxableValue, rateBp } = line;
  if (!Number.isSafeInteger(rateBp) || rateBp < 0) {
    throw new RangeError(`GST rate must be non-negative basis points, got ${rateBp}`);
  }
  const cess = applyBasisPoints(taxableValue, line.cessBp ?? 0);
  if (route === "interState") {
    return { ...NO_TAX, igst: applyBasisPoints(taxableValue, rateBp), cess };
  }
  // Dividing by 20,000 takes half the rate without needing half a basis point (0.25% goods).
  const half = multiplyRatio(taxableValue, rateBp, 20_000);
  return { ...NO_TAX, cgst: half, sgst: half, cess };
}

export function addTax(a: TaxAmounts, b: TaxAmounts): TaxAmounts {
  return {
    cgst: add(a.cgst, b.cgst),
    sgst: add(a.sgst, b.sgst),
    igst: add(a.igst, b.igst),
    cess: add(a.cess, b.cess),
  };
}

export function totalTax(tax: TaxAmounts): Paise {
  return sum([tax.cgst, tax.sgst, tax.igst, tax.cess]);
}

/** One row of the tax summary printed on an invoice: all lines sharing a rate. */
export interface TaxSummaryRow {
  readonly taxability: Taxability;
  readonly rateBp: number;
  readonly taxableValue: Paise;
  readonly tax: TaxAmounts;
}

export interface GstResult {
  /** Tax for each input line, in order. */
  readonly lines: readonly TaxAmounts[];
  readonly summary: readonly TaxSummaryRow[];
  readonly taxableValue: Paise;
  /** Tax the supplier adds to the invoice. Zero when not charged (see below). */
  readonly charged: TaxAmounts;
  /** Tax the buyer must pay to the government directly, under reverse charge. */
  readonly reverseCharge: TaxAmounts;
}

/**
 * GST for a whole document. Implements GST-TAX-04:
 * - under reverse charge the supplier adds no tax and the buyer owes it;
 * - composition and unregistered suppliers charge no tax.
 */
export function calculateGst(
  lines: readonly TaxableLine[],
  options: {
    readonly route: SupplyRoute;
    readonly supplierRegistration: RegistrationType;
    readonly reverseCharge?: boolean;
  },
): GstResult {
  const supplierCharges =
    options.supplierRegistration === "regular" || options.supplierRegistration === "sez";
  const taxApplies = supplierCharges || options.reverseCharge === true;
  const perLine = lines.map((line) => (taxApplies ? taxOnLine(line, options.route) : NO_TAX));

  const rows = new Map<string, TaxSummaryRow>();
  lines.forEach((line, i) => {
    const rateBp = line.taxability === "taxable" ? line.rateBp : 0;
    const key = `${line.taxability}:${rateBp}`;
    const row = rows.get(key);
    const tax = perLine[i] ?? NO_TAX;
    rows.set(key, {
      taxability: line.taxability,
      rateBp,
      taxableValue: add(row?.taxableValue ?? ZERO, line.taxableValue),
      tax: addTax(row?.tax ?? NO_TAX, tax),
    });
  });

  const total = perLine.reduce(addTax, NO_TAX);
  return {
    lines: options.reverseCharge ? lines.map(() => NO_TAX) : perLine,
    summary: [...rows.values()].sort((a, b) => a.rateBp - b.rateBp),
    taxableValue: sum(lines.map((l) => l.taxableValue)),
    charged: options.reverseCharge ? NO_TAX : total,
    reverseCharge: options.reverseCharge ? total : NO_TAX,
  };
}

export interface RoundedTotal {
  readonly rounded: Paise;
  /** rounded minus exact: positive means the party pays slightly more. */
  readonly roundOff: Paise;
}

/** Rounds an invoice total to the nearest rupee, 50 paise and above going up (GST-TAX-03). */
export function roundToRupee(total: Paise): RoundedTotal {
  const rounded = paise(multiplyRatio(total, 1, 100) * 100);
  return { rounded, roundOff: subtract(rounded, total) };
}
