import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  calculateGst,
  placeOfSupply,
  roundToRupee,
  supplyRoute,
  type TaxableLine,
  taxOnLine,
  totalTax,
} from "./gst.ts";
import { paise, sum } from "./money.ts";

const line = (
  taxableValue: number,
  rateBp: number,
  over: Partial<TaxableLine> = {},
): TaxableLine => ({
  taxableValue: paise(taxableValue),
  taxability: "taxable",
  rateBp,
  ...over,
});
const regular = { supplierRegistration: "regular" } as const;

describe("place of supply (GST-TAX-01)", () => {
  const supplierStateCode = "27";
  const registered = { registrationType: "regular", stateCode: "29" } as const;

  it("is where delivery to the buyer ends", () => {
    expect(placeOfSupply({ supplierStateCode, buyer: registered })).toBe("29");
    expect(placeOfSupply({ supplierStateCode, buyer: registered, deliveryStateCode: "27" })).toBe(
      "27",
    );
  });

  it("is the buyer's own state when goods go to a third party on the buyer's instruction", () => {
    expect(
      placeOfSupply({
        supplierStateCode,
        buyer: registered,
        deliveryStateCode: "33",
        deliveredToThirdParty: true,
      }),
    ).toBe("29");
  });

  it("is the address on the invoice for an unregistered buyer, or the shop for a counter sale", () => {
    const buyer = { registrationType: "consumer", stateCode: "24" } as const;
    expect(placeOfSupply({ supplierStateCode, buyer, deliveryStateCode: "27" })).toBe("24");
    expect(placeOfSupply({ supplierStateCode })).toBe("27");
  });

  it("decides the route, with SEZ supplies always inter-state", () => {
    expect(supplyRoute({ supplierStateCode, placeOfSupply: "27" })).toBe("intraState");
    expect(supplyRoute({ supplierStateCode, placeOfSupply: "29" })).toBe("interState");
    expect(supplyRoute({ supplierStateCode, placeOfSupply: "27", involvesSez: true })).toBe(
      "interState",
    );
  });
});

describe("tax on a line (GST-TAX-03)", () => {
  it("splits 18% into two halves of 9% within a state, or charges IGST across states", () => {
    expect(taxOnLine(line(100_000, 1800), "intraState")).toEqual({
      cgst: 9000,
      sgst: 9000,
      igst: 0,
      cess: 0,
    });
    expect(taxOnLine(line(100_000, 1800), "interState")).toEqual({
      cgst: 0,
      sgst: 0,
      igst: 18_000,
      cess: 0,
    });
  });

  it("rounds each half to the paisa", () => {
    // 2.5% of Rs 99.90 is 249.75 paise
    expect(taxOnLine(line(9990, 500), "intraState")).toMatchObject({ cgst: 250, sgst: 250 });
  });

  it("handles rates with an odd number of basis points, and cess", () => {
    expect(taxOnLine(line(1_000_000, 25), "intraState")).toMatchObject({ cgst: 1250, sgst: 1250 });
    expect(taxOnLine(line(10_000, 2800, { cessBp: 1200 }), "interState")).toMatchObject({
      igst: 2800,
      cess: 1200,
    });
  });

  it("keeps CGST equal to SGST, and within one paisa of IGST, for any amount and rate", () => {
    fc.assert(
      fc.property(fc.nat(1_000_000_000), fc.integer({ min: 0, max: 4000 }), (value, rate) => {
        const intra = taxOnLine(line(value, rate), "intraState");
        const inter = taxOnLine(line(value, rate), "interState");
        expect(intra.cgst).toBe(intra.sgst);
        expect(Math.abs(totalTax(intra) - totalTax(inter))).toBeLessThanOrEqual(1);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("calculateGst", () => {
  it("adds up a mixed invoice by rate", () => {
    const result = calculateGst(
      [
        line(100_000, 1800),
        line(50_000, 500),
        line(20_000, 1800),
        line(7_000, 0, { taxability: "exempt" }),
      ],
      { ...regular, route: "intraState" },
    );
    expect(result.taxableValue).toBe(177_000);
    expect(result.charged).toEqual({ cgst: 12_050, sgst: 12_050, igst: 0, cess: 0 });
    expect(result.summary.map((r) => [r.taxability, r.rateBp, r.taxableValue])).toEqual([
      ["exempt", 0, 7_000],
      ["taxable", 500, 50_000],
      ["taxable", 1800, 120_000],
    ]);
  });

  it("charges nothing under reverse charge but reports what the buyer owes (GST-TAX-04)", () => {
    const result = calculateGst([line(100_000, 500)], {
      supplierRegistration: "unregistered",
      route: "intraState",
      reverseCharge: true,
    });
    expect(totalTax(result.charged)).toBe(0);
    expect(result.lines.map(totalTax)).toEqual([0]);
    expect(result.reverseCharge).toMatchObject({ cgst: 2500, sgst: 2500 });
  });

  it("charges nothing for composition and unregistered suppliers (GST-TAX-04)", () => {
    for (const supplierRegistration of ["composition", "unregistered"] as const) {
      const result = calculateGst([line(100_000, 1800)], {
        supplierRegistration,
        route: "intraState",
      });
      expect(totalTax(result.charged) + totalTax(result.reverseCharge)).toBe(0);
    }
  });

  it("always has totals equal to the sum of its lines and of its summary", () => {
    const anyLine = fc.record({
      taxableValue: fc.nat(100_000_000).map(paise),
      taxability: fc.constantFrom("taxable", "exempt", "nilRated", "nonGst"),
      rateBp: fc.constantFrom(0, 25, 300, 500, 1800, 4000),
    });
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 20 }), fc.boolean(), (lines, intra) => {
        const result = calculateGst(lines as TaxableLine[], {
          ...regular,
          route: intra ? "intraState" : "interState",
        });
        expect(sum(result.lines.map(totalTax))).toBe(totalTax(result.charged));
        expect(sum(result.summary.map((r) => totalTax(r.tax)))).toBe(totalTax(result.charged));
        expect(sum(result.summary.map((r) => r.taxableValue))).toBe(result.taxableValue);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("roundToRupee (GST-TAX-03)", () => {
  it("rounds 50 paise up and less than 50 paise down", () => {
    expect(roundToRupee(paise(11_850))).toEqual({ rounded: 11_900, roundOff: 50 });
    expect(roundToRupee(paise(11_849))).toEqual({ rounded: 11_800, roundOff: -49 });
    expect(roundToRupee(paise(11_800))).toEqual({ rounded: 11_800, roundOff: 0 });
  });
});
