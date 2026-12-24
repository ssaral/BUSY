/**
 * A made-up distributor's stock for April 2026. Expected figures are worked out by hand in
 * fixtures/sample-distributor/STOCK.md. For tests only.
 */
import type { Books } from "./books.ts";
import { dateOnly } from "./dates.ts";
import type { ItemLineInput } from "./item-lines.ts";
import { wholeUnits } from "./quantity.ts";
import { rs } from "./sample-distributor.fixture.ts";
import type { StockDocument } from "./stock-movements.ts";
import { itemLine, postedInvoice, postedStock, postedVoucher, testMasters } from "./testing.ts";
import type { Voucher } from "./voucher-lifecycle.ts";

const april = (day: string) => dateOnly(`2026-04-${day}`);
const line = (itemId: string, units: number, price: string, over: Partial<ItemLineInput> = {}) =>
  itemLine(itemId, units, rs(price), over);
const syrup = { batchId: "syrup-s1" };

const vouchers: Voucher[] = [
  postedVoucher("receipt", april("01"), [
    { ledgerId: "bank", side: "Dr", amount: rs("5,00,000") },
    { ledgerId: "capital", side: "Cr", amount: rs("5,00,000") },
  ]),
  postedInvoice({
    type: "purchase",
    date: april("02"),
    billRef: "SUP/1",
    items: [
      line("soap", 100, "50"),
      line("soap", 100, "50", { godownId: "north" }),
      line("syrup", 60, "40", syrup),
      line("rice", 100, "30"),
    ],
  }),
  postedInvoice({
    type: "purchase",
    date: april("06"),
    billRef: "SUP/2",
    items: [line("soap", 100, "56"), line("rice", 50, "33")],
  }),
  postedInvoice({
    type: "sales",
    date: april("08"),
    billRef: "S/1",
    items: [line("soap", 120, "80"), line("syrup", 20, "60", syrup), line("rice", 110, "40")],
  }),
  postedInvoice({ type: "creditNote", date: april("12"), items: [line("soap", 10, "80")] }),
  postedInvoice({ type: "debitNote", date: april("15"), items: [line("soap", 20, "56")] }),
];

export const sampleStockDocuments: readonly StockDocument[] = [
  ...vouchers,
  postedStock({
    type: "stockJournal",
    date: april("05"),
    transfers: [
      {
        lineId: "t",
        itemId: "soap",
        fromGodownId: "north",
        toGodownId: "main",
        quantity: wholeUnits(40),
      },
    ],
    adjustments: [],
  }),
  postedStock({
    type: "physicalStock",
    date: april("20"),
    counts: [
      {
        lineId: "c",
        itemId: "soap",
        godownId: "main",
        counted: wholeUnits(108),
        booked: wholeUnits(110),
      },
    ],
  }),
];

export const sampleStockBooks: Books = { ...testMasters, vouchers };
