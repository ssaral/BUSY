/** Our masters and vouchers in Tally's import format. */
import {
  type ComputedItemLine,
  countDifference,
  type DateOnly,
  gstState,
  isInvoice,
  type Ledger,
  lineAmount,
  type Masters,
  negate,
  type Order,
  oppositeSide,
  PARTY_SIDE,
  type Paise,
  type Quantity,
  type Rate,
  type RegistrationType,
  type Side,
  type StockCategory,
  type StockGroup,
  type StockItem,
  type StockVoucher,
  type Taxability,
  type TaxComponent,
  type TreeNode,
  type Unit,
  type Voucher,
  type VoucherLine,
} from "@distro/core";
import { element, writeXml, type XmlNode } from "../xml.ts";
import { TALLY_VOUCHER_TYPES } from "./import-vouchers.ts";
import {
  formatPercent,
  formatTallyDate,
  formatTallyQuantity,
  formatTallyRate,
  fromSide,
} from "./values.ts";

const yesNo = (value: boolean) => (value ? "Yes" : "No");
const names = (record: { readonly name: string; readonly alias?: string }) =>
  element("LANGUAGENAME.LIST", [
    element(
      "NAME.LIST",
      [element("NAME", record.name), record.alias !== undefined && element("NAME", record.alias)],
      { TYPE: "String" },
    ),
  ]);

function master(
  tag: string,
  record: { readonly name: string; readonly alias?: string },
  fields: readonly (XmlNode | undefined | false)[],
): XmlNode {
  return element(tag, [...fields, names(record)], { NAME: record.name, ACTION: "Create" });
}
const nameIn = (
  records: ReadonlyMap<string, { readonly name: string }>,
  id: string | null | undefined,
): string => (id && records.get(id)?.name) || "";
const optional = (tag: string, value: string | undefined) =>
  value !== undefined && element(tag, value);

export interface MastersToExport extends Masters {
  readonly stockGroups: ReadonlyMap<string, StockGroup>;
  readonly stockCategories: ReadonlyMap<string, StockCategory>;
}

const TAX_HEAD: Readonly<Record<TaxComponent, string>> = {
  CGST: "CGST",
  SGST: "SGST/UTGST",
  IGST: "IGST",
  CESS: "Cess",
};
const REGISTRATION: Readonly<Record<RegistrationType, string>> = {
  regular: "Regular",
  composition: "Composition",
  unregistered: "Unregistered",
  consumer: "Consumer",
  sez: "Regular - SEZ",
};
const TAXABILITY: Readonly<Record<Taxability, string>> = {
  taxable: "Taxable",
  nilRated: "Nil Rated",
  exempt: "Exempt",
  nonGst: "Non-GST",
};

function ledgerNode(ledger: Ledger, m: MastersToExport): XmlNode {
  const { party, purpose, opening } = ledger;
  return master("LEDGER", ledger, [
    party?.address !== undefined &&
      element(
        "ADDRESS.LIST",
        party.address.split("\n").map((line) => element("ADDRESS", line)),
        { TYPE: "String" },
      ),
    element("PARENT", nameIn(m.tree.byId, ledger.groupId)),
    element("ISBILLWISEON", yesNo(ledger.billWise)),
    ledger.creditDays !== undefined && element("BILLCREDITPERIOD", `${ledger.creditDays} Days`),
    ledger.creditLimit !== undefined && element("CREDITLIMIT", fromSide("Dr", ledger.creditLimit)),
    opening && element("OPENINGBALANCE", fromSide(opening.side, opening.amount)),
    party && element("GSTREGISTRATIONTYPE", REGISTRATION[party.registrationType]),
    party && element("LEDSTATENAME", gstState(party.stateCode)?.name ?? ""),
    optional("PARTYGSTIN", party?.gstin),
    optional("INCOMETAXNUMBER", party?.pan),
    optional("PINCODE", party?.pincode),
    optional("LEDGERMOBILE", party?.phone),
    optional("EMAIL", party?.email),
    purpose?.kind === "tax" && element("TAXTYPE", "GST"),
    purpose?.kind === "tax" && element("GSTDUTYHEAD", TAX_HEAD[purpose.component]),
    purpose?.kind === "round-off" && element("ROUNDINGMETHOD", "Normal Rounding"),
    ...(ledger.openingBills ?? []).map((bill) =>
      element("BILLALLOCATIONS.LIST", [
        element("BILLDATE", formatTallyDate(bill.date)),
        element("NAME", bill.ref),
        bill.dueDate !== undefined && element("BILLCREDITPERIOD", formatTallyDate(bill.dueDate)),
        element("OPENINGBALANCE", fromSide(bill.side, bill.amount)),
      ]),
    ),
  ]);
}

function unitNode(unit: Unit, m: MastersToExport): XmlNode {
  if (unit.kind === "simple") {
    return element(
      "UNIT",
      [
        element("NAME", unit.name),
        element("ISSIMPLEUNIT", "Yes"),
        optional("ORIGINALNAME", unit.formalName),
        element("GSTREPUOM", unit.uqc),
        element("DECIMALPLACES", String(unit.decimals)),
      ],
      { NAME: unit.name, ACTION: "Create" },
    );
  }
  return element(
    "UNIT",
    [
      element("NAME", unit.name),
      element("ISSIMPLEUNIT", "No"),
      element("BASEUNITS", nameIn(m.units, unit.mainUnitId)),
      element("ADDITIONALUNITS", nameIn(m.units, unit.subUnitId)),
      element("CONVERSION", String(unit.subPerMain)),
    ],
    { NAME: unit.name, ACTION: "Create" },
  );
}

function itemNode(item: StockItem, m: MastersToExport): XmlNode {
  const unit = nameIn(m.units, item.baseUnitId);
  const total = (item.opening ?? []).reduce(
    (t, o) => ({ quantity: t.quantity + o.quantity, value: t.value + o.value }),
    { quantity: 0, value: 0 },
  );
  const priceList = (tag: string, price: Rate | undefined) =>
    price !== undefined &&
    element(tag, [
      element("DATE", formatTallyDate(m.company.booksBeginOn)),
      element("RATE", formatTallyRate(price, unit)),
    ]);
  return master("STOCKITEM", item, [
    element("PARENT", nameIn(m.stockGroups, item.stockGroupId)),
    element("CATEGORY", nameIn(m.stockCategories, item.stockCategoryId)),
    element("COSTINGMETHOD", item.valuation === "fifo" ? "FIFO" : "Avg. Cost"),
    element("BASEUNITS", unit),
    item.alternateUnit && element("ADDITIONALUNITS", nameIn(m.units, item.alternateUnit.unitId)),
    item.alternateUnit && element("DENOMINATOR", String(item.alternateUnit.base / 1000)),
    item.alternateUnit && element("CONVERSION", String(item.alternateUnit.alternate / 1000)),
    element("ISBATCHWISEON", yesNo(item.tracksBatches)),
    element("ISPERISHABLEON", yesNo(item.tracksExpiry)),
    element("GSTAPPLICABLE", "Applicable"),
    total.quantity !== 0 &&
      element("OPENINGBALANCE", formatTallyQuantity(total.quantity as Quantity, unit)),
    total.quantity !== 0 && element("OPENINGVALUE", fromSide("Dr", total.value as Paise)),
    ...item.taxRates.map((tax) =>
      element("GSTDETAILS.LIST", [
        element("APPLICABLEFROM", formatTallyDate(tax.from)),
        optional("HSNCODE", item.hsn),
        element("TAXABILITY", TAXABILITY[tax.taxability]),
        element("STATEWISEDETAILS.LIST", [
          element("STATENAME", "Any"),
          ...(
            [
              ["CGST", tax.rateBp / 2],
              ["SGST/UTGST", tax.rateBp / 2],
              ["IGST", tax.rateBp],
              ["Cess", tax.cessBp ?? 0],
            ] as const
          ).map(([head, bp]) =>
            element("RATEDETAILS.LIST", [
              element("GSTRATEDUTYHEAD", head),
              element("GSTRATE", formatPercent(bp)),
            ]),
          ),
        ]),
      ]),
    ),
    ...(item.opening ?? []).map((stock) => {
      const batch = stock.batchId === undefined ? undefined : m.batches.get(stock.batchId);
      return element("BATCHALLOCATIONS.LIST", [
        element("GODOWNNAME", nameIn(m.godowns, stock.godownId)),
        element("BATCHNAME", batch?.number ?? "Primary Batch"),
        ...batchDates(stock.batchId, m),
        element("OPENINGBALANCE", formatTallyQuantity(stock.quantity, unit)),
        element("OPENINGVALUE", fromSide("Dr", stock.value)),
      ]);
    }),
    priceList("STANDARDPRICELIST.LIST", item.standardPrice),
    priceList("STANDARDCOSTLIST.LIST", item.standardCost),
  ]);
}

function batchDates(batchId: string | undefined, m: Masters): (XmlNode | false)[] {
  const batch = batchId === undefined ? undefined : m.batches.get(batchId);
  return [
    batch?.manufacturedOn !== undefined && element("MFDON", formatTallyDate(batch.manufacturedOn)),
    batch?.expiresOn !== undefined && element("EXPIRYPERIOD", formatTallyDate(batch.expiresOn)),
  ];
}

/** Parents before children, as Tally must know a parent before it is used. */
function parentsFirst<N extends TreeNode>(nodes: Iterable<N>): N[] {
  const waiting = [...nodes];
  const placed = new Set<string>();
  const result: N[] = [];
  for (let before = -1; result.length !== before; ) {
    before = result.length;
    for (const node of waiting) {
      if (placed.has(node.id) || (node.parentId !== null && !placed.has(node.parentId))) continue;
      placed.add(node.id);
      result.push(node);
    }
  }
  return result;
}

function envelope(
  report: "All Masters" | "Vouchers",
  companyName: string,
  objects: readonly XmlNode[],
): string {
  return writeXml(
    element("ENVELOPE", [
      element("HEADER", [element("TALLYREQUEST", "Import Data")]),
      element("BODY", [
        element("IMPORTDATA", [
          element("REQUESTDESC", [
            element("REPORTNAME", report),
            element("STATICVARIABLES", [element("SVCURRENTCOMPANY", companyName)]),
          ]),
          element(
            "REQUESTDATA",
            objects.map((o) => element("TALLYMESSAGE", [o], { "xmlns:UDF": "TallyUDF" })),
          ),
        ]),
      ]),
    ]),
  );
}

/** Every master, in the order Tally needs them. Predefined groups are left out: Tally has them. */
export function exportMasters(m: MastersToExport, companyName = m.company.legalName): string {
  const tree = (tag: string, nodes: Iterable<TreeNode>, all: ReadonlyMap<string, TreeNode>) =>
    parentsFirst(nodes).map((n) => master(tag, n, [element("PARENT", nameIn(all, n.parentId))]));
  const groups = parentsFirst(m.tree.byId.values())
    .filter((g) => g.predefined === undefined)
    .map((g) =>
      master("GROUP", g, [
        element("PARENT", nameIn(m.tree.byId, g.parentId)),
        element("ISREVENUE", yesNo(g.nature === "Income" || g.nature === "Expenses")),
        element("ISDEEMEDPOSITIVE", yesNo(g.nature === "Assets" || g.nature === "Expenses")),
        element("AFFECTSGROSSPROFIT", yesNo(g.affectsGrossProfit)),
      ]),
    );
  const units = [...m.units.values()].sort(
    (a, b) => Number(a.kind === "compound") - Number(b.kind === "compound"),
  );
  return envelope("All Masters", companyName, [
    ...groups,
    ...[...m.ledgers.values()].map((l) => ledgerNode(l, m)),
    ...units.map((u) => unitNode(u, m)),
    ...tree("STOCKGROUP", m.stockGroups.values(), m.stockGroups),
    ...tree("STOCKCATEGORY", m.stockCategories.values(), m.stockCategories),
    ...tree("GODOWN", m.godowns.values(), m.godowns),
    ...[...m.items.values()].map((i) => itemNode(i, m)),
  ]);
}

const BILL_TYPES = {
  new: "New Ref",
  against: "Agst Ref",
  advance: "Advance",
  onAccount: "On Account",
} as const;

function ledgerEntry(line: VoucherLine, m: Masters, isParty: boolean): XmlNode {
  return element("LEDGERENTRIES.LIST", [
    element("LEDGERNAME", nameIn(m.ledgers, line.ledgerId)),
    element("ISDEEMEDPOSITIVE", yesNo(line.side === "Dr")),
    element("ISPARTYLEDGER", yesNo(isParty)),
    element("AMOUNT", fromSide(line.side, line.amount)),
    ...(line.bills ?? []).map((bill) =>
      element("BILLALLOCATIONS.LIST", [
        bill.kind !== "onAccount" && element("NAME", bill.ref),
        element("BILLTYPE", BILL_TYPES[bill.kind]),
        bill.kind === "new" &&
          bill.dueDate !== undefined &&
          element("BILLCREDITPERIOD", formatTallyDate(bill.dueDate)),
        element("AMOUNT", fromSide(line.side, bill.amount)),
      ]),
    ),
  ]);
}

interface StockEntry {
  readonly itemId: string;
  readonly godownId: string | undefined;
  readonly batchId?: string;
  readonly quantity: Quantity;
  readonly unitId?: string;
  readonly rate?: Rate;
  readonly discountBp?: number;
  readonly value: Paise;
  readonly inward: boolean;
  readonly tradingLedgerId?: string;
  readonly tracking?: string;
  readonly dueDate?: DateOnly;
}

function stockEntry(tag: string, e: StockEntry, m: Masters): XmlNode {
  const item = m.items.get(e.itemId);
  const unit = nameIn(m.units, e.unitId ?? item?.baseUnitId);
  const side: Side = e.inward ? "Dr" : "Cr";
  const quantity = formatTallyQuantity(e.quantity, unit);
  const batch = e.batchId === undefined ? undefined : m.batches.get(e.batchId);
  return element(tag, [
    element("STOCKITEMNAME", item?.name ?? ""),
    element("ISDEEMEDPOSITIVE", yesNo(e.inward)),
    e.rate !== undefined && element("RATE", formatTallyRate(e.rate, unit)),
    e.discountBp !== undefined &&
      e.discountBp > 0 &&
      element("DISCOUNT", formatPercent(e.discountBp)),
    element("AMOUNT", fromSide(side, e.value)),
    element("ACTUALQTY", quantity),
    element("BILLEDQTY", quantity),
    element("BATCHALLOCATIONS.LIST", [
      element("GODOWNNAME", nameIn(m.godowns, e.godownId)),
      element("BATCHNAME", batch?.number ?? "Primary Batch"),
      optional("TRACKINGNUMBER", e.tracking),
      ...batchDates(e.batchId, m),
      element("AMOUNT", fromSide(side, e.value)),
      element("ACTUALQTY", quantity),
      element("BILLEDQTY", quantity),
      e.dueDate !== undefined && element("ORDERDUEDATE", formatTallyDate(e.dueDate)),
    ]),
    e.tradingLedgerId !== undefined &&
      e.value !== 0 &&
      element("ACCOUNTINGALLOCATIONS.LIST", [
        element("LEDGERNAME", nameIn(m.ledgers, e.tradingLedgerId)),
        element("ISDEEMEDPOSITIVE", yesNo(e.inward)),
        element("AMOUNT", fromSide(side, e.value)),
      ]),
  ]);
}

/** A document that can be sent to Tally. */
export type ExportableDocument = Voucher | StockVoucher | Order;

function voucherNode(
  v: ExportableDocument,
  m: Masters,
  numbers: ReadonlyMap<string, string>,
): XmlNode {
  const body: (XmlNode | false)[] = [];
  let partyId: string | undefined;
  let invoiceMode = false;
  let place: string | undefined;
  switch (v.type) {
    case "stockJournal": {
      const entry = (
        l: { itemId: string; batchId?: string; quantity: Quantity },
        godownId: string,
        inward: boolean,
        value: Paise,
      ) =>
        stockEntry(
          inward ? "INVENTORYENTRIESIN.LIST" : "INVENTORYENTRIESOUT.LIST",
          { ...l, godownId, inward, value },
          m,
        );
      const zero = 0 as Paise;
      for (const l of v.transfers)
        body.push(entry(l, l.fromGodownId, false, zero), entry(l, l.toGodownId, true, zero));
      for (const l of v.adjustments) {
        const value = l.rate === undefined ? zero : lineAmount(l.quantity, l.rate);
        body.push(entry(l, l.godownId, l.direction === "in", value));
      }
      break;
    }
    case "physicalStock":
      for (const l of v.counts) {
        const { itemId, godownId, batchId, counted } = l;
        const place = { itemId, godownId, ...(batchId === undefined ? {} : { batchId }) };
        body.push(
          stockEntry(
            "INVENTORYENTRIES.LIST",
            { ...place, quantity: counted, inward: countDifference(l) >= 0, value: 0 as Paise },
            m,
          ),
        );
      }
      break;
    case "deliveryNote":
    case "receiptNote":
      partyId = v.partyLedgerId;
      for (const l of v.items) {
        const entry = {
          ...l,
          inward: v.type === "receiptNote",
          value: lineAmount(l.quantity, l.rate),
        };
        body.push(
          stockEntry(
            "ALLINVENTORYENTRIES.LIST",
            { ...entry, ...(v.number === undefined ? {} : { tracking: v.number }) },
            m,
          ),
        );
      }
      break;
    case "salesOrder":
    case "purchaseOrder":
      partyId = v.partyLedgerId;
      for (const l of v.lines) {
        const entry = {
          ...l,
          godownId: l.godownId,
          inward: v.type === "purchaseOrder",
          value: lineAmount(l.quantity, l.rate),
        };
        body.push(
          stockEntry(
            "ALLINVENTORYENTRIES.LIST",
            { ...entry, ...(v.dueDate ? { dueDate: v.dueDate } : {}) },
            m,
          ),
        );
      }
      break;
    default: {
      partyId = v.partyLedgerId;
      let lines = v.lines;
      if (isInvoice(v)) {
        invoiceMode = true;
        place = gstState(v.invoice.placeOfSupply)?.name;
        const { input, items } = v.invoice;
        const inward = oppositeSide(PARTY_SIDE[v.type]) === "Dr";
        body.push(
          ...items.map((line: ComputedItemLine) => {
            const { source } = line;
            const tracking = source?.kind === "note" ? numbers.get(source.documentId) : undefined;
            const entry = {
              ...line,
              inward,
              value: line.taxableValue,
              tradingLedgerId: input.tradingLedgerId,
            };
            return stockEntry(
              "ALLINVENTORYENTRIES.LIST",
              { ...entry, ...(tracking === undefined ? {} : { tracking }) },
              m,
            );
          }),
        );
        lines = withoutGoods(v.lines, input.tradingLedgerId, items, inward ? "Dr" : "Cr");
      }
      body.push(...lines.map((line) => ledgerEntry(line, m, line.ledgerId === partyId)));
    }
  }
  const type = TALLY_VOUCHER_TYPES[v.type];
  return element(
    "VOUCHER",
    [
      element("DATE", formatTallyDate(v.date)),
      element("VOUCHERTYPENAME", type),
      element("VOUCHERNUMBER", v.number ?? ""),
      optional("REFERENCE", v.reference),
      "referenceDate" in v &&
        v.referenceDate !== undefined &&
        element("REFERENCEDATE", formatTallyDate(v.referenceDate)),
      partyId !== undefined && element("PARTYLEDGERNAME", nameIn(m.ledgers, partyId)),
      optional("NARRATION", v.narration),
      optional("PLACEOFSUPPLY", place),
      element("ISINVOICE", yesNo(invoiceMode)),
      element("ISCANCELLED", yesNo(v.status === "cancelled")),
      ...body,
    ],
    { REMOTEID: v.id, VCHTYPE: type, ACTION: "Create" },
  );
}

/** Takes the goods' value off the sales or purchase line, because it goes on the stock lines. */
function withoutGoods(
  lines: readonly VoucherLine[],
  tradingLedgerId: string,
  items: readonly ComputedItemLine[],
  side: Side,
): VoucherLine[] {
  let goods = items.reduce((t, i) => t + i.taxableValue, 0);
  return lines.flatMap((line) => {
    if (line.ledgerId !== tradingLedgerId || line.side !== side || goods === 0) return [line];
    const left = (line.amount - goods) as Paise;
    goods = 0;
    if (left === 0) return [];
    // What is left, such as tax added to the cost of purchases, stays as a ledger line.
    return [
      left > 0
        ? { ...line, amount: left }
        : { ...line, side: oppositeSide(side), amount: negate(left) },
    ];
  });
}

/** Posted and cancelled documents as a Tally import file. Drafts and provisional ones stay here. */
export function exportVouchers(
  documents: Iterable<ExportableDocument>,
  m: Masters,
  companyName = m.company.legalName,
): string {
  const settled = [...documents].filter((v) => v.status === "posted" || v.status === "cancelled");
  const numbers = new Map(settled.map((v) => [v.id, v.number ?? v.id]));
  return envelope(
    "Vouchers",
    companyName,
    settled.map((v) => voucherNode(v, m, numbers)),
  );
}
