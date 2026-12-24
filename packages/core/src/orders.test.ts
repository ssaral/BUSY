import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import type { ItemLineInput } from "./item-lines.ts";
import { paise } from "./money.ts";
import {
  checkNoteQuantities,
  fulfilment,
  linesFromNote,
  linesFromOrder,
  type Order,
  type OrderContent,
  orderStatus,
  orderValue,
  pendingLines,
  validateOrder,
} from "./orders.ts";
import { rateFromPaise, wholeUnits } from "./quantity.ts";
import { allMovements, type StockDocument } from "./stock-movements.ts";
import { itemLine, postedInvoice, postedStock, sequentialIds, testMasters } from "./testing.ts";
import { cancel } from "./voucher-lifecycle.ts";

const date = dateOnly("2026-06-01");
const order: Order = {
  id: "so1",
  companyId: "company",
  version: 1,
  status: "posted",
  number: "SO/1",
  made: { userId: "u", deviceId: "d", at: 0 },
  type: "salesOrder",
  date,
  partyLedgerId: "customer",
  lines: [
    {
      lineId: "a",
      itemId: "soap",
      unitId: "box",
      quantity: wholeUnits(10),
      rate: rateFromPaise(paise(12_000)),
    },
    {
      lineId: "b",
      itemId: "syrup",
      unitId: "pcs",
      quantity: wholeUnits(5),
      rate: rateFromPaise(paise(5_000)),
    },
  ],
};
const ids = sequentialIds("new");
const options = { ids, defaultGodownId: "main" };
const deliver = (line: ItemLineInput) =>
  postedStock({ type: "deliveryNote", date, partyLedgerId: "customer", items: [line] });
const fromOrder = (units: number, unitId = "pcs"): ItemLineInput => ({
  ...itemLine("soap", units, 1_000),
  unitId,
  source: { documentId: "so1", lineId: "a", kind: "order" },
});
const taken = (...documents: StockDocument[]) => fulfilment(documents, testMasters);

describe("orders", () => {
  it("validate without a godown or batch, and have a value", () => {
    expect(validateOrder(order, testMasters).ok).toBe(true);
    expect(orderValue(order)).toBe(145_000);
    const bad: OrderContent = {
      ...order,
      partyLedgerId: "gone",
      dueDate: dateOnly("2026-05-01"),
      lines: [{ ...(order.lines[0] as OrderContent["lines"][0]), godownId: "gone" }],
    };
    expect(validateOrder(bad, testMasters)).toMatchObject({
      error: [
        { code: "PARTY_NOT_FOUND" },
        { code: "DUE_BEFORE_ORDER" },
        { code: "GODOWN_NOT_FOUND" },
      ],
    });
  });

  it("move from open to partly fulfilled to fulfilled", () => {
    const status = (o: Order, ...documents: StockDocument[]) =>
      orderStatus(o, taken(...documents), testMasters);
    expect(status(order)).toBe("open");
    const part = deliver(fromOrder(30));
    expect(status(order, part)).toBe("partlyFulfilled");
    expect(status({ ...order, closedShort: true }, part)).toBe("closedShort");
    const rest = deliver(fromOrder(8, "box"));
    const syrup = deliver({
      ...itemLine("syrup", 5, 5_000, { batchId: "syrup-s1" }),
      source: { documentId: "so1", lineId: "b", kind: "order" },
    });
    expect(status(order, part, rest, syrup)).toBe("fulfilled");
  });

  it("get their quantity back when a delivery is cancelled", () => {
    const part = deliver(fromOrder(30));
    const cancelled = cancel(part, part.made, 1);
    if (!cancelled.ok) throw new Error("not cancelled");
    expect(pendingLines(order, taken(part, cancelled.value), testMasters)[0]).toMatchObject({
      ordered: wholeUnits(120),
      pending: wholeUnits(120),
    });
  });

  it("convert what is left, in boxes when it fits and pieces when it does not", () => {
    const convert = (...documents: StockDocument[]) =>
      linesFromOrder(order, taken(...documents), testMasters, options)[0];
    expect(convert()).toMatchObject({ unitId: "box", quantity: wholeUnits(10), godownId: "main" });
    expect(convert(deliver(fromOrder(24)))).toMatchObject({
      unitId: "box",
      quantity: wholeUnits(8),
    });
    expect(convert(deliver(fromOrder(30)))).toMatchObject({
      unitId: "pcs",
      quantity: wholeUnits(90),
      rate: rateFromPaise(paise(1_000)),
      source: { documentId: "so1", lineId: "a", kind: "order" },
    });
  });
});

describe("invoicing a note", () => {
  const note = deliver(fromOrder(30));
  const notes = new Map([[note.id, note]]);

  it("bills the note without moving the goods twice or counting the order twice", () => {
    const items = linesFromNote(note, taken(note), testMasters, options);
    const invoice = postedInvoice({ type: "sales", date, items });
    expect(allMovements([note, invoice], testMasters)).toHaveLength(1);
    expect(pendingLines(order, taken(note, invoice), testMasters)[0]?.fulfilled).toBe(
      wholeUnits(30),
    );
    expect(linesFromNote(note, taken(note, invoice), testMasters, options)).toEqual([]);
  });

  it("refuses to bill more than was delivered", () => {
    const [line] = linesFromNote(note, taken(note), testMasters, options) as [ItemLineInput];
    expect(checkNoteQuantities([line], notes, taken(note), testMasters)).toEqual([]);
    const again = { ...line, lineId: "again", quantity: wholeUnits(1) };
    expect(checkNoteQuantities([line, again], notes, taken(note), testMasters)).toEqual([
      { code: "SOURCE_EXCEEDED", itemIndex: 1, pending: wholeUnits(30) },
    ]);
  });

  it("remembers the value of a receipt note so the bill can correct it", () => {
    const receipt = postedStock({
      type: "receiptNote",
      date,
      partyLedgerId: "supplier",
      items: [itemLine("soap", 10, 1_000)],
    });
    const [line] = linesFromNote(receipt, taken(receipt), testMasters, options);
    expect(line?.source).toMatchObject({ kind: "note", noteValue: 10_000 });
  });
});
