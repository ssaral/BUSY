/**
 * What must appear on a printed tax invoice, bill of supply, credit or debit note and delivery
 * challan. Implements GST-INV-02, GST-INV-04 and GST-INV-05 (docs/compliance/gst.md): CGST Rules
 * 46, 46A, 48, 49, 53(1A) and 55. NEEDS CA REVIEW. Drawing the page is the app's job.
 */
import { amountInWords } from "./amount-in-words.ts";
import type { DateOnly } from "./dates.ts";
import {
  calculateGst,
  type GstResult,
  placeOfSupply,
  supplyRoute,
  type TaxAmounts,
  totalTax,
} from "./gst.ts";
import { gstState } from "./gst-states.ts";
import type { InvoiceContent } from "./invoice.ts";
import { type ItemLineInput, type LineTax, lineValue } from "./item-lines.ts";
import { isRegistered, type Ledger } from "./ledgers.ts";
import type { Masters } from "./masters.ts";
import { add, type Paise, paise, ZERO } from "./money.ts";
import type { Quantity, Rate } from "./quantity.ts";
import { taxRateOn } from "./stock-items.ts";
import type { NoteContent } from "./stock-vouchers.ts";
import type { DocumentState } from "./voucher-lifecycle.ts";

export interface PrintedParty {
  readonly name: string;
  readonly address?: string;
  readonly gstin?: string;
  /** Such as "Maharashtra (27)". */
  readonly state: string;
  readonly phone?: string;
  readonly email?: string;
}

export interface PrintedLine {
  readonly description: string;
  readonly batch?: string;
  readonly hsn?: string;
  readonly quantity?: Quantity;
  readonly unit?: string;
  readonly rate?: Rate;
  readonly discountBp?: number;
  readonly taxableValue: Paise;
  readonly tax: LineTax;
  readonly taxAmounts: TaxAmounts;
}

/** A field the rules ask for that this document lacks. */
export type MissingField =
  | "supplierAddress"
  | "recipientAddress"
  | "hsn"
  | "originalInvoice"
  | "deliveryAddress";

export interface PrintedDocument {
  readonly title:
    | "Tax Invoice"
    | "Bill of Supply"
    | "Invoice-cum-Bill of Supply"
    | "Credit Note"
    | "Debit Note"
    | "Delivery Challan";
  /** How the three copies are marked. */
  readonly copies: readonly string[];
  readonly declarations: readonly string[];
  readonly number: string;
  readonly date: DateOnly;
  readonly cancelled: boolean;
  readonly original?: { readonly number: string; readonly date?: DateOnly };
  readonly supplier: PrintedParty;
  readonly recipient: PrintedParty;
  readonly deliveryAddress?: string;
  readonly placeOfSupply: string;
  readonly reverseCharge: boolean;
  readonly interState: boolean;
  /** The state half of the tax is called UTGST in some union territories. */
  readonly stateTaxName: "SGST" | "UTGST";
  readonly lines: readonly PrintedLine[];
  readonly gst: GstResult;
  readonly roundOff: Paise;
  readonly total: Paise;
  readonly totalInWords: string;
  readonly narration?: string;
  readonly terms?: string;
  readonly logo?: string;
  readonly missing: readonly MissingField[];
}

const INVOICE_COPIES = [
  "ORIGINAL FOR RECIPIENT",
  "DUPLICATE FOR TRANSPORTER",
  "TRIPLICATE FOR SUPPLIER",
];
const CHALLAN_COPIES = [
  "ORIGINAL FOR CONSIGNEE",
  "DUPLICATE FOR TRANSPORTER",
  "TRIPLICATE FOR CONSIGNER",
];
const COMPOSITION = "Composition taxable person, not eligible to collect tax on supplies";
const SEZ_WITH_TAX =
  "SUPPLY MEANT FOR EXPORT/SUPPLY TO SEZ UNIT OR SEZ DEVELOPER FOR AUTHORISED OPERATIONS ON PAYMENT OF INTEGRATED TAX";
/** Rule 46(e): from this value, an unregistered buyer's address is mandatory. */
const ADDRESS_NEEDED_FROM = paise(50_000_00);

const stateLabel = (code: string): string => `${gstState(code)?.name ?? "Unknown state"} (${code})`;

const optional = <K extends string, V>(key: K, value: V | undefined) =>
  (value === undefined ? {} : { [key]: value }) as { readonly [k in K]?: V };

function partyOf(ledger: Ledger): PrintedParty {
  const { party } = ledger;
  return {
    name: ledger.name,
    state: party ? stateLabel(party.stateCode) : "",
    ...optional("address", [party?.address, party?.pincode].filter(Boolean).join(" ") || undefined),
    ...optional("gstin", party?.gstin),
    ...optional("phone", party?.phone),
    ...optional("email", party?.email),
  };
}

type Printable = (InvoiceContent | NoteContent) & Pick<DocumentState, "number" | "status">;

const TITLES = {
  creditNote: "Credit Note",
  debitNote: "Debit Note",
  deliveryNote: "Delivery Challan",
} as const;

function titleOf(
  document: Printable,
  taxes: readonly LineTax[],
  masters: Masters,
  buyer: Ledger,
): PrintedDocument["title"] {
  if (document.type in TITLES) return TITLES[document.type as keyof typeof TITLES];
  const taxable = taxes.filter((t) => t.taxability === "taxable").length;
  if (masters.company.registrationType !== "regular" || taxable === 0) return "Bill of Supply";
  const registered = buyer.party !== undefined && isRegistered(buyer.party.registrationType);
  return taxable < taxes.length && !registered ? "Invoice-cum-Bill of Supply" : "Tax Invoice";
}

function challanFigures(note: NoteContent, buyer: Ledger, masters: Masters) {
  const { company } = masters;
  const taxes = note.items.map((line): LineTax => {
    const item = masters.items.get(line.itemId);
    return line.tax ?? (item && taxRateOn(item, note.date)) ?? { taxability: "nonGst", rateBp: 0 };
  });
  const place = placeOfSupply({
    supplierStateCode: company.stateCode,
    ...optional("buyer", buyer.party),
  });
  const route = supplyRoute({
    supplierStateCode: company.stateCode,
    placeOfSupply: place,
    involvesSez: buyer.party?.registrationType === "sez",
  });
  const values = note.items.map(lineValue);
  const gst = calculateGst(
    note.items.map((_, i) => ({ taxableValue: values[i] ?? ZERO, ...(taxes[i] as LineTax) })),
    { route, supplierRegistration: company.registrationType },
  );
  return {
    taxes,
    place,
    route,
    gst,
    total: add(gst.taxableValue, totalTax(gst.charged)),
    roundOff: ZERO,
  };
}

/** Works out everything a printed document shows. Undefined for documents we do not issue. */
export function printedDocument(
  document: Printable,
  masters: Masters,
): PrintedDocument | undefined {
  const { company } = masters;
  const buyer = masters.ledgers.get(document.partyLedgerId);
  if (!buyer || document.type === "purchase" || document.type === "receiptNote") return undefined;

  const challan = document.type === "deliveryNote";
  const invoice = "invoice" in document ? document.invoice : undefined;
  const note = document as NoteContent;
  const charges = invoice?.input.charges ?? [];
  const figures = invoice
    ? {
        taxes: [...invoice.items.map((l) => l.tax), ...charges.map((c) => c.tax)],
        place: invoice.placeOfSupply,
        route: invoice.route,
        gst: invoice.gst,
        total: invoice.total,
        roundOff: invoice.roundOff,
      }
    : challanFigures(note, buyer, masters);
  const { gst, taxes, total } = figures;
  const items: readonly ItemLineInput[] = invoice ? invoice.items : note.items;
  const taxOf = (i: number) => taxes[i] ?? { taxability: "nonGst" as const, rateBp: 0 };
  const noTax: TaxAmounts = { cgst: ZERO, sgst: ZERO, igst: ZERO, cess: ZERO };

  const lines: PrintedLine[] = items.map((line, i) => {
    const item = masters.items.get(line.itemId);
    return {
      description: item?.name ?? "",
      quantity: line.quantity,
      unit: masters.units.get(line.unitId)?.name ?? "",
      rate: line.rate,
      taxableValue: lineValue(line),
      tax: taxOf(i),
      taxAmounts: gst.lines[i] ?? noTax,
      ...optional(
        "batch",
        line.batchId === undefined ? undefined : masters.batches.get(line.batchId)?.number,
      ),
      ...optional("hsn", invoice?.items[i]?.hsn ?? item?.hsn),
      ...optional("discountBp", line.discountBp || undefined),
    };
  });
  charges.forEach((charge, i) => {
    lines.push({
      description: masters.ledgers.get(charge.ledgerId)?.name ?? "",
      taxableValue: charge.amount,
      tax: charge.tax,
      taxAmounts: gst.lines[items.length + i] ?? noTax,
    });
  });

  const registered = buyer.party !== undefined && isRegistered(buyer.party.registrationType);
  const returning = document.type === "creditNote" || document.type === "debitNote";
  const elsewhere =
    invoice?.input.deliveryStateCode !== undefined &&
    invoice.input.deliveryStateCode !== buyer.party?.stateCode;
  const addressNeeded = registered || returning || gst.taxableValue >= ADDRESS_NEEDED_FROM;
  const missing: MissingField[] = [];
  if (!company.address) missing.push("supplierAddress");
  if (addressNeeded && !buyer.party?.address) missing.push("recipientAddress");
  if (items.some((l) => !masters.items.get(l.itemId)?.hsn)) missing.push("hsn");
  if (returning && !document.reference) missing.push("originalInvoice");
  if (elsewhere && !invoice?.input.deliveryAddress) missing.push("deliveryAddress");

  const declarations: string[] = [];
  if (company.registrationType === "composition") declarations.push(COMPOSITION);
  if (
    document.type === "sales" &&
    buyer.party?.registrationType === "sez" &&
    gst.charged.igst > 0
  ) {
    declarations.push(SEZ_WITH_TAX);
  }

  return {
    title: titleOf(document, taxes, masters, buyer),
    copies: challan ? CHALLAN_COPIES : INVOICE_COPIES,
    declarations,
    number: document.number ?? "",
    date: document.date,
    cancelled: document.status === "cancelled",
    ...optional(
      "original",
      returning && document.reference
        ? { number: document.reference, ...optional("date", invoice?.input.referenceDate) }
        : undefined,
    ),
    supplier: {
      name: company.tradeName ?? company.legalName,
      state: stateLabel(company.stateCode),
      ...optional("address", company.address),
      ...optional("gstin", company.gstin),
      ...optional("phone", company.phone),
      ...optional("email", company.email),
    },
    recipient: partyOf(buyer),
    ...optional("deliveryAddress", invoice?.input.deliveryAddress),
    placeOfSupply: stateLabel(figures.place),
    reverseCharge: invoice?.input.reverseCharge ?? false,
    interState: figures.route === "interState",
    stateTaxName: gstState(company.stateCode)?.utgst ? "UTGST" : "SGST",
    lines,
    gst,
    roundOff: figures.roundOff,
    total,
    totalInWords: amountInWords(total),
    ...optional("narration", document.narration),
    ...optional("terms", company.invoiceTerms),
    ...optional("logo", company.logo),
    missing,
  };
}
