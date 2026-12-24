import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { paise } from "./money.ts";
import { quantity, rateFromPaise, wholeUnits } from "./quantity.ts";
import type { StockItem, ValuationMethod } from "./stock-items.ts";
import type { MovementKind, StockMovement } from "./stock-movements.ts";
import { testItems, testMasters } from "./testing.ts";
import { positionOn, stockValuesFor, valueItem, valueStock } from "./valuation.ts";

let n = 0;
const move = (
  day: number,
  units: number,
  value?: number,
  kind: MovementKind = units > 0 ? "purchase" : "sale",
  over: Partial<StockMovement> = {},
): StockMovement => ({
  documentId: `d${String(++n).padStart(4, "0")}`,
  lineId: "l",
  date: dateOnly(`2026-06-${String(day).padStart(2, "0")}`),
  itemId: "soap",
  godownId: "main",
  kind,
  quantity: wholeUnits(units),
  ...(value === undefined ? {} : { value: paise(value) }),
  ...over,
});
const item = (valuation: ValuationMethod, over: Partial<StockItem> = {}): StockItem => ({
  ...(testItems.get("soap") as StockItem),
  valuation,
  ...over,
});
const run = (method: ValuationMethod, movements: StockMovement[], over: Partial<StockItem> = {}) =>
  valueItem(item(method, over), movements).entries.map((e) => [
    e.cost,
    e.after.quantity / 1000,
    e.after.value,
  ]);

describe("weighted average", () => {
  it("costs sales at the average of what is in stock", () => {
    expect(run("average", [move(1, 100, 500_000), move(2, 100, 560_000), move(3, -50)])).toEqual([
      [500_000, 100, 500_000],
      [560_000, 200, 1_060_000],
      [265_000, 150, 795_000],
    ]);
  });

  it("leaves exactly nothing when the last unit goes", () => {
    const entries = run("average", [move(1, 3, 1_000), move(2, -1), move(3, -1), move(4, -1)]);
    expect(entries.map((e) => e[0])).toEqual([1_000, 333, 334, 333]);
    expect(entries.at(-1)).toEqual([333, 0, 0]);
  });

  it("takes returned goods back at the current average", () => {
    expect(
      run("average", [move(1, 10, 1_000), move(2, -4), move(3, 2, undefined, "salesReturn")]).at(
        -1,
      ),
    ).toEqual([200, 8, 800]);
  });
});

describe("first in, first out", () => {
  it("uses the oldest cost first", () => {
    expect(run("fifo", [move(1, 100, 300_000), move(2, 50, 165_000), move(3, -110)])).toEqual([
      [300_000, 100, 300_000],
      [165_000, 150, 465_000],
      [333_000, 40, 132_000],
    ]);
  });
});

describe.each<ValuationMethod>(["average", "fifo"])("negative stock with %s", (method) => {
  it("costs goods sold before they arrive at the last known cost, then corrects itself", () => {
    expect(run(method, [move(1, 10, 1_000), move(2, -15), move(3, 20, 2_400)])).toEqual([
      [1_000, 10, 1_000],
      [1_500, -5, -500],
      // 15 of the 20 remain, at their own cost of 120 each.
      [2_400, 15, 1_800],
    ]);
  });

  it("falls back to the standard cost when nothing was ever bought", () => {
    const standardCost = rateFromPaise(paise(70));
    expect(run(method, [move(1, -2)], { standardCost })).toEqual([[140, -2, -140]]);
    expect(run(method, [move(1, -2)])).toEqual([[0, -2, 0]]);
  });

  it("applies a later price correction only to goods still in stock", () => {
    const correction = move(3, 0, 200, "revaluation", { revalues: wholeUnits(10) });
    expect(run(method, [move(1, 10, 1_000), move(2, -4), correction]).at(-1)).toEqual([
      120, 6, 720,
    ]);
  });
});

describe("valueStock", () => {
  it("ignores transfers and stock held for others", () => {
    const valuation = valueStock(
      [
        move(1, 10, 1_000),
        move(2, -4, undefined, "transfer"),
        move(2, 4, undefined, "transfer", { godownId: "north" }),
        move(3, 99, 9_999, "adjustment", { godownId: "held-for-others" }),
      ],
      testMasters,
    );
    expect(positionOn(valuation.get("soap"), dateOnly("2026-06-30"))).toEqual({
      quantity: wholeUnits(10),
      value: 1_000,
    });
    expect(positionOn(undefined, dateOnly("2026-06-30"))).toEqual({
      quantity: quantity(0),
      value: 0,
    });
  });

  it("gives reports the value at the start and end of a period", () => {
    const opening = move(1, 5, 500, "opening", { date: dateOnly("2026-03-31") });
    const valuation = valueStock([opening, move(1, 10, 1_000), move(20, 1, 130)], testMasters);
    const period = { from: dateOnly("2026-06-02"), to: dateOnly("2026-06-20") };
    expect(stockValuesFor(valuation, testMasters.company, period)).toEqual({
      booksBegin: 500,
      yearStart: 500,
      periodStart: 1_500,
      periodEnd: 1_630,
    });
  });
});
