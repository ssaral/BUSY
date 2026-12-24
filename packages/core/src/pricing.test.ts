import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { paise } from "./money.ts";
import { findPrice, type PriceEntry, suggestPrice, validatePriceEntry } from "./pricing.ts";
import { rateFromPaise, wholeUnits } from "./quantity.ts";
import type { StockItem } from "./stock-items.ts";
import { testItems } from "./testing.ts";

const soap = testItems.get("soap") as StockItem;
const entry = (
  id: string,
  from: string,
  price: number,
  over: Partial<PriceEntry> = {},
): PriceEntry => ({
  id,
  priceLevelId: "wholesale",
  itemId: "soap",
  from: dateOnly(from),
  rate: rateFromPaise(paise(price)),
  ...over,
});
const entries = [
  entry("apr", "2026-04-01", 2_800),
  entry("apr-100", "2026-04-01", 2_600, { minQuantity: wholeUnits(100) }),
  entry("oct", "2026-10-01", 2_900, { discountBp: 200 }),
  entry("retail", "2026-04-01", 3_500, { priceLevelId: "retail" }),
];
const find = (date: string, units: number) =>
  findPrice(entries, {
    priceLevelId: "wholesale",
    itemId: "soap",
    date: dateOnly(date),
    quantity: wholeUnits(units),
  })?.id;

describe("price levels", () => {
  it("use the list in force on the date and the slab for the quantity", () => {
    expect(find("2026-03-31", 1)).toBeUndefined();
    expect(find("2026-05-01", 99)).toBe("apr");
    expect(find("2026-05-01", 100)).toBe("apr-100");
    expect(find("2026-10-01", 500)).toBe("oct");
  });

  it("suggest the party's price per unit sold, or the standard price", () => {
    const line = { date: dateOnly("2026-12-24"), quantity: wholeUnits(12), unitId: "box" };
    expect(suggestPrice(soap, { priceLevelId: "wholesale" }, entries, line)).toEqual({
      rate: rateFromPaise(paise(34_800)),
      discountBp: 200,
      from: "priceLevel",
    });
    expect(suggestPrice(soap, undefined, entries, { ...line, unitId: "pcs" })).toMatchObject({
      rate: rateFromPaise(paise(3_000)),
      from: "standardPrice",
    });
    expect(
      suggestPrice(testItems.get("rice") as StockItem, {}, entries, { ...line, unitId: "kg" }),
    ).toBeUndefined();
  });

  it("refuse two prices for the same slab and date", () => {
    const context = {
      levels: new Map([["wholesale", { id: "wholesale", name: "Wholesale" }]]),
      items: testItems,
      entries,
    };
    const codes = (e: PriceEntry) => {
      const result = validatePriceEntry(e, context);
      return result.ok ? [] : result.error.map((x) => x.code);
    };
    expect(codes(entry("new", "2026-11-01", 1))).toEqual([]);
    expect(codes(entry("new", "2026-10-01", 1))).toEqual(["PRICE_REPEATED"]);
    expect(
      codes(entry("new", "2026-11-01", 1, { itemId: "x", priceLevelId: "y", discountBp: -1 })),
    ).toEqual(["PRICE_LEVEL_NOT_FOUND", "ITEM_NOT_FOUND", "DISCOUNT_INVALID"]);
  });
});
