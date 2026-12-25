import {
  assembleMasters,
  type Company,
  type CompanyMasters,
  type DateOnly,
  type MasterChange,
  newCompanyMasters,
  type Paise,
  type Quantity,
  type Rate,
} from "@distro/core";
import { describe, expect, it } from "vitest";
import {
  changeRow,
  emptyItemDraft,
  type ItemDraft,
  type ItemRow,
  itemDraftFrom,
  prepareItems,
} from "./item-draft.ts";
import { changeMoneyRow, emptyMoneyDraft, prepareMoney } from "./money-draft.ts";

const day = "2026-06-10" as DateOnly;
const company = (billWise: boolean): Company => ({
  id: "co",
  legalName: "Made Up Distributor",
  registrationType: "unregistered",
  stateCode: "27",
  booksBeginOn: "2026-04-01" as DateOnly,
  baseCurrency: "INR",
  features: { billWise, multipleGodowns: true, batches: true },
  roundInvoiceTotals: false,
});
let n = 0;
const start = newCompanyMasters(company(true), { next: () => `m${++n}` });
const idOf = (kind: MasterChange["kind"], name: string): string =>
  start.find((c) => c.kind === kind && "name" in c.data && c.data.name === name)?.data.id ?? "";
const pcs = idOf("unit", "Pcs");
const cash = idOf("ledger", "Cash");
const sales = idOf("ledger", "Sales");
const changes = [
  ...start,
  {
    kind: "ledger",
    data: {
      id: "shop",
      name: "Shop",
      groupId: idOf("group", "Sundry Debtors"),
      billWise: true,
      party: { registrationType: "unregistered", stateCode: "27" },
    },
  },
  {
    kind: "ledger",
    data: {
      id: "freight",
      name: "Freight",
      groupId: idOf("group", "Indirect Incomes"),
      billWise: false,
    },
  },
  {
    kind: "item",
    data: {
      id: "soap",
      name: "Soap",
      baseUnitId: pcs,
      taxRates: [{ from: day, taxability: "taxable", rateBp: 1800 }],
      standardPrice: 800_000,
      tracksBatches: false,
      tracksExpiry: false,
      valuation: "average",
    },
  },
] as MasterChange[];
const masters = (billWise = true): CompanyMasters =>
  assembleMasters(
    company(billWise),
    changes.map((c) => ({ ...c, version: 1 })),
  );

const edit = (draft: ItemDraft, ...edits: Partial<ItemRow>[]): ItemDraft =>
  edits.reduce((d, e) => changeRow(d, d.rows[0]?.lineId ?? "", e, masters()), draft);
const sale = (...edits: Partial<ItemRow>[]): ItemDraft =>
  edit({ ...emptyItemDraft("sales", day, sales), partyLedgerId: "shop" }, ...edits);
const ten = 10_000 as Quantity;

describe("a line's price and discount", () => {
  it("are suggested, but never replace what the user typed", () => {
    const suggested = sale({ itemId: "soap" }, { quantity: ten });
    expect(suggested.rows[0]).toMatchObject({ rate: 800_000 });
    const discounted = edit(suggested, { discountBp: 500 }, { godownId: "x" }, { batchId: "y" });
    expect(discounted.rows[0]).toMatchObject({ discountBp: 500, godownId: "x" });
    const more = edit(discounted, { quantity: 20_000 as Quantity });
    expect(more.rows[0]).toMatchObject({ rate: 800_000, discountBp: 500 });
    const priced = edit(more, { rate: 700_000 as Rate }, { quantity: ten });
    expect(priced.rows[0]).toMatchObject({ rate: 700_000, discountBp: 500 });
  });
});

describe("altering an invoice", () => {
  const input = {
    type: "sales",
    date: day,
    partyLedgerId: "shop",
    tradingLedgerId: sales,
    items: [
      {
        lineId: "1",
        itemId: "soap",
        unitId: pcs,
        godownId: idOf("godown", "Main Location"),
        quantity: ten,
        rate: 1_000_000,
      },
    ],
    charges: [
      { ledgerId: "freight", amount: 5_000, tax: { taxability: "nilRated", rateBp: 0, cessBp: 0 } },
    ],
    deliveredToThirdParty: true,
    billRef: "Their own name",
    bills: [
      { kind: "against", ref: "Advance", amount: 40_000 },
      { kind: "new", ref: "Rest", amount: 65_000 },
    ],
  };
  const saved = {
    type: "sales",
    id: "d",
    number: "S/1",
    date: day,
    lines: [],
    invoice: { input },
  } as never;
  const contentOf = (draft: ItemDraft | undefined) => {
    if (!draft) throw new Error("No draft");
    const { problems, input: result } = prepareItems(draft, masters());
    expect(problems).toEqual([]);
    return result?.content;
  };

  it("keeps what the form has no field for", () => {
    const draft = itemDraftFrom(saved, "sales");
    expect(contentOf(draft)).toMatchObject({
      deliveredToThirdParty: true,
      billRef: "Their own name",
      bills: input.bills,
      charges: input.charges,
    });
  });

  it("puts a changed total on the last bill, and starts afresh for another party", () => {
    const draft = itemDraftFrom(saved, "sales") as ItemDraft;
    const dearer = edit(draft, { rate: 1_100_000 as Rate });
    expect(contentOf(dearer)).toMatchObject({
      bills: [input.bills[0], { kind: "new", ref: "Rest", amount: 75_000 }],
    });
    const { kept } = draft;
    if (!kept) throw new Error("Nothing kept");
    const moved = contentOf({ ...draft, kept: { ...kept, partyLedgerId: "someone else" } });
    expect(moved).not.toHaveProperty("bills");
    expect(moved).not.toHaveProperty("billRef");
  });
});

describe("a receipt", () => {
  const received = () => {
    const draft = emptyMoneyDraft("receipt", day, cash);
    const row = draft.rows[0]?.key ?? "";
    return changeMoneyRow(draft, row, { ledgerId: "shop", amount: 10_000 as Paise });
  };

  it("says how bills are settled only where the company tracks bills", () => {
    const linesIn = (billWise: boolean) => {
      const { problems, input: result } = prepareMoney(received(), masters(billWise), new Map());
      expect(problems).toEqual([]);
      return JSON.stringify(result?.content);
    };
    expect(linesIn(true)).toContain('"bills":[{"kind":"onAccount"');
    expect(linesIn(false)).not.toContain("bills");
  });
});
