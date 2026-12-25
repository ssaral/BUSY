/** Shapes of everything the API accepts. Unknown fields are refused, not ignored. */
import {
  type AdjustmentLine,
  type BillAllocation,
  type ChargeInput,
  type Company,
  type DateOnly,
  type InvoiceInput,
  type ItemLineInput,
  MAX_LOGO_LENGTH,
  type MasterChange,
  type NoteContent,
  type OrderContent,
  type OrderLine,
  type Paise,
  parseDateOnly,
  type Quantity,
  type Rate,
  type StockJournalContent,
  type TransferLine,
  type VoucherContent,
  type VoucherLine,
} from "@distro/core";
import { z } from "zod";
import { REPORT_NAMES } from "./permissions.ts";

/** One lakh crore rupees. Far above any real figure, and low enough that sums stay exact. */
const LARGEST = 100_000_000_000_000;
const whole = z.int().min(-LARGEST).max(LARGEST);
export const id = z.uuid();
const paise = whole.transform((v) => v as Paise);
const quantity = whole.transform((v) => v as Quantity);
const rate = whole.min(0).transform((v) => v as Rate);
const basisPoints = z.int().min(0).max(1_000_000);
export const date = z
  .string()
  .refine((v) => parseDateOnly(v).ok, "Not a date (YYYY-MM-DD)")
  .transform((v) => v as DateOnly);
const text = (max: number) => z.string().trim().min(1).max(max);
const name = text(200);
const lineId = z.string().min(1).max(100);
const LINES = 2_000;

const side = z.enum(["Dr", "Cr"]);
const taxability = z.enum(["taxable", "nilRated", "exempt", "nonGst"]);
const stateCode = z.string().regex(/^\d{2}$/);
const gstin = z.string().trim().toUpperCase().max(20);

export const company = z.strictObject({
  legalName: name,
  tradeName: name.exactOptional(),
  address: text(1000).exactOptional(),
  phone: text(50).exactOptional(),
  email: text(254).exactOptional(),
  registrationType: z.enum(["regular", "composition", "unregistered"]),
  gstin: gstin.exactOptional(),
  stateCode,
  booksBeginOn: date,
  baseCurrency: z.literal("INR"),
  features: z.strictObject({
    billWise: z.boolean(),
    multipleGodowns: z.boolean(),
    batches: z.boolean(),
  }),
  roundInvoiceTotals: z.boolean(),
  invoiceTerms: text(2000).exactOptional(),
  logo: z.string().max(MAX_LOGO_LENGTH).exactOptional(),
}) satisfies z.ZodType<Omit<Company, "id">>;

const named = { id, name, alias: name.exactOptional() };
const node = z.strictObject({ ...named, parentId: id.nullable() });

const group = z.strictObject({
  ...named,
  parentId: id.nullable(),
  nature: z.enum(["Assets", "Liabilities", "Income", "Expenses"]),
  affectsGrossProfit: z.boolean(),
  predefined: z.string().max(40).exactOptional(),
});

const ledger = z.strictObject({
  ...named,
  groupId: id,
  opening: z.strictObject({ side, amount: paise }).exactOptional(),
  openingBills: z
    .array(
      z.strictObject({ ref: text(60), date, dueDate: date.exactOptional(), side, amount: paise }),
    )
    .max(LINES)
    .exactOptional(),
  billWise: z.boolean(),
  creditDays: z.int().min(0).max(3650).exactOptional(),
  creditLimit: paise.exactOptional(),
  party: z
    .strictObject({
      registrationType: z.enum(["regular", "composition", "unregistered", "consumer", "sez"]),
      stateCode,
      gstin: gstin.exactOptional(),
      pan: z.string().trim().toUpperCase().max(20).exactOptional(),
      address: text(1000).exactOptional(),
      pincode: text(10).exactOptional(),
      phone: text(50).exactOptional(),
      email: text(254).exactOptional(),
    })
    .exactOptional(),
  purpose: z
    .discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("tax"),
        component: z.enum(["CGST", "SGST", "IGST", "CESS"]),
        direction: z.enum(["input", "output"]),
      }),
      z.strictObject({ kind: z.literal("round-off") }),
    ])
    .exactOptional(),
  priceLevelId: id.exactOptional(),
});

const unit = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("simple"),
    id,
    name: text(20),
    formalName: name.exactOptional(),
    decimals: z.int().min(0).max(3),
    uqc: z.string().max(5),
  }),
  z.strictObject({
    kind: z.literal("compound"),
    id,
    name: text(40),
    mainUnitId: id,
    subUnitId: id,
    subPerMain: z.int().min(2).max(1_000_000),
  }),
]);

const item = z.strictObject({
  ...named,
  partNumber: text(100).exactOptional(),
  stockGroupId: id.exactOptional(),
  stockCategoryId: id.exactOptional(),
  baseUnitId: id,
  alternateUnit: z
    .strictObject({ unitId: id, alternate: quantity, base: quantity })
    .exactOptional(),
  hsn: z.string().max(8).exactOptional(),
  taxRates: z
    .array(
      z.strictObject({
        from: date,
        taxability,
        rateBp: basisPoints,
        cessBp: basisPoints.exactOptional(),
      }),
    )
    .max(50),
  mrp: paise.exactOptional(),
  standardCost: rate.exactOptional(),
  standardPrice: rate.exactOptional(),
  reorderLevel: quantity.exactOptional(),
  reorderQuantity: quantity.exactOptional(),
  tracksBatches: z.boolean(),
  tracksExpiry: z.boolean(),
  valuation: z.enum(["average", "fifo"]),
  opening: z
    .array(z.strictObject({ godownId: id, batchId: id.exactOptional(), quantity, value: paise }))
    .max(LINES)
    .exactOptional(),
});

/** A master to create or alter. */
export const masterChange = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("group"), data: group }),
  z.strictObject({ kind: z.literal("ledger"), data: ledger }),
  z.strictObject({ kind: z.literal("unit"), data: unit }),
  z.strictObject({ kind: z.literal("stockGroup"), data: node }),
  z.strictObject({ kind: z.literal("stockCategory"), data: node }),
  z.strictObject({ kind: z.literal("item"), data: item }),
  z.strictObject({
    kind: z.literal("godown"),
    data: node.extend({
      isDefault: z.boolean(),
      thirdParty: z.boolean(),
      address: text(1000).exactOptional(),
    }),
  }),
  z.strictObject({
    kind: z.literal("batch"),
    data: z.strictObject({
      id,
      itemId: id,
      number: text(60),
      manufacturedOn: date.exactOptional(),
      expiresOn: date.exactOptional(),
    }),
  }),
  z.strictObject({ kind: z.literal("priceLevel"), data: z.strictObject(named) }),
  z.strictObject({
    kind: z.literal("price"),
    data: z.strictObject({
      id,
      priceLevelId: id,
      itemId: id,
      from: date,
      minQuantity: quantity.exactOptional(),
      rate,
      discountBp: basisPoints.exactOptional(),
    }),
  }),
]) as unknown as z.ZodType<MasterChange>;

/** `version` is the one the user was looking at; leave it out to create. */
export const saveMaster = z.strictObject({
  change: masterChange,
  version: z.int().min(1).exactOptional(),
});

const bill = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("new"),
    ref: text(60),
    amount: paise,
    dueDate: date.exactOptional(),
  }),
  z.strictObject({ kind: z.literal("against"), ref: text(60), amount: paise }),
  z.strictObject({ kind: z.literal("advance"), ref: text(60), amount: paise }),
  z.strictObject({ kind: z.literal("onAccount"), amount: paise }),
]) satisfies z.ZodType<BillAllocation>;

const header = {
  date,
  reference: text(60).exactOptional(),
  narration: text(2000).exactOptional(),
};
const voucherLine = z.strictObject({
  ledgerId: id,
  side,
  amount: paise,
  bills: z.array(bill).max(LINES).exactOptional(),
}) satisfies z.ZodType<VoucherLine>;

const lineTax = z.strictObject({
  taxability,
  rateBp: basisPoints,
  cessBp: basisPoints.exactOptional(),
});
const itemLine = z.strictObject({
  lineId,
  itemId: id,
  godownId: id,
  batchId: id.exactOptional(),
  unitId: id,
  quantity,
  rate,
  discountBp: basisPoints.exactOptional(),
  tax: lineTax.exactOptional(),
  source: z
    .strictObject({
      documentId: id,
      lineId,
      kind: z.enum(["order", "note"]),
      // Offered with a pending note. The server works it out again and ignores what is sent.
      noteValue: paise.exactOptional(),
    })
    .exactOptional(),
}) satisfies z.ZodType<ItemLineInput>;

const transfer = z.strictObject({
  lineId,
  itemId: id,
  batchId: id.exactOptional(),
  fromGodownId: id,
  toGodownId: id,
  quantity,
}) satisfies z.ZodType<TransferLine>;
const adjustment = z.strictObject({
  lineId,
  itemId: id,
  godownId: id,
  batchId: id.exactOptional(),
  direction: z.enum(["in", "out"]),
  quantity,
  rate: rate.exactOptional(),
}) satisfies z.ZodType<AdjustmentLine>;
const orderLine = z.strictObject({
  lineId,
  itemId: id,
  unitId: id,
  quantity,
  rate,
  discountBp: basisPoints.exactOptional(),
  godownId: id.exactOptional(),
}) satisfies z.ZodType<OrderLine>;

/**
 * What a user enters. An invoice sends only its items: the server works out GST and ledger
 * postings itself, so a client cannot send wrong ones.
 */
export const documentInput = z.discriminatedUnion("form", [
  z.strictObject({
    form: z.literal("voucher"),
    content: z.strictObject({
      type: z.enum([
        "sales",
        "purchase",
        "receipt",
        "payment",
        "journal",
        "contra",
        "creditNote",
        "debitNote",
      ]),
      ...header,
      referenceDate: date.exactOptional(),
      partyLedgerId: id.exactOptional(),
      lines: z.array(voucherLine).min(2).max(LINES),
    }) satisfies z.ZodType<VoucherContent>,
  }),
  z.strictObject({
    form: z.literal("invoice"),
    content: z.strictObject({
      type: z.enum(["sales", "purchase", "creditNote", "debitNote"]),
      ...header,
      referenceDate: date.exactOptional(),
      partyLedgerId: id,
      tradingLedgerId: id,
      items: z.array(itemLine).min(1).max(LINES),
      charges: z
        .array(
          z.strictObject({
            ledgerId: id,
            amount: paise,
            tax: lineTax,
          }) satisfies z.ZodType<ChargeInput>,
        )
        .max(50)
        .exactOptional(),
      reverseCharge: z.boolean().exactOptional(),
      deliveryStateCode: stateCode.exactOptional(),
      deliveryAddress: text(1000).exactOptional(),
      deliveredToThirdParty: z.boolean().exactOptional(),
      billTotal: paise.exactOptional(),
      bills: z.array(bill).max(LINES).exactOptional(),
      billRef: text(60).exactOptional(),
    }) satisfies z.ZodType<InvoiceInput>,
  }),
  z.strictObject({
    form: z.literal("stock"),
    content: z.discriminatedUnion("type", [
      z.strictObject({
        type: z.literal("stockJournal"),
        ...header,
        transfers: z.array(transfer).max(LINES),
        adjustments: z.array(adjustment).max(LINES),
      }) satisfies z.ZodType<StockJournalContent>,
      z.strictObject({
        type: z.enum(["deliveryNote", "receiptNote"]),
        ...header,
        partyLedgerId: id,
        items: z.array(itemLine).min(1).max(LINES),
      }) satisfies z.ZodType<NoteContent>,
      // The server looks up what the books say, so a count cannot hide a difference.
      z.strictObject({
        type: z.literal("physicalStock"),
        ...header,
        counts: z
          .array(
            z.strictObject({
              lineId,
              itemId: id,
              godownId: id,
              batchId: id.exactOptional(),
              counted: quantity,
            }),
          )
          .min(1)
          .max(LINES),
      }),
    ]),
  }),
  z.strictObject({
    form: z.literal("order"),
    content: z.strictObject({
      type: z.enum(["salesOrder", "purchaseOrder"]),
      ...header,
      partyLedgerId: id,
      lines: z.array(orderLine).min(1).max(LINES),
      dueDate: date.exactOptional(),
      closedShort: z.boolean().exactOptional(),
    }) satisfies z.ZodType<OrderContent>,
  }),
]);
export type DocumentInput = z.infer<typeof documentInput>;

export const postDocument = z.strictObject({ id, input: documentInput });
const reason = text(500);
export const alterDocument = z.strictObject({
  version: z.int().min(1),
  reason: reason.exactOptional(),
  input: documentInput,
});
export const cancelDocument = z.strictObject({ version: z.int().min(1), reason });

const listOf = z.string().max(500);
export const documentQuery = z.strictObject({
  types: listOf.exactOptional(),
  from: date.exactOptional(),
  to: date.exactOptional(),
  partyLedgerId: id.exactOptional(),
  ledgerId: id.exactOptional(),
  itemId: id.exactOptional(),
  search: z.string().max(200).exactOptional(),
  afterDate: date.exactOptional(),
  afterId: id.exactOptional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export const reportName = z.enum(REPORT_NAMES);
export const reportQuery = z.strictObject({
  from: date,
  to: date,
  ledgerId: id.exactOptional(),
  itemId: id.exactOptional(),
  exceptId: id.exactOptional(),
  type: z.enum(["salesOrder", "purchaseOrder", "deliveryNote", "receiptNote"]).exactOptional(),
});
export const auditQuery = z.strictObject({
  entityId: z.string().max(100).exactOptional(),
  before: z.coerce.number().int().min(1).exactOptional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const email = z.email().max(254).toLowerCase();
/** Long passwords beat complicated ones. The upper limit keeps hashing time bounded. */
const newPassword = z.string().min(10, "Use at least 10 characters").max(200);
const role = z.enum(["owner", "accountant", "operator", "salesperson", "auditor"]);
export const signUp = z.strictObject({ email, name, password: newPassword, organisation: name });
export const logIn = z.strictObject({ email, password: z.string().max(200) });
export const changePassword = z.strictObject({ current: z.string().max(200), next: newPassword });
export const token = z.string().min(20).max(200);
export const acceptInvite = z.strictObject({
  token,
  name: name.exactOptional(),
  password: z.string().max(200),
});
export const newOrganisation = z.strictObject({ name });
export const invite = z.strictObject({ email, role });
export const memberChange = z.strictObject({ role, active: z.boolean() });
export const newDevice = z.strictObject({
  name: text(100),
  prefix: z.string().regex(/^[A-Z0-9]{1,3}$/),
});
export const companyChange = z.strictObject({ company, version: z.int().min(1) });
export const tallyImport = z.strictObject({
  files: z.array(z.string().min(1)).min(1).max(10),
  /** Only report what would happen. */
  dryRun: z.boolean(),
});
export const tallyExport = z.strictObject({
  what: z.enum(["masters", "vouchers"]),
  from: date,
  to: date,
});
