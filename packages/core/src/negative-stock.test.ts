import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { negativeStock } from "./negative-stock.ts";
import { wholeUnits } from "./quantity.ts";
import type { StockMovement } from "./stock-movements.ts";

let n = 0;
const move = (day: string, units: number, godownId = "main", batchId?: string): StockMovement => ({
  documentId: `d${++n}`,
  lineId: "l",
  date: dateOnly(`2026-06-${day}`),
  itemId: "soap",
  godownId,
  ...(batchId ? { batchId } : {}),
  kind: units > 0 ? "purchase" : "sale",
  quantity: wholeUnits(units),
});

describe("negativeStock", () => {
  it("reports each place that went negative, when, and how far", () => {
    const report = negativeStock([
      move("01", 5),
      move("03", -8),
      move("04", -2),
      move("09", 20),
      move("02", -1, "north"),
      move("02", 9, "north", "B1"),
    ]);
    expect(report).toMatchObject([
      { godownId: "north", since: "2026-06-02", current: -1_000, stillNegative: true },
      {
        godownId: "main",
        since: "2026-06-03",
        lowest: -5_000,
        current: 15_000,
        stillNegative: false,
      },
    ]);
  });

  it("does not complain when stock arrives and leaves on the same day", () => {
    expect(negativeStock([move("01", -5), move("01", 5)])).toEqual([]);
  });
});
