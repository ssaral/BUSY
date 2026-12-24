/**
 * Invoices and notes with item lines. The user enters items; everything else on the voucher is
 * derived here, so accounts and stock cannot disagree (docs/RULES.md R6, docs/ENGINE.md).
 */
import type { BillAllocation } from "./bills.ts";
import type { DateOnly } from "./dates.ts";
import {
  calculateGst,
  type GstResult,
  placeOfSupply,
  roundToRupee,
  type SupplyRoute,
  supplyRoute,
  type TaxAmounts,
  totalTax,
} from "./gst.ts";
import { gstState } from "./gst-states.ts";
import {
  checkItemLines,
  type ItemLineError,
  type ItemLineInput,
  type LineTax,
  lineValue,
} from "./item-lines.ts";
import type { Ledger, TaxComponent } from "./ledgers.ts";
import type { Masters } from "./masters.ts";
import { abs, add, type Paise, subtract, sum, ZERO } from "./money.ts";
import type { Quantity } from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";
import { taxRateOn, toBaseQuantity } from "./stock-items.ts";
import {
  type InvoiceType,
  oppositeSide,
  PARTY_SIDE,
  type VoucherContent,
  type VoucherError,
  type VoucherLine,
  validateVoucher,
} from "./voucher.ts";
import type { Side } from "./voucher-balance.ts";

/** An extra amount on the invoice, such as freight or packing. */
export interface ChargeInput {
  readonly ledgerId: string;
  readonly amount: Paise;
  readonly tax: LineTax;
}

/** What the user enters. `buildInvoice` turns it into a complete voucher. */
export interface InvoiceInput {
  readonly type: InvoiceType;
  readonly date: DateOnly;
  readonly partyLedgerId: string;
  /** The sales or purchase ledger that item values go to. */
  readonly tradingLedgerId: string;
  readonly items: readonly ItemLineInput[];
  readonly charges?: readonly ChargeInput[];
  readonly reference?: string;
  readonly referenceDate?: DateOnly;
  readonly narration?: string;
  readonly reverseCharge?: boolean;
  /** Where the goods are delivered, when not at the buyer's own state. */
  readonly deliveryStateCode?: string;
  /** Printed on the invoice when goods go somewhere other than the buyer's address. */
  readonly deliveryAddress?: string;
  /** Goods go to someone else on the buyer's instruction ("bill to, ship to"). */
  readonly deliveredToThirdParty?: boolean;
  /** Total on the supplier's own bill. The small difference goes to round-off. */
  readonly billTotal?: Paise;
  /** Bill matching for the party line. When left out, `billRef` raises one new bill. */
  readonly bills?: readonly BillAllocation[];
  /** Name of the new bill: our invoice number, or the supplier's. */
  readonly billRef?: string;
}

/** One item line with everything worked out. */
export interface ComputedItemLine extends ItemLineInput {
  readonly tax: LineTax;
  readonly hsn?: string;
  readonly baseQuantity: Quantity;
  readonly taxableValue: Paise;
  readonly taxAmounts: TaxAmounts;
}

export interface InvoiceDetails {
  readonly input: InvoiceInput;
  readonly items: readonly ComputedItemLine[];
  readonly gst: GstResult;
  readonly placeOfSupply: string;
  readonly route: SupplyRoute;
  readonly roundOff: Paise;
  /** What the party pays or is credited. */
  readonly total: Paise;
}

export interface InvoiceContent extends VoucherContent {
  readonly type: InvoiceType;
  readonly partyLedgerId: string;
  readonly invoice: InvoiceDetails;
}

export type PostingLedger = TaxComponent | "ROUND_OFF";

export type InvoiceError =
  | VoucherError
  | ItemLineError
  | { readonly code: "INVOICE_EMPTY" }
  | { readonly code: "PARTY_NOT_FOUND"; readonly ledgerId: string }
  | { readonly code: "NO_TAX_RATE"; readonly itemIndex: number; readonly date: DateOnly }
  | { readonly code: "CHARGE_INVALID"; readonly chargeIndex: number }
  | { readonly code: "UNKNOWN_STATE"; readonly stateCode: string }
  | {
      readonly code: "POSTING_LEDGER_MISSING";
      readonly ledger: PostingLedger;
      readonly direction?: "input" | "output";
    }
  | { readonly code: "BILL_TOTAL_TOO_FAR"; readonly computed: Paise; readonly entered: Paise }
  | { readonly code: "LINES_DO_NOT_MATCH_ITEMS" };

/** The most a supplier's total may differ from ours before we ask the user to check the items. */
const MAX_BILL_DIFFERENCE = 1000;

function findTaxLedger(
  masters: Masters,
  component: TaxComponent,
  direction: "input" | "output",
): Ledger | undefined {
  for (const ledger of masters.ledgers.values()) {
    const { purpose } = ledger;
    if (
      purpose?.kind === "tax" &&
      purpose.component === component &&
      purpose.direction === direction
    ) {
      return ledger;
    }
  }
  return undefined;
}

function findRoundOffLedger(masters: Masters): Ledger | undefined {
  return [...masters.ledgers.values()].find((l) => l.purpose?.kind === "round-off");
}

const COMPONENTS = [
  ["CGST", "cgst"],
  ["SGST", "sgst"],
  ["IGST", "igst"],
  ["CESS", "cess"],
] as const satisfies readonly (readonly [TaxComponent, keyof TaxAmounts])[];

/** Who supplies and who receives, seen from the document type. */
function supplyDetails(input: InvoiceInput, party: Ledger, masters: Masters) {
  const { company } = masters;
  const selling = input.type === "sales" || input.type === "creditNote";
  const details = party.party;
  const supplierStateCode = selling ? company.stateCode : (details?.stateCode ?? company.stateCode);
  const buyer = selling
    ? details
    : { registrationType: company.registrationType, stateCode: company.stateCode };
  const place = placeOfSupply({
    supplierStateCode,
    ...(buyer ? { buyer } : {}),
    ...(input.deliveryStateCode === undefined
      ? {}
      : { deliveryStateCode: input.deliveryStateCode }),
    ...(input.deliveredToThirdParty === undefined
      ? {}
      : { deliveredToThirdParty: input.deliveredToThirdParty }),
  });
  const route = supplyRoute({
    supplierStateCode,
    placeOfSupply: place,
    involvesSez: details?.registrationType === "sez",
  });
  const supplierRegistration = selling
    ? company.registrationType
    : (details?.registrationType ?? "unregistered");
  return { selling, place, route, supplierRegistration };
}

/**
 * Builds the complete voucher for an invoice, credit note or debit note:
 * party, sales or purchase, tax, charge and round-off lines, all derived from the items.
 * GST follows GST-TAX-01 to GST-TAX-04.
 *
 * - A company that cannot claim input credit (composition or unregistered) adds the tax it paid
 *   to the purchase ledger.
 * - A purchase under reverse charge records the tax as both owed (output) and claimable (input).
 */
export function buildInvoice(
  input: InvoiceInput,
  masters: Masters,
): Result<InvoiceContent, readonly InvoiceError[]> {
  const errors: InvoiceError[] = checkItemLines(input.items, masters);
  if (input.items.length === 0) errors.push({ code: "INVOICE_EMPTY" });
  const party = masters.ledgers.get(input.partyLedgerId);
  if (!party) errors.push({ code: "PARTY_NOT_FOUND", ledgerId: input.partyLedgerId });
  if (input.deliveryStateCode !== undefined && !gstState(input.deliveryStateCode)) {
    errors.push({ code: "UNKNOWN_STATE", stateCode: input.deliveryStateCode });
  }
  const charges = input.charges ?? [];
  charges.forEach((charge, chargeIndex) => {
    if (charge.amount <= 0 || !masters.ledgers.has(charge.ledgerId)) {
      errors.push({ code: "CHARGE_INVALID", chargeIndex });
    }
  });
  input.items.forEach((line, itemIndex) => {
    const item = masters.items.get(line.itemId);
    if (item && !line.tax && !taxRateOn(item, input.date)) {
      errors.push({ code: "NO_TAX_RATE", itemIndex, date: input.date });
    }
    if (
      input.type === "sales" &&
      line.batchId !== undefined &&
      (masters.batches.get(line.batchId)?.expiresOn ?? input.date) < input.date
    ) {
      const expiresOn = masters.batches.get(line.batchId)?.expiresOn ?? input.date;
      errors.push({ code: "BATCH_EXPIRED", itemIndex, expiresOn });
    }
  });
  if (errors.length > 0 || !party) return err(errors);

  const { selling, place, route, supplierRegistration } = supplyDetails(input, party, masters);
  const prepared = input.items.map((line) => {
    const item = masters.items.get(line.itemId);
    const dated = item && taxRateOn(item, input.date);
    const tax: LineTax = line.tax ?? {
      taxability: dated?.taxability ?? "taxable",
      rateBp: dated?.rateBp ?? 0,
      ...(dated?.cessBp === undefined ? {} : { cessBp: dated.cessBp }),
    };
    return {
      line,
      tax,
      hsn: item?.hsn,
      baseQuantity: (item && toBaseQuantity(item, line.quantity, line.unitId)) ?? line.quantity,
      taxableValue: lineValue(line),
    };
  });
  const reverseCharge = input.reverseCharge === true;
  const gst = calculateGst(
    [
      ...prepared.map((p) => ({ ...p.tax, taxableValue: p.taxableValue })),
      ...charges.map((c) => ({ ...c.tax, taxableValue: c.amount })),
    ],
    { route, supplierRegistration, reverseCharge },
  );
  const items: ComputedItemLine[] = prepared.map((p, i) => ({
    ...p.line,
    tax: p.tax,
    ...(p.hsn === undefined ? {} : { hsn: p.hsn }),
    baseQuantity: p.baseQuantity,
    taxableValue: p.taxableValue,
    taxAmounts: gst.lines[i] ?? { cgst: ZERO, sgst: ZERO, igst: ZERO, cess: ZERO },
  }));

  const exact = add(gst.taxableValue, totalTax(gst.charged));
  const total =
    input.billTotal ?? (masters.company.roundInvoiceTotals ? roundToRupee(exact).rounded : exact);
  const roundOff = subtract(total, exact);
  if (abs(roundOff) > MAX_BILL_DIFFERENCE) {
    return err([{ code: "BILL_TOTAL_TOO_FAR", computed: exact, entered: total }]);
  }

  const partySide = PARTY_SIDE[input.type];
  const otherSide = oppositeSide(partySide);
  const lines: VoucherLine[] = [];
  const push = (ledgerId: string, side: Side, amount: Paise) => {
    if (amount > 0) lines.push({ ledgerId, side, amount });
    else if (amount < 0) lines.push({ ledgerId, side: oppositeSide(side), amount: abs(amount) });
  };
  const pushTax = (tax: TaxAmounts, direction: "input" | "output", side: Side) => {
    for (const [component, key] of COMPONENTS) {
      if (tax[key] === 0) continue;
      const ledger = findTaxLedger(masters, component, direction);
      if (ledger) push(ledger.id, side, tax[key]);
      else errors.push({ code: "POSTING_LEDGER_MISSING", ledger: component, direction });
    }
  };

  const billWise = masters.company.features.billWise && party.billWise;
  const bills: readonly BillAllocation[] = input.bills ?? [
    input.type === "sales" || input.type === "purchase"
      ? { kind: "new", ref: input.billRef ?? input.reference ?? "", amount: total }
      : { kind: "onAccount", amount: total },
  ];
  lines.push({
    ledgerId: party.id,
    side: partySide,
    amount: total,
    ...(billWise ? { bills } : {}),
  });
  const claimsCredit = masters.company.registrationType === "regular";
  const taxAsCost = !selling && !claimsCredit;
  const goods = sum(items.map((i) => i.taxableValue));
  push(input.tradingLedgerId, otherSide, taxAsCost ? add(goods, totalTax(gst.charged)) : goods);
  for (const charge of charges) push(charge.ledgerId, otherSide, charge.amount);
  if (!taxAsCost) pushTax(gst.charged, selling ? "output" : "input", otherSide);
  if (!selling && reverseCharge) {
    pushTax(gst.reverseCharge, "output", partySide);
    if (claimsCredit) pushTax(gst.reverseCharge, "input", otherSide);
    else push(input.tradingLedgerId, otherSide, totalTax(gst.reverseCharge));
  }
  if (roundOff !== 0) {
    const ledger = findRoundOffLedger(masters);
    if (ledger) push(ledger.id, otherSide, roundOff);
    else errors.push({ code: "POSTING_LEDGER_MISSING", ledger: "ROUND_OFF" });
  }
  if (errors.length > 0) return err(errors);

  const content: InvoiceContent = {
    type: input.type,
    date: input.date,
    partyLedgerId: input.partyLedgerId,
    ...(input.reference === undefined ? {} : { reference: input.reference }),
    ...(input.referenceDate === undefined ? {} : { referenceDate: input.referenceDate }),
    ...(input.narration === undefined ? {} : { narration: input.narration }),
    lines,
    invoice: { input, items, gst, placeOfSupply: place, route, roundOff, total },
  };
  const checked = validateVoucher(content, masters);
  return checked.ok ? ok(content) : err(checked.error);
}

export function isInvoice(content: VoucherContent): content is InvoiceContent {
  return "invoice" in content && content.invoice !== undefined;
}

/**
 * Checks an invoice received from elsewhere (a device or a file) by building it again from its
 * items and comparing the ledger lines. This is how the server enforces R6.
 */
export function verifyInvoice(
  content: InvoiceContent,
  masters: Masters,
): Result<InvoiceContent, readonly InvoiceError[]> {
  const rebuilt = buildInvoice(content.invoice.input, masters);
  if (!rebuilt.ok) return rebuilt;
  const key = (c: VoucherContent) =>
    JSON.stringify([
      c.type,
      c.date,
      c.partyLedgerId,
      ...c.lines.map((l) => [l.ledgerId, l.side, l.amount]).sort(),
    ]);
  return key(rebuilt.value) === key(content)
    ? ok(rebuilt.value)
    : err([{ code: "LINES_DO_NOT_MATCH_ITEMS" }]);
}
