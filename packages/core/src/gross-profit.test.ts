import { describe, expect, it } from "vitest";
import { dateOnly, financialYearPeriod } from "./dates.ts";
import { marginBp, profitByInvoice, profitByItem } from "./gross-profit.ts";
import { fulfilment, linesFromNote } from "./orders.ts";
import { wholeUnits } from "./quantity.ts";
import { allMovements, type StockDocument } from "./stock-movements.ts";
import { itemLine, postedInvoice, postedStock, sequentialIds, testMasters } from "./testing.ts";
import { valueStock } from "./valuation.ts";

const d = dateOnly;
const year = financialYearPeriod(2026);
const bought = postedInvoice({
  type: "purchase",
  date: d("2026-05-01"),
  items: [itemLine("soap", 100, 5_000), itemLine("rice", 50, 3_000)],
});
const report = (...documents: StockDocument[]) => {
  const all = [bought, ...documents];
  return profitByInvoice(all, valueStock(allMovements(all, testMasters), testMasters), year);
};

describe("gross profit", () => {
  const sale = postedInvoice({
    type: "sales",
    date: d("2026-05-02"),
    items: [itemLine("soap", 10, 8_000), itemLine("rice", 5, 2_500)],
  });

  it("is sales value less cost, per line and per invoice", () => {
    const [invoice] = report(sale);
    expect(invoice).toMatchObject({
      documentId: sale.id,
      sales: 92_500,
      cost: 65_000,
      profit: 27_500,
    });
    expect(invoice?.lines.map((l) => l.profit)).toEqual([30_000, -2_500]);
    expect(invoice && marginBp(invoice)).toBe(2_973);
  });

  it("goes down when goods come back", () => {
    const back = postedInvoice({
      type: "creditNote",
      date: d("2026-05-03"),
      items: [itemLine("soap", 2, 8_000)],
    });
    const items = profitByItem(report(sale, back));
    expect(items[0]).toEqual({
      itemId: "soap",
      quantity: wholeUnits(8),
      sales: 64_000,
      cost: 40_000,
      profit: 24_000,
    });
  });

  it("takes the cost from the delivery note when the invoice came later", () => {
    const note = postedStock({
      type: "deliveryNote",
      date: d("2026-05-02"),
      partyLedgerId: "customer",
      items: [itemLine("soap", 10, 8_000)],
    });
    const items = linesFromNote(note, fulfilment([note], testMasters), testMasters, {
      ids: sequentialIds("p"),
      defaultGodownId: "main",
    });
    const invoice = postedInvoice({ type: "sales", date: d("2026-05-20"), items });
    expect(report(note, invoice)).toMatchObject([{ sales: 80_000, cost: 50_000, profit: 30_000 }]);
  });
});
