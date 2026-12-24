import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { paise } from "./money.ts";
import { quantity, rateFromPaise, wholeUnits } from "./quantity.ts";
import {
  countDifference,
  type StockVoucherContent,
  type TransferLine,
  validateStockVoucher,
} from "./stock-vouchers.ts";
import { testMasters } from "./testing.ts";
import { alter, createDraft, post } from "./voucher-lifecycle.ts";

const date = dateOnly("2026-12-24");
const transfer: TransferLine = {
  lineId: "t1",
  itemId: "soap",
  fromGodownId: "main",
  toGodownId: "north",
  quantity: wholeUnits(5),
};
const codes = (content: StockVoucherContent) => {
  const result = validateStockVoucher(content, testMasters);
  return result.ok ? [] : result.error.map((e) => e.code);
};
const journal = (over: Partial<TransferLine>): StockVoucherContent => ({
  type: "stockJournal",
  date,
  transfers: [{ ...transfer, ...over }],
  adjustments: [],
});

describe("stock journal", () => {
  it("accepts a transfer between our godowns", () => {
    expect(codes(journal({}))).toEqual([]);
  });

  it("refuses the same godown, half pieces and stock changing owner", () => {
    expect(codes(journal({ toGodownId: "main" }))).toEqual(["SAME_GODOWN"]);
    expect(codes(journal({ quantity: quantity(500) }))).toEqual(["QUANTITY_INVALID"]);
    expect(codes(journal({ toGodownId: "held-for-others" }))).toEqual(["TRANSFER_CHANGES_OWNER"]);
    expect(codes(journal({ toGodownId: "gone", quantity: wholeUnits(-1) }))).toEqual([
      "GODOWN_NOT_FOUND",
      "QUANTITY_INVALID",
    ]);
  });

  it("needs at least one line, dated after the books begin", () => {
    expect(
      codes({ type: "stockJournal", date: dateOnly("2026-01-01"), transfers: [], adjustments: [] }),
    ).toEqual(["BEFORE_BOOKS_BEGIN", "STOCK_VOUCHER_EMPTY"]);
  });
});

describe("physical stock", () => {
  const count = {
    lineId: "c1",
    itemId: "soap",
    godownId: "main",
    counted: wholeUnits(8),
    booked: wholeUnits(10),
  };

  it("works out the difference and allows a count of nothing", () => {
    expect(countDifference(count)).toBe(wholeUnits(-2));
    expect(
      codes({ type: "physicalStock", date, counts: [{ ...count, counted: quantity(0) }] }),
    ).toEqual([]);
  });

  it("refuses to count one place twice", () => {
    expect(
      codes({ type: "physicalStock", date, counts: [count, { ...count, lineId: "c2" }] }),
    ).toEqual(["PLACE_COUNTED_TWICE"]);
  });
});

describe("delivery and receipt notes", () => {
  const note: StockVoucherContent = {
    type: "deliveryNote",
    date,
    partyLedgerId: "customer",
    items: [
      {
        lineId: "n1",
        itemId: "soap",
        godownId: "main",
        unitId: "box",
        quantity: wholeUnits(1),
        rate: rateFromPaise(paise(100)),
      },
    ],
  };

  it("carry item lines for a party", () => {
    expect(codes(note)).toEqual([]);
    expect(codes({ ...note, partyLedgerId: "gone", items: [] })).toEqual([
      "STOCK_VOUCHER_EMPTY",
      "PARTY_NOT_FOUND",
    ]);
  });

  it("follow the same lifecycle as other vouchers", () => {
    const made = { userId: "u", deviceId: "d", at: 1 };
    const posted = post(createDraft(note, { id: "n", companyId: "c" }, made), "DN/1");
    if (!posted.ok) throw new Error("not posted");
    expect(alter(posted.value, { ...note, narration: "x" }, made, 1)).toMatchObject({
      value: { version: 2, narration: "x", number: "DN/1" },
    });
  });
});
