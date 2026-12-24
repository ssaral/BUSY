import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import type { InvoiceContent, InvoiceInput } from "./invoice.ts";
import type { Ledger } from "./ledgers.ts";
import type { Masters } from "./masters.ts";
import { printedDocument } from "./printed-document.ts";
import { itemLine, postedInvoice, postedStock, testMasters } from "./testing.ts";

const party = (over: Partial<NonNullable<Ledger["party"]>>, name = "Buyer"): Ledger => ({
  id: "customer",
  name,
  groupId: testMasters.ledgers.get("customer")?.groupId ?? "",
  billWise: true,
  party: {
    registrationType: "regular",
    stateCode: "27",
    gstin: "27AAAAA0000A1Z2",
    address: "1 Market Road",
    ...over,
  },
});
const withBuyer = (buyer: Ledger, company: Partial<Masters["company"]> = {}): Masters => ({
  ...testMasters,
  company: { ...testMasters.company, address: "5 Godown Lane", ...company },
  ledgers: new Map([...testMasters.ledgers, ["customer", buyer]]),
});
const soap = (units = 10) => itemLine("soap", units, 10_000);
const invoice = (
  items: InvoiceInput["items"],
  over: Partial<InvoiceInput> = {},
  masters = withBuyer(party({})),
) => {
  const input: InvoiceInput = {
    type: "sales",
    date: dateOnly("2026-06-10"),
    partyLedgerId: "customer",
    tradingLedgerId: over.type === "debitNote" ? "purchase" : "sales",
    items,
    billRef: "x",
    ...over,
  };
  const document = postedInvoice(input, masters) as InvoiceContent & {
    number: string;
    status: "posted";
  };
  const printed = printedDocument(document, masters);
  if (!printed) throw new Error("Nothing to print");
  return printed;
};

describe("GST-INV-02: a tax invoice", () => {
  it("shows everything Rule 46 asks for", () => {
    const printed = invoice([soap()]);
    expect(printed).toMatchObject({
      title: "Tax Invoice",
      supplier: {
        name: "Sample Distributor Pvt Ltd",
        address: "5 Godown Lane",
        gstin: "27AAAAA0000A1Z2",
        state: "Maharashtra (27)",
      },
      recipient: { name: "Buyer", address: "1 Market Road", gstin: "27AAAAA0000A1Z2" },
      placeOfSupply: "Maharashtra (27)",
      reverseCharge: false,
      interState: false,
      lines: [
        {
          description: "soap",
          hsn: "3401",
          unit: "Pcs",
          quantity: 10_000,
          taxableValue: 100_000,
          taxAmounts: { cgst: 9_000, sgst: 9_000 },
        },
      ],
      total: 118_000,
      totalInWords: "Rupees One Thousand One Hundred Eighty Only",
      missing: [],
    });
    expect(printed.copies).toEqual([
      "ORIGINAL FOR RECIPIENT",
      "DUPLICATE FOR TRANSPORTER",
      "TRIPLICATE FOR SUPPLIER",
    ]);
  });

  it("asks an unregistered buyer's address from fifty thousand rupees", () => {
    const {
      gstin: _,
      address: __,
      ...unknown
    } = party({ registrationType: "consumer" }).party ?? {
      stateCode: "27",
      registrationType: "consumer",
    };
    const masters = withBuyer({ ...party({}), party: unknown });
    expect(invoice([soap(499)], {}, masters).missing).toEqual([]);
    expect(invoice([soap(500)], {}, masters).missing).toEqual(["recipientAddress"]);
  });

  it("carries the endorsement for an SEZ unit", () => {
    const { declarations, interState } = invoice(
      [soap()],
      {},
      withBuyer(party({ registrationType: "sez" })),
    );
    expect(interState).toBe(true);
    expect(declarations).toEqual([expect.stringContaining("ON PAYMENT OF INTEGRATED TAX")]);
  });

  it("says when goods go to another state without an address", () => {
    expect(invoice([soap()], { deliveryStateCode: "29" }).missing).toEqual(["deliveryAddress"]);
    expect(
      invoice([soap()], { deliveryStateCode: "29", deliveryAddress: "9 Ring Road" }).missing,
    ).toEqual([]);
  });
});

describe("GST-INV-04: bills of supply", () => {
  const rice = itemLine("rice", 5, 6_000);
  it("are used for exempt goods, and combined for an unregistered buyer", () => {
    expect(invoice([rice]).title).toBe("Bill of Supply");
    expect(invoice([rice, soap()]).title).toBe("Tax Invoice");
    const { gstin: _, ...details } = party({ registrationType: "consumer" }).party ?? {
      stateCode: "27",
      registrationType: "consumer",
    };
    expect(invoice([rice, soap()], {}, withBuyer({ ...party({}), party: details })).title).toBe(
      "Invoice-cum-Bill of Supply",
    );
  });

  it("carry the composition declaration and no tax", () => {
    const printed = invoice(
      [soap()],
      {},
      withBuyer(party({}), { registrationType: "composition" }),
    );
    expect(printed).toMatchObject({ title: "Bill of Supply", total: 100_000 });
    expect(printed.declarations).toEqual([
      "Composition taxable person, not eligible to collect tax on supplies",
    ]);
  });
});

describe("GST-INV-05: other documents", () => {
  it("name the original invoice on a credit note", () => {
    const original = { reference: "S/26-27/0001", referenceDate: dateOnly("2026-06-01") };
    expect(invoice([soap()], { type: "creditNote", ...original })).toMatchObject({
      title: "Credit Note",
      original: { number: "S/26-27/0001", date: "2026-06-01" },
      missing: [],
    });
    expect(invoice([soap()], { type: "creditNote" }).missing).toEqual(["originalInvoice"]);
  });

  it("work out tax on a delivery challan", () => {
    const note = postedStock({
      type: "deliveryNote",
      date: dateOnly("2026-06-10"),
      partyLedgerId: "customer",
      items: [soap()],
    });
    const printed = printedDocument(
      note,
      withBuyer(party({ stateCode: "29", gstin: "29AAAAA0000A1ZY" })),
    );
    expect(printed).toMatchObject({
      title: "Delivery Challan",
      interState: true,
      total: 118_000,
      gst: { charged: { igst: 18_000 } },
    });
    expect(printed?.copies[0]).toBe("ORIGINAL FOR CONSIGNEE");
  });

  it("does not print a supplier's bill as ours", () => {
    const bill = postedInvoice({
      type: "purchase",
      date: dateOnly("2026-06-10"),
      partyLedgerId: "supplier",
      tradingLedgerId: "purchase",
      items: [soap()],
      billRef: "x",
    });
    expect(
      printedDocument(bill as InvoiceContent & { number: string; status: "posted" }, testMasters),
    ).toBeUndefined();
  });
});
