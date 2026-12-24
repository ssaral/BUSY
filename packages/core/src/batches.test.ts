import { describe, expect, it } from "vitest";
import { type Batch, compareExpiry, daysToExpiry, validateBatch } from "./batches.ts";
import { dateOnly } from "./dates.ts";
import type { StockItem } from "./stock-items.ts";
import { testBatches, testItems } from "./testing.ts";

const syrup = testItems.get("syrup") as StockItem;
const soap = testItems.get("soap") as StockItem;
const batch: Batch = {
  id: "new",
  itemId: "syrup",
  number: "S3",
  expiresOn: dateOnly("2027-06-30"),
};
const codes = (over: Partial<Batch>, item = syrup) => {
  const result = validateBatch({ ...batch, ...over }, item, testBatches.values());
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("batches", () => {
  it("need a number that is unique for the item", () => {
    expect(codes({})).toEqual([]);
    expect(codes({ number: " " })).toEqual(["BATCH_NUMBER_REQUIRED"]);
    expect(codes({ number: "s1" })).toEqual(["BATCH_NUMBER_IN_USE"]);
  });

  it("need a sensible expiry when the item tracks it", () => {
    const { expiresOn: _, ...noExpiry } = batch;
    expect(validateBatch(noExpiry, syrup, []).ok).toBe(false);
    expect(codes({ manufacturedOn: dateOnly("2027-07-01") })).toEqual([
      "EXPIRY_BEFORE_MANUFACTURE",
    ]);
    expect(codes({ itemId: "soap" }, soap)).toEqual(["ITEM_HAS_NO_BATCHES"]);
  });

  it("are used first-expiry-first and count down to expiry", () => {
    const order = [...testBatches.values()].sort(compareExpiry).map((b) => b.id);
    expect(order).toEqual(["syrup-s2", "syrup-s1"]);
    expect(daysToExpiry(batch, dateOnly("2027-06-30"))).toBe(0);
    expect(daysToExpiry(batch, dateOnly("2027-07-01"))).toBe(-1);
  });
});
