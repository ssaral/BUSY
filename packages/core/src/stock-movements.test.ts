import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import type { InvoiceInput } from "./invoice.ts";
import { paise } from "./money.ts";
import { quantity, rateFromPaise, wholeUnits } from "./quantity.ts";
import type { StockItem } from "./stock-items.ts";
import { allMovements, movementsOf, stockAt, stockBalances } from "./stock-movements.ts";
import type { StockVoucherContent } from "./stock-vouchers.ts";
import { itemLine, postedInvoice, postedStock, testItems, testMasters } from "./testing.ts";
import { cancel } from "./voucher-lifecycle.ts";

const date = dateOnly("2026-06-01");
const invoice = (type: InvoiceInput["type"], over: Partial<InvoiceInput> = {}) =>
  postedInvoice({ type, date, items: [itemLine("soap", 10, 5_000)], ...over });

describe("movementsOf", () => {
  it("gives each invoice type its direction, with cost on purchases only", () => {
    const moved = (type: InvoiceInput["type"]) =>
      movementsOf(invoice(type), testMasters).map((m) => [m.kind, m.quantity, m.value]);
    expect(moved("sales")).toEqual([["sale", -10_000, undefined]]);
    expect(moved("purchase")).toEqual([["purchase", 10_000, 50_000]]);
    expect(moved("creditNote")).toEqual([["salesReturn", 10_000, undefined]]);
    expect(moved("debitNote")).toEqual([["purchaseReturn", -10_000, undefined]]);
  });

  it("moves goods once when an invoice follows a note, and records only a price difference", () => {
    const source = {
      documentId: "note",
      lineId: "x",
      kind: "note",
      noteValue: paise(48_000),
    } as const;
    const items = [{ ...itemLine("soap", 10, 5_000), source }];
    expect(movementsOf(invoice("sales", { items }), testMasters)).toEqual([]);
    expect(movementsOf(invoice("purchase", { items }), testMasters)).toMatchObject([
      { kind: "revaluation", quantity: 0, value: 2_000 },
    ]);
  });

  it("converts boxes to pieces on notes", () => {
    const line = { ...itemLine("soap", 2, 12_000), unitId: "box" };
    const note = postedStock({
      type: "receiptNote",
      date,
      partyLedgerId: "supplier",
      items: [line],
    });
    expect(movementsOf(note, testMasters)).toMatchObject([
      { kind: "receipt", quantity: wholeUnits(24), value: 24_000 },
    ]);
  });

  it("transfers out of one godown and into the other", () => {
    const journal: StockVoucherContent = {
      type: "stockJournal",
      date,
      transfers: [
        {
          lineId: "t",
          itemId: "soap",
          fromGodownId: "main",
          toGodownId: "north",
          quantity: wholeUnits(4),
        },
      ],
      adjustments: [
        {
          lineId: "a",
          itemId: "soap",
          godownId: "main",
          direction: "in",
          quantity: wholeUnits(1),
          rate: rateFromPaise(paise(700)),
        },
        {
          lineId: "b",
          itemId: "soap",
          godownId: "main",
          direction: "out",
          quantity: wholeUnits(2),
        },
      ],
    };
    const moved = movementsOf(postedStock(journal), testMasters);
    expect(moved.map((m) => [m.godownId, m.quantity, m.value])).toEqual([
      ["main", -4_000, undefined],
      ["north", 4_000, undefined],
      ["main", 1_000, 700],
      ["main", -2_000, undefined],
    ]);
  });
});

describe("balances", () => {
  const opening = { godownId: "main", quantity: wholeUnits(3), value: paise(900) };
  const soap: StockItem = { ...(testItems.get("soap") as StockItem), opening: [opening] };
  const masters = { ...testMasters, items: new Map([...testItems, ["soap", soap]]) };
  const bought = invoice("purchase");
  const sold = invoice("sales", {
    date: dateOnly("2026-06-05"),
    items: [itemLine("soap", 4, 9_000)],
  });

  it("are the sum of opening stock and movements up to a date", () => {
    const movements = allMovements([sold, bought], masters);
    expect(stockBalances(movements)).toEqual([
      { itemId: "soap", godownId: "main", quantity: wholeUnits(9) },
    ]);
    const where = { itemId: "soap", godownId: "main" };
    expect(stockAt(movements, where, dateOnly("2026-06-04"))).toBe(wholeUnits(13));
    expect(stockAt(movements, where, dateOnly("2026-03-31"))).toBe(wholeUnits(3));
  });

  it("forget a cancelled voucher and follow a physical count", () => {
    const cancelled = cancel(sold, sold.made, 1);
    if (!cancelled.ok) throw new Error("not cancelled");
    const counted = postedStock({
      type: "physicalStock",
      date: dateOnly("2026-06-10"),
      counts: [
        {
          lineId: "c",
          itemId: "soap",
          godownId: "main",
          counted: wholeUnits(12),
          booked: wholeUnits(13),
        },
      ],
    });
    const movements = allMovements([sold, cancelled.value, bought, counted], masters);
    expect(stockBalances(movements)[0]?.quantity).toBe(quantity(12_000));
  });
});
