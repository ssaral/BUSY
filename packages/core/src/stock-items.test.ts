import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { paise } from "./money.ts";
import { quantity, rateFromPaise, wholeUnits } from "./quantity.ts";
import {
  rateInUnit,
  type StockItem,
  type StockItemContext,
  taxRateOn,
  toBaseQuantity,
  validateStockItem,
} from "./stock-items.ts";
import { testItems, testUnits } from "./testing.ts";

const context: StockItemContext = {
  items: testItems,
  units: testUnits,
  stockGroups: new Map(),
  stockCategories: new Map(),
};
const soap = testItems.get("soap") as StockItem;
const codes = (over: Partial<StockItem>) => {
  const result = validateStockItem({ ...soap, ...over }, context);
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("stock items", () => {
  it("accepts the sample items", () => {
    for (const item of testItems.values()) {
      expect(validateStockItem(item, context)).toMatchObject({ ok: true });
    }
  });

  it("rejects bad codes, units and flags", () => {
    expect(codes({ hsn: "340" })).toEqual(["HSN_FORMAT"]);
    expect(codes({ baseUnitId: "dozen" })).toEqual(["UNIT_NOT_FOUND"]);
    expect(codes({ tracksExpiry: true })).toEqual(["EXPIRY_NEEDS_BATCHES"]);
    expect(codes({ stockGroupId: "x", taxRates: [] })).toEqual([
      "STOCK_GROUP_NOT_FOUND",
      "TAX_RATE_REQUIRED",
    ]);
  });

  it("does not allow a rate on an exempt item or two rates from one date", () => {
    const from = dateOnly("2026-04-01");
    expect(codes({ taxRates: [{ from, taxability: "exempt", rateBp: 500 }] })).toEqual([
      "TAX_RATE_INVALID",
    ]);
    const tax = { from, taxability: "taxable", rateBp: 500 } as const;
    expect(codes({ taxRates: [tax, tax] })).toEqual(["TAX_RATE_DATE_REPEATED"]);
  });

  it("uses the GST rate in force on the date (GST-TAX-02)", () => {
    const item: StockItem = {
      ...soap,
      taxRates: [
        { from: dateOnly("2025-09-22"), taxability: "taxable", rateBp: 500 },
        { from: dateOnly("2017-07-01"), taxability: "taxable", rateBp: 1800 },
      ],
    };
    expect(taxRateOn(item, dateOnly("2025-09-21"))?.rateBp).toBe(1800);
    expect(taxRateOn(item, dateOnly("2025-09-22"))?.rateBp).toBe(500);
    expect(taxRateOn(item, dateOnly("2017-06-30"))).toBeUndefined();
  });

  it("converts quantities and prices between boxes and pieces", () => {
    expect(toBaseQuantity(soap, quantity(2500), "box")).toBe(wholeUnits(30));
    expect(toBaseQuantity(soap, wholeUnits(1), "kg")).toBeUndefined();
    expect(rateInUnit(soap, rateFromPaise(paise(1000)), "box")).toBe(rateFromPaise(paise(12_000)));
  });
});
