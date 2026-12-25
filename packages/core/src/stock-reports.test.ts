import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import type { Masters } from "./masters.ts";
import { paise, sum } from "./money.ts";
import { fulfilment, type Order } from "./orders.ts";
import { rateFromPaise, wholeUnits } from "./quantity.ts";
import type { StockItem } from "./stock-items.ts";
import { allMovements } from "./stock-movements.ts";
import {
  batchStock,
  expiringWithin,
  godownStock,
  movementAnalysis,
  pendingOrders,
  reorderStatus,
  stockSummary,
  valueByStockGroup,
} from "./stock-reports.ts";
import { itemLine, postedInvoice, postedStock, testItems, testMasters } from "./testing.ts";
import { valueStock } from "./valuation.ts";

const d = dateOnly;
const soap: StockItem = { ...(testItems.get("soap") as StockItem), stockGroupId: "bath" };
const masters: Masters = { ...testMasters, items: new Map([...testItems, ["soap", soap]]) };
const documents = [
  postedInvoice(
    {
      type: "purchase",
      date: d("2026-05-10"),
      items: [
        itemLine("soap", 60, 5_000),
        itemLine("soap", 40, 5_000, { godownId: "north" }),
        itemLine("syrup", 30, 4_000, { batchId: "syrup-s1" }),
        itemLine("syrup", 20, 4_000, { batchId: "syrup-s2" }),
      ],
    },
    masters,
  ),
  postedInvoice(
    { type: "sales", date: d("2026-06-05"), items: [itemLine("soap", 25, 8_000)] },
    masters,
  ),
  postedStock({
    type: "stockJournal",
    date: d("2026-06-06"),
    transfers: [],
    adjustments: [
      {
        lineId: "x",
        itemId: "soap",
        godownId: "held-for-others",
        direction: "in",
        quantity: wholeUnits(7),
      },
    ],
  }),
];
const movements = allMovements(documents, masters);
const valuation = valueStock(movements, masters);
const june = { from: d("2026-06-01"), to: d("2026-06-30") };

describe("stock summary", () => {
  it("shows opening, inward, outward and closing for the period", () => {
    const row = stockSummary(valuation, june).find((r) => r.itemId === "soap");
    expect(row).toEqual({
      itemId: "soap",
      opening: { quantity: wholeUnits(100), value: 500_000 },
      inward: { quantity: 0, value: 0 },
      outward: { quantity: wholeUnits(25), value: 125_000 },
      corrections: 0,
      closing: { quantity: wholeUnits(75), value: 375_000 },
    });
  });

  it("adds up stock groups including their sub-groups", () => {
    const stockGroups = new Map([
      ["fmcg", { id: "fmcg", name: "FMCG", parentId: null }],
      ["bath", { id: "bath", name: "Bath", parentId: "fmcg" }],
    ]);
    const totals = valueByStockGroup(stockSummary(valuation, june), { ...masters, stockGroups });
    expect(Object.fromEntries(totals)).toEqual({ bath: 375_000, fmcg: 375_000, "": 200_000 });
  });

  it("analyses movements by kind", () => {
    const year = { from: d("2026-04-01"), to: d("2027-03-31") };
    expect(movementAnalysis(valuation.get("soap"), year)).toEqual([
      { kind: "purchase", quantity: wholeUnits(100), cost: 500_000 },
      { kind: "sale", quantity: wholeUnits(-25), cost: 125_000 },
    ]);
  });

  it("nets corrections in both directions into one cost", () => {
    const adjust = (direction: "in" | "out", units: number) => ({
      lineId: direction,
      itemId: "soap",
      godownId: "main",
      direction,
      quantity: wholeUnits(units),
      ...(direction === "in" ? { rate: rateFromPaise(paise(100)) } : {}),
    });
    const journal = postedStock({
      type: "stockJournal",
      date: d("2026-06-01"),
      transfers: [],
      adjustments: [adjust("in", 10), adjust("out", 4)],
    });
    const own = valueStock(allMovements([journal], masters), masters);
    expect(movementAnalysis(own.get("soap"), june)).toEqual([
      { kind: "adjustment", quantity: wholeUnits(6), cost: 600 },
    ]);
  });
});

describe("where the stock is", () => {
  it("splits a value that does not divide evenly without losing a paisa", () => {
    const bought = postedInvoice(
      {
        type: "purchase",
        date: d("2026-06-01"),
        items: ["main", "north"].map((godownId) =>
          itemLine("soap", 1, 50, { godownId, lineId: godownId }),
        ),
      },
      masters,
    );
    const moved = [...allMovements([bought], masters)];
    const revalued = moved.map((m) => ({ ...m, value: paise(m.godownId === "main" ? 34 : 67) }));
    const own = valueStock(revalued, masters);
    const rows = godownStock(revalued, own, masters, june.to);
    expect(sum(rows.map((r) => r.value ?? paise(0)))).toBe(101);
    expect(rows).toHaveLength(2);
  });

  it("splits an item between godowns, with no value for goods held for others", () => {
    const rows = godownStock(movements, valuation, masters, june.to).filter(
      (r) => r.itemId === "soap",
    );
    expect(rows).toEqual([
      { itemId: "soap", godownId: "main", quantity: wholeUnits(35), value: 175_000 },
      { itemId: "soap", godownId: "north", quantity: wholeUnits(40), value: 200_000 },
      { itemId: "soap", godownId: "held-for-others", quantity: wholeUnits(7) },
    ]);
  });

  it("lists batches with the first to expire first", () => {
    const rows = batchStock(movements, masters, d("2026-06-10"));
    expect(rows.map((r) => [r.batchNumber, r.quantity, r.daysLeft])).toEqual([
      ["S2", wholeUnits(20), 20],
      ["S1", wholeUnits(30), 569],
    ]);
    expect(expiringWithin(rows, 30).map((r) => r.batchNumber)).toEqual(["S2"]);
    expect(expiringWithin(rows, 5)).toEqual([]);
  });
});

describe("orders and reordering", () => {
  const order = (id: string, type: Order["type"], units: number): Order => ({
    id,
    companyId: "company",
    version: 1,
    status: "posted",
    made: { userId: "u", deviceId: "d", at: 0 },
    type,
    date: d("2026-06-08"),
    partyLedgerId: "customer",
    lines: [
      {
        lineId: "a",
        itemId: "soap",
        unitId: "pcs",
        quantity: wholeUnits(units),
        rate: rateFromPaise(paise(100)),
      },
    ],
  });
  const orders = [order("so", "salesOrder", 60), order("po", "purchaseOrder", 10)];
  const taken = fulfilment(documents, masters);

  it("counts what is promised and what is coming", () => {
    const sales = pendingOrders(orders, "salesOrder", taken, masters);
    const purchases = pendingOrders(orders, "purchaseOrder", taken, masters);
    expect(sales).toMatchObject([{ orderId: "so", itemId: "soap", pending: wholeUnits(60) }]);
    // 75 in stock - 60 promised + 10 coming = 25, below the level of 50.
    expect(reorderStatus(valuation, masters, sales, purchases, june.to)).toEqual([
      {
        itemId: "soap",
        inStock: wholeUnits(75),
        promised: wholeUnits(60),
        onOrder: wholeUnits(10),
        available: wholeUnits(25),
        reorderLevel: wholeUnits(50),
        suggested: wholeUnits(120),
      },
    ]);
    expect(reorderStatus(valuation, masters, [], [], june.to)).toEqual([]);
  });

  it("leaves out orders that are closed", () => {
    const closed = { ...order("so", "salesOrder", 60), closedShort: true };
    expect(pendingOrders([closed], "salesOrder", taken, masters)).toEqual([]);
  });
});
