import { describe, expect, it } from "vitest";
import { activityFromVouchers } from "./activity.ts";
import { dateOnly } from "./dates.ts";
import { balanceSheet, profitAndLoss } from "./financial-statements.ts";
import { profitByInvoice } from "./gross-profit.ts";
import { wholeUnits } from "./quantity.ts";
import { rs } from "./sample-distributor.fixture.ts";
import { sampleStockBooks, sampleStockDocuments } from "./sample-stock.fixture.ts";
import { allMovements } from "./stock-movements.ts";
import { batchStock, godownStock, stockSummary } from "./stock-reports.ts";
import { testMasters } from "./testing.ts";
import { stockValuesFor, valueStock } from "./valuation.ts";

// Every expected figure below comes from fixtures/sample-distributor/STOCK.md.
const april = { from: dateOnly("2026-04-01"), to: dateOnly("2026-04-30") };
const movements = allMovements(sampleStockDocuments, testMasters);
const valuation = valueStock(movements, testMasters);
const stock = stockValuesFor(valuation, testMasters.company, april);
const activity = activityFromVouchers(sampleStockBooks, april);

describe("sample distributor's stock, April 2026", () => {
  it("matches the hand-worked stock summary", () => {
    const rows = stockSummary(valuation, april).map((r) => [
      r.itemId,
      r.inward.quantity / 1000,
      r.outward.quantity / 1000,
      r.closing.quantity / 1000,
      r.closing.value,
    ]);
    expect(rows).toEqual([
      ["soap", 310, 142, 168, rs("8,736")],
      ["syrup", 60, 20, 40, rs("1,600")],
      ["rice", 150, 110, 40, rs("1,320")],
    ]);
    expect(stock.periodEnd).toBe(rs("11,656"));
  });

  it("matches the hand-worked godown and batch stock", () => {
    const places = godownStock(movements, valuation, testMasters, april.to).map((r) => [
      r.itemId,
      r.godownId,
      r.quantity,
    ]);
    expect(places).toEqual([
      ["soap", "main", wholeUnits(108)],
      ["soap", "north", wholeUnits(60)],
      ["syrup", "main", wholeUnits(40)],
      ["rice", "main", wholeUnits(40)],
    ]);
    expect(batchStock(movements, testMasters, april.to)).toMatchObject([
      { batchNumber: "S1", quantity: wholeUnits(40), expiresOn: "2027-12-31", daysLeft: 610 },
    ]);
  });

  it("matches the hand-worked profit on each invoice", () => {
    const profit = profitByInvoice(sampleStockDocuments, valuation, april);
    expect(profit.map((p) => [p.sales, p.cost, p.profit])).toEqual([
      [rs("15,200"), rs("10,370"), rs("4,830")],
      [rs("-800"), rs("-520"), rs("-280")],
    ]);
  });

  it("matches the hand-worked profit and loss, with closing stock now computed", () => {
    const report = profitAndLoss(sampleStockBooks, activity, april, stock);
    expect(report.grossProfit).toBe(rs("4,526"));
    expect(report.netProfit).toBe(rs("4,526.40"));
  });

  it("matches the hand-worked balance sheet", () => {
    const sheet = balanceSheet(sampleStockBooks, activity, april, stock);
    expect(sheet.totalAssets).toBe(rs("5,27,700"));
    expect(sheet.totalLiabilities).toBe(rs("5,27,700"));
  });
});
