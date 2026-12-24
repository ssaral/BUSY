import type { AnyDocument, DocumentInput } from "@distro/api";
import { day } from "@distro/api/testing";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { field, lookup, type Running, showBooks, startBooks, typeInto } from "./testing.tsx";

let running: Running;
const id = () => crypto.randomUUID();
const extra = { shop: id(), medicine: id(), bank: id(), freight: id(), old: id() };
const post = async (input: DocumentInput) => {
  const saved = await running.books.company.post(id(), input, id()).catch((error) => {
    throw new Error(`${JSON.stringify(input.content).slice(0, 80)}: ${JSON.stringify(error)}`);
  });
  return saved.document;
};

beforeAll(async () => {
  running = await startBooks();
  const { company, ids } = running.books;
  const save = (kind: string, data: object) =>
    company.saveMaster({ kind, data } as never, undefined, id());
  const { records } = await company.masters();
  const group = (name: string) =>
    records.find((r) => r.kind === "group" && r.data.name === name)?.data.id;
  await save("godown", {
    id: extra.shop,
    name: "Shop",
    parentId: null,
    isDefault: false,
    thirdParty: false,
  });
  await save("ledger", {
    id: extra.bank,
    name: "Example Bank",
    groupId: group("Bank Accounts"),
    billWise: false,
  });
  await save("ledger", {
    id: extra.freight,
    name: "Freight Outward",
    groupId: group("Indirect Expenses"),
    billWise: false,
  });
  await save("item", {
    id: extra.medicine,
    name: "Tablets",
    baseUnitId: ids.pcs,
    hsn: "3004",
    taxRates: [{ from: day("2026-04-01"), taxability: "taxable", rateBp: 500 }],
    tracksBatches: true,
    tracksExpiry: true,
    valuation: "fifo",
  });
  await save("batch", {
    id: extra.old,
    itemId: extra.medicine,
    number: "OLD1",
    expiresOn: day("2026-09-30"),
  });
});
afterAll(() => running.api.close());
afterEach(cleanup);

describe("every kind of document", () => {
  const cases = (): [string, DocumentInput][] => {
    const { customer, supplier, soap, pcs, main, sales, purchase, cash } = running.books.ids;
    const goods = (quantity: number, rate: number, more: object = {}) => ({
      lineId: id(),
      itemId: soap,
      unitId: pcs,
      godownId: main,
      quantity: quantity * 1000,
      rate: Math.round(rate * 10_000),
      ...more,
    });
    const invoice = (type: string, date: string, items: object[], more: object = {}) => {
      const out = type === "sales" || type === "creditNote";
      return {
        form: "invoice",
        content: {
          type,
          date: day(date),
          partyLedgerId: out ? customer : supplier,
          tradingLedgerId: out ? sales : purchase,
          items,
          ...more,
        },
      } as unknown as DocumentInput;
    };
    const voucher = (type: string, lines: object[], more: object = {}) =>
      ({
        form: "voucher",
        content: { type, date: day("2026-06-20"), lines, ...more },
      }) as unknown as DocumentInput;
    const tablets = { itemId: extra.medicine, batchId: extra.old };
    return [
      [
        "purchase",
        invoice("purchase", "2026-06-01", [goods(500, 50), goods(40, 12.3456, tablets)], {
          reference: "SF/1",
          referenceDate: day("2026-05-30"),
        }),
      ],
      [
        "sales",
        invoice(
          "sales",
          "2026-06-02",
          [goods(10, 80, { discountBp: 250 }), goods(5, 20, { ...tablets, godownId: main })],
          { narration: "Urgent", deliveryAddress: "Back gate" },
        ),
      ],
      [
        "creditNote",
        invoice("creditNote", "2026-06-05", [goods(1, 80)], {
          reference: "S/26-27/0001",
          referenceDate: day("2026-06-02"),
        }),
      ],
      [
        "debitNote",
        invoice("debitNote", "2026-06-05", [goods(2, 50)], {
          reference: "SF/1",
          referenceDate: day("2026-05-30"),
        }),
      ],
      [
        "salesOrder",
        {
          form: "order",
          content: {
            type: "salesOrder",
            date: day("2026-06-06"),
            partyLedgerId: customer,
            lines: [goods(3, 80)],
          },
        } as unknown as DocumentInput,
      ],
      [
        "purchaseOrder",
        {
          form: "order",
          content: {
            type: "purchaseOrder",
            date: day("2026-06-06"),
            partyLedgerId: supplier,
            lines: [goods(30, 50)],
          },
        } as unknown as DocumentInput,
      ],
      [
        "deliveryNote",
        {
          form: "stock",
          content: {
            type: "deliveryNote",
            date: day("2026-06-07"),
            partyLedgerId: customer,
            items: [goods(4, 80)],
          },
        } as unknown as DocumentInput,
      ],
      [
        "receiptNote",
        {
          form: "stock",
          content: {
            type: "receiptNote",
            date: day("2026-06-07"),
            partyLedgerId: supplier,
            items: [goods(6, 50)],
          },
        } as unknown as DocumentInput,
      ],
      [
        "receipt",
        voucher(
          "receipt",
          [
            { ledgerId: extra.bank, side: "Dr", amount: 50_000 },
            {
              ledgerId: customer,
              side: "Cr",
              amount: 50_000,
              bills: [
                { kind: "against", ref: "S/26-27/0001", amount: 40_000 },
                { kind: "onAccount", amount: 10_000 },
              ],
            },
          ],
          { reference: "UPI 1", partyLedgerId: customer },
        ),
      ],
      [
        "payment",
        voucher("payment", [
          { ledgerId: extra.freight, side: "Dr", amount: 20_000 },
          { ledgerId: cash, side: "Cr", amount: 20_000 },
        ]),
      ],
      [
        "contra",
        voucher("contra", [
          { ledgerId: extra.bank, side: "Dr", amount: 5_000 },
          { ledgerId: cash, side: "Cr", amount: 5_000 },
        ]),
      ],
      [
        "journal",
        voucher(
          "journal",
          [
            { ledgerId: extra.freight, side: "Dr", amount: 7_000 },
            {
              ledgerId: supplier,
              side: "Cr",
              amount: 7_000,
              bills: [{ kind: "new", ref: "FR/1", amount: 7_000 }],
            },
          ],
          { partyLedgerId: supplier },
        ),
      ],
      [
        "stockJournal",
        {
          form: "stock",
          content: {
            type: "stockJournal",
            date: day("2026-06-21"),
            transfers: [
              {
                lineId: id(),
                itemId: soap,
                fromGodownId: main,
                toGodownId: extra.shop,
                quantity: 25_000,
              },
            ],
            adjustments: [
              {
                lineId: id(),
                itemId: soap,
                godownId: main,
                direction: "in",
                quantity: 1000,
                rate: 400_000,
              },
            ],
          },
        } as unknown as DocumentInput,
      ],
      [
        "physicalStock",
        {
          form: "stock",
          content: {
            type: "physicalStock",
            date: day("2026-06-22"),
            counts: [{ lineId: id(), itemId: soap, godownId: extra.shop, counted: 24_000 }],
          },
        } as unknown as DocumentInput,
      ],
    ];
  };
  /** What the document says, without what a new version always changes. */
  const said = (d: AnyDocument) => {
    const {
      version: _,
      made: __,
      status: ___,
      reason: ____,
      ...rest
    } = d as unknown as Record<string, unknown>;
    return JSON.parse(JSON.stringify(rest));
  };

  it("is unchanged after altering it without changing anything", async () => {
    for (const [type, input] of cases()) {
      const before = await post(input);
      const user = showBooks(running, `/document/${before.id}/alter`);
      await screen.findByRole("heading", {
        name: `Alter ${(await screen.findByRole("form")).getAttribute("aria-label")} ${before.number}`,
      });
      await waitFor(() => expect(document.activeElement?.tagName).toBe("INPUT"));
      await user.keyboard("{Control>}a{/Control}");
      await screen.findByText(/^Version 2/).catch(() => {
        throw new Error(`${type}: ${screen.queryByRole("alert")?.textContent ?? "not saved"}`);
      });
      const [after] = await running.books.company.document(before.id);
      expect(after && said(after), type).toEqual(said(before));
      cleanup();
    }
  }, 60_000);

  it("shows its own figures on its page", async () => {
    const [purchase] = await running.books.company.documents({ types: ["purchase"], limit: 1 });
    showBooks(running, `/document/${purchase?.id}`);
    const [items, entries] = await screen.findAllByRole("table");
    expect(within(items as HTMLElement).getByText("OLD1")).toBeTruthy();
    expect(within(entries as HTMLElement).getByText("Soap Factory")).toBeTruthy();
  });
});

describe("batches", () => {
  it("can be made while buying, and the invoice asks for one", async () => {
    const user = showBooks(running, "/new/purchase");
    await typeInto(user, field("Date"), "1-7-26{Enter}");
    await typeInto(user, lookup("Supplier"), "soap{Enter}");
    await typeInto(user, field("Supplier's bill number"), "SF/2{Enter}");
    await typeInto(user, field("Supplier's bill date"), "{Enter}");
    await typeInto(user, lookup("Item, line 1"), "tab{Enter}");
    await typeInto(user, field("Quantity, line 1"), "12{Enter}");
    await typeInto(user, field("Rate, line 1"), "10{Enter}{Enter}{Enter}");
    await typeInto(user, lookup("Batch, line 1"), "NEW9{Enter}");
    await screen.findByRole("dialog", { name: "Create Batch" });
    await user.type(await field("Expires on"), "31-12-27{Control>}a{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect((await lookup("Batch, line 1")).value).toBe("NEW9"));
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByText(/^Purchase P\/26-27\/\d+ of 01-07-2026 saved/);
  });
});
