/** Tally masters to ours: groups, ledgers, units, stock groups and categories, godowns, items, batches. */
import {
  type Batch,
  buildGroupTree,
  type Company,
  createDefaultGroups,
  type DateOnly,
  type Godown,
  type Group,
  type GroupTree,
  GST_STATES,
  gstState,
  type ItemTaxRate,
  isUnder,
  type Ledger,
  type LedgerPurpose,
  type Named,
  type Nature,
  nameKey,
  negate,
  type OpeningBill,
  type OpeningStock,
  type PartyDetails,
  PREDEFINED_GROUPS,
  quantity,
  type RegistrationType,
  type StockCategory,
  type StockGroup,
  type StockItem,
  type Taxability,
  type TaxComponent,
  type TreeNode,
  type Unit,
  UQC_CODES,
  validateGroup,
  validateLedger,
  validateStockItem,
  validateUnit,
  ZERO,
} from "@distro/core";
import { childOf, childrenOf, findAll, textOf, type XmlNode } from "../xml.ts";
import { type ExternalKind, type IdLinker, nameLink } from "./external-ids.ts";
import type { IssueLog } from "./issues.ts";
import {
  amount,
  creditDays,
  date,
  flag,
  percentBp,
  periodEnd,
  quantityWithUnit,
  rateWithUnit,
  reference,
  toSide,
} from "./values.ts";

export interface ImportedMasters {
  readonly groups: Group[];
  readonly tree: GroupTree;
  readonly ledgers: Map<string, Ledger>;
  readonly units: Map<string, Unit>;
  readonly stockGroups: Map<string, StockGroup>;
  readonly stockCategories: Map<string, StockCategory>;
  readonly godowns: Map<string, Godown>;
  readonly items: Map<string, StockItem>;
  readonly batches: Map<string, Batch>;
}

/** Name of a master: the attribute, or the first name in its language list. */
export function masterName(node: XmlNode): string {
  return node.attributes.NAME || textOf(node, "NAME") || namesOf(node)[0] || "";
}

function namesOf(node: XmlNode): string[] {
  const language = childOf(node, "LANGUAGENAME.LIST");
  return language ? findAll(language, "NAME").map((n) => n.text) : [];
}

function aliasOf(node: XmlNode): { alias?: string } {
  const name = nameKey(masterName(node));
  const alias = namesOf(node).find((n) => n !== "" && nameKey(n) !== name);
  return alias === undefined ? {} : { alias };
}

/** The key that identifies a Tally object: its GUID, or its name when there is none. */
export function externalKey(node: XmlNode): string {
  return textOf(node, "GUID") ?? node.attributes.REMOTEID ?? nameLink(masterName(node));
}

/** Finds records by name, as Tally refers to everything by name. */
export function byName<
  T extends { readonly id: string; readonly name: string; readonly alias?: string },
>(source: Iterable<T>): Map<string, T> {
  const records = [...source];
  const names = new Map<string, T>();
  for (const record of records) {
    if (record.alias !== undefined) names.set(nameKey(record.alias), record);
  }
  for (const record of records) names.set(nameKey(record.name), record);
  return names;
}

function importGroups(root: XmlNode, linker: IdLinker, log: IssueLog): Group[] {
  const groups = createDefaultGroups({ next: () => "" });
  // Our predefined groups are linked by Tally's exact names, so they keep their ids.
  const idByKey = new Map<string, string>();
  const byGroupName = new Map<string, Group>();
  for (const group of groups) {
    const standard = PREDEFINED_GROUPS[group.predefined ?? "capitalAccount"];
    const id = linker.idFor("group", `name:${nameKey(standard.name)}`);
    idByKey.set(group.predefined ?? "", id);
    const parentId = standard.parent === null ? null : (idByKey.get(standard.parent) ?? null);
    byGroupName.set(nameKey(group.name), { ...group, id, parentId });
  }
  const names = nameIndex(byGroupName.values());
  let waiting = findAll(root, "GROUP").filter((g) => !byGroupName.has(nameKey(masterName(g))));
  // Parents may come after their children, so go round until nothing more can be placed.
  while (waiting.length > 0) {
    const later: XmlNode[] = [];
    for (const node of waiting) {
      const name = masterName(node);
      const parentName = reference(node, "PARENT");
      const parent = parentName === undefined ? undefined : byGroupName.get(nameKey(parentName));
      if (parentName !== undefined && !parent) {
        later.push(node);
        continue;
      }
      const revenue = flag(node, "ISREVENUE");
      const debit = flag(node, "ISDEEMEDPOSITIVE");
      const own: Nature = revenue
        ? debit
          ? "Expenses"
          : "Income"
        : debit
          ? "Assets"
          : "Liabilities";
      const group: Group = {
        id: linker.idFor("group", externalKey(node), masterName(node)),
        name,
        ...aliasOf(node),
        parentId: parent?.id ?? null,
        nature: parent?.nature ?? own,
        affectsGrossProfit: parent?.affectsGrossProfit ?? flag(node, "AFFECTSGROSSPROFIT"),
      };
      const checked = validateGroup(group, [...names.alike(group), ...(parent ? [parent] : [])]);
      if (checked.ok) {
        byGroupName.set(nameKey(name), group);
        names.add(group);
      } else log.add("error", "GROUP_REJECTED", `GROUP "${name}"`, describe(checked.error));
    }
    if (later.length === waiting.length) {
      for (const node of later) {
        log.add("error", "PARENT_NOT_FOUND", `GROUP "${masterName(node)}"`, textOf(node, "PARENT"));
      }
      break;
    }
    waiting = later;
  }
  return [...byGroupName.values()];
}

export const describe = (errors: readonly { readonly code: string }[]): string =>
  errors.map((e) => JSON.stringify(e)).join("; ");

function importTree<N extends TreeNode>(
  root: XmlNode,
  tag: string,
  kind: ExternalKind,
  linker: IdLinker,
  log: IssueLog,
  build: (node: XmlNode, base: TreeNode) => N,
): Map<string, N> {
  const nodes = findAll(root, tag).filter((n) => masterName(n) !== "");
  const idByName = new Map(
    nodes.map(
      (n) => [nameKey(masterName(n)), linker.idFor(kind, externalKey(n), masterName(n))] as const,
    ),
  );
  const result = new Map<string, N>();
  for (const node of nodes) {
    const name = masterName(node);
    const parentName = reference(node, "PARENT");
    const parentId = parentName === undefined ? null : (idByName.get(nameKey(parentName)) ?? null);
    if (parentName !== undefined && parentId === null) {
      log.add("warning", "PARENT_NOT_FOUND", `${tag} "${name}"`, parentName);
    }
    const id = linker.idFor(kind, externalKey(node), masterName(node));
    result.set(id, build(node, { id, name, ...aliasOf(node), parentId }));
  }
  return result;
}

const REGISTRATION: Readonly<Record<string, RegistrationType>> = {
  regular: "regular",
  composition: "composition",
  unregistered: "unregistered",
  consumer: "consumer",
  "unregistered/consumer": "unregistered",
  sez: "sez",
  "regular - sez": "sez",
};

const stateCodeByName = new Map(
  GST_STATES.map((s) => [nameKey(s.name).replace("&", "and"), s.code]),
);

/** First non-empty value of any of these tags, on the ledger or its newer dated detail lists. */
function detail(
  node: XmlNode,
  lists: readonly string[],
  tags: readonly string[],
): string | undefined {
  // The last dated entry is the one in force.
  const places = [...lists.flatMap((l) => childrenOf(node, l).slice(-1)), node];
  for (const place of places) {
    for (const tag of tags) {
      const value = reference(place, tag);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

function partyDetails(node: XmlNode, company: Company, name: string, log: IssueLog): PartyDetails {
  const gstLists = ["LEDGSTREGDETAILS.LIST"];
  const mailLists = ["LEDMAILINGDETAILS.LIST"];
  const gstin = detail(node, gstLists, ["GSTIN", "PARTYGSTIN"])?.toUpperCase();
  const typeName = detail(node, gstLists, ["GSTREGISTRATIONTYPE"]);
  const known = typeName === undefined ? undefined : REGISTRATION[nameKey(typeName)];
  if (typeName !== undefined && known === undefined) {
    log.add("warning", "REGISTRATION_TYPE_UNKNOWN", `LEDGER "${name}"`, typeName);
  }
  const stateName = detail(
    node,
    [...gstLists, ...mailLists],
    ["PLACEOFSUPPLY", "STATE", "LEDSTATENAME"],
  );
  const named = stateName && stateCodeByName.get(nameKey(stateName).replace("&", "and"));
  const fromGstin = gstin && gstState(gstin.slice(0, 2)) ? gstin.slice(0, 2) : undefined;
  const stateCode = fromGstin ?? named;
  if (stateCode === undefined) {
    log.add("warning", "STATE_MISSING", `LEDGER "${name}"`, "Company's own state used");
  }
  const address = findAll(node, "ADDRESS")
    .map((a) => a.text)
    .filter((a) => a !== "");
  const optional = {
    gstin,
    pan: detail(node, [], ["INCOMETAXNUMBER"])?.toUpperCase(),
    address: address.length > 0 ? address.join("\n") : undefined,
    pincode: detail(node, mailLists, ["PINCODE"]),
    phone: detail(node, [], ["LEDGERMOBILE", "LEDGERPHONE"]),
    email: detail(node, [], ["EMAIL"]),
  };
  return {
    registrationType: known ?? (gstin === undefined ? "unregistered" : "regular"),
    stateCode: stateCode ?? company.stateCode,
    ...(Object.fromEntries(
      Object.entries(optional).filter(([, v]) => v !== undefined),
    ) as Partial<PartyDetails>),
  };
}

/**
 * Remembers records by name and alias. Checking a new one only against those that share a name
 * keeps the import of a large company quick.
 */
function nameIndex<T extends Named>(records: Iterable<T> = []) {
  const byKey = new Map<string, Set<T>>();
  const keysOf = (r: Named) => [r.name, r.alias ?? ""].map(nameKey).filter((k) => k !== "");
  const add = (record: T) => {
    for (const key of keysOf(record)) byKey.set(key, (byKey.get(key) ?? new Set()).add(record));
  };
  for (const record of records) add(record);
  return {
    add,
    alike: (record: Named): T[] => keysOf(record).flatMap((key) => [...(byKey.get(key) ?? [])]),
  };
}

const TAX_HEADS: readonly (readonly [RegExp, TaxComponent])[] = [
  [/^(cgst|central tax)$/i, "CGST"],
  [/^(sgst|utgst|sgst\/utgst|state tax|state cess)$/i, "SGST"],
  [/^(igst|integrated tax)$/i, "IGST"],
  [/^cess$/i, "CESS"],
];

/**
 * What a tax or round-off ledger is for. Tally uses one ledger for input and output tax if the
 * user wishes, so the direction is taken from the name and otherwise assumed to be output.
 */
function purposeOf(node: XmlNode, name: string): LedgerPurpose | undefined {
  const head = textOf(node, "GSTDUTYHEAD");
  if (head !== undefined) {
    const component = TAX_HEADS.find(([pattern]) => pattern.test(head))?.[1];
    if (component === undefined) return undefined;
    const direction = /\b(input|itc|purchase|receivable)\b/i.test(name) ? "input" : "output";
    return { kind: "tax", component, direction };
  }
  const isRoundOff =
    textOf(node, "ROUNDINGMETHOD") !== undefined || /^round(ed|ing)?[ -]*off/i.test(name);
  return isRoundOff ? { kind: "round-off" } : undefined;
}

function openingBills(node: XmlNode, booksBeginOn: DateOnly): OpeningBill[] {
  return childrenOf(node, "BILLALLOCATIONS.LIST").flatMap((bill) => {
    const value = amount(bill, "OPENINGBALANCE");
    const ref = textOf(bill, "NAME");
    if (!value || ref === undefined) return [];
    const billDate = date(bill, "BILLDATE") ?? booksBeginOn;
    const dueDate = periodEnd(bill, "BILLCREDITPERIOD", billDate);
    return [{ ref, date: billDate, ...(dueDate ? { dueDate } : {}), ...toSide(value) }];
  });
}

function importLedgers(
  root: XmlNode,
  company: Company,
  tree: GroupTree,
  linker: IdLinker,
  log: IssueLog,
): Map<string, Ledger> {
  const groups = byName(tree.byId.values());
  const names = nameIndex<Ledger>();
  const ledgers = new Map<string, Ledger>();
  for (const node of findAll(root, "LEDGER")) {
    const name = masterName(node);
    const record = `LEDGER "${name}"`;
    // Tally's own "Profit & Loss A/c" is computed in our books, never a ledger.
    if (nameKey(name) === "profit & loss a/c") {
      if (amount(node, "OPENINGBALANCE")) {
        log.add("error", "OPENING_PROFIT_NOT_IMPORTED", record, textOf(node, "OPENINGBALANCE"));
      }
      continue;
    }
    log.attempt(record, () => {
      const parentName = reference(node, "PARENT") ?? "";
      const group = groups.get(nameKey(parentName));
      if (!group) {
        log.add("error", "GROUP_NOT_FOUND", record, parentName);
        return;
      }
      const isParty = isUnder(tree, group.id, "sundryDebtors", "sundryCreditors");
      const opening = amount(node, "OPENINGBALANCE");
      const days = creditDays(node, "BILLCREDITPERIOD");
      const limit = amount(node, "CREDITLIMIT");
      const purpose = purposeOf(node, name);
      const bills = isParty ? openingBills(node, company.booksBeginOn) : [];
      const ledger: Ledger = {
        id: linker.idFor("ledger", externalKey(node), masterName(node)),
        name,
        ...aliasOf(node),
        groupId: group.id,
        billWise: isParty && flag(node, "ISBILLWISEON"),
        ...(opening ? { opening: toSide(opening) } : {}),
        ...(bills.length > 0 ? { openingBills: bills } : {}),
        ...(days === undefined ? {} : { creditDays: days }),
        ...(limit ? { creditLimit: toSide(limit).amount } : {}),
        ...(purpose ? { purpose } : {}),
        ...(isParty ? { party: partyDetails(node, company, name, log) } : {}),
      };
      const checked = validateLedger(ledger, tree, names.alike(ledger));
      // The ledger is kept even with a bad GSTIN, or its balances would vanish from the books.
      if (!checked.ok) log.add("warning", "LEDGER_NEEDS_FIXING", record, describe(checked.error));
      ledgers.set(ledger.id, ledger);
      names.add(ledger);
    });
  }
  return ledgers;
}

function importUnits(root: XmlNode, linker: IdLinker, log: IssueLog): Map<string, Unit> {
  const units = new Map<string, Unit>();
  const names = new Map<string, Unit>();
  const nodes = findAll(root, "UNIT").filter((n) => masterName(n) !== "");
  const isCompound = (n: XmlNode) => textOf(n, "ADDITIONALUNITS") !== undefined;
  for (const node of [...nodes.filter((n) => !isCompound(n)), ...nodes.filter(isCompound)]) {
    const name = masterName(node);
    const record = `UNIT "${name}"`;
    log.attempt(record, () => {
      const id = linker.idFor("unit", externalKey(node), masterName(node));
      const idOf = (tag: string) => names.get(nameKey(textOf(node, tag) ?? ""))?.id ?? "";
      let unit: Unit;
      if (isCompound(node)) {
        unit = {
          kind: "compound",
          id,
          name,
          mainUnitId: idOf("BASEUNITS"),
          subUnitId: idOf("ADDITIONALUNITS"),
          subPerMain: Number(/^\d+$/.exec(textOf(node, "CONVERSION") ?? "")?.[0] ?? 0),
        };
      } else {
        const code = textOf(node, "GSTREPUOM")?.split("-")[0]?.trim().toUpperCase() ?? "";
        if (!UQC_CODES.has(code)) log.add("warning", "UNIT_CODE_MISSING", record, "OTH used");
        const formalName = textOf(node, "ORIGINALNAME");
        unit = {
          kind: "simple",
          id,
          name,
          ...(formalName === undefined ? {} : { formalName }),
          decimals: Number(/^\d$/.exec(textOf(node, "DECIMALPLACES") ?? "0")?.[0] ?? 0),
          uqc: UQC_CODES.has(code) ? code : "OTH",
        };
      }
      const checked = validateUnit(unit, units);
      if (checked.ok) {
        units.set(id, unit);
        names.set(nameKey(name), unit);
      } else log.add("error", "UNIT_REJECTED", record, describe(checked.error));
    });
  }
  return units;
}

const TAXABILITY: Readonly<Record<string, Taxability>> = {
  taxable: "taxable",
  "nil rated": "nilRated",
  exempt: "exempt",
  "non-gst": "nonGst",
};

function taxRates(node: XmlNode, booksBeginOn: DateOnly): ItemTaxRate[] {
  const rates = new Map<DateOnly, ItemTaxRate>();
  for (const details of childrenOf(node, "GSTDETAILS.LIST")) {
    const from = date(details, "APPLICABLEFROM") ?? booksBeginOn;
    const taxability = TAXABILITY[nameKey(textOf(details, "TAXABILITY") ?? "")];
    if (!taxability) continue;
    const byHead = new Map<string, number>();
    for (const row of findAll(details, "RATEDETAILS.LIST")) {
      const head = TAX_HEADS.find(([p]) => p.test(textOf(row, "GSTRATEDUTYHEAD") ?? ""))?.[1];
      const bp = percentBp(row, "GSTRATE");
      if (head && bp !== undefined && !byHead.has(head)) byHead.set(head, bp);
    }
    const halves = (byHead.get("CGST") ?? 0) + (byHead.get("SGST") ?? 0);
    const rateBp = taxability === "taxable" ? (byHead.get("IGST") ?? halves) : 0;
    const cessBp = taxability === "taxable" ? (byHead.get("CESS") ?? 0) : 0;
    rates.set(from, { from, taxability, rateBp, ...(cessBp > 0 ? { cessBp } : {}) });
  }
  return [...rates.values()];
}

export const MAIN_GODOWN = "Main Location";

function importItems(
  root: XmlNode,
  company: Company,
  masters: Omit<ImportedMasters, "items" | "batches">,
  batchFor: BatchFinder,
  linker: IdLinker,
  log: IssueLog,
): Map<string, StockItem> {
  const units = byName(masters.units.values());
  const groups = byName(masters.stockGroups.values());
  const categories = byName(masters.stockCategories.values());
  const godowns = byName(masters.godowns.values());
  const items = new Map<string, StockItem>();
  const names = nameIndex<StockItem>();
  for (const node of findAll(root, "STOCKITEM")) {
    const name = masterName(node);
    const record = `STOCKITEM "${name}"`;
    log.attempt(record, () => {
      const unit = units.get(nameKey(reference(node, "BASEUNITS") ?? ""));
      if (!unit || unit.kind === "compound") {
        log.add(
          "error",
          unit ? "COMPOUND_UNIT_NOT_SUPPORTED" : "UNIT_NOT_FOUND",
          record,
          textOf(node, "BASEUNITS"),
        );
        return;
      }
      const id = linker.idFor("item", externalKey(node), masterName(node));
      const alternate = units.get(nameKey(reference(node, "ADDITIONALUNITS") ?? ""));
      const whole = (tag: string) => Number(/^\d+/.exec(textOf(node, tag) ?? "1")?.[0] ?? 1);
      const tracksBatches = flag(node, "ISBATCHWISEON");
      const tracksExpiry =
        tracksBatches && (flag(node, "HASMFGDATE") || flag(node, "ISPERISHABLEON"));
      const method = textOf(node, "COSTINGMETHOD") ?? "Avg. Cost";
      if (!/^(avg|fifo)/i.test(method)) {
        log.add("warning", "COSTING_METHOD_NOT_SUPPORTED", record, `${method}: average used`);
      }
      const group = groups.get(nameKey(reference(node, "PARENT") ?? ""));
      const category = categories.get(nameKey(reference(node, "CATEGORY") ?? ""));
      const details = childrenOf(node, "GSTDETAILS.LIST").at(-1);
      const hsn = (details && textOf(details, "HSNCODE")) ?? findAll(node, "HSNCODE").at(-1)?.text;
      const rates = taxRates(node, company.booksBeginOn);
      if (rates.length === 0) {
        log.add("warning", "GST_RATE_MISSING", record, "Set a GST rate before selling this item");
      }
      const base = {
        id,
        name,
        ...aliasOf(node),
        ...(group ? { stockGroupId: group.id } : {}),
        ...(category ? { stockCategoryId: category.id } : {}),
        baseUnitId: unit.id,
        // Tally: DENOMINATOR base units equal CONVERSION alternate units.
        ...(alternate
          ? {
              alternateUnit: {
                unitId: alternate.id,
                alternate: quantity(whole("CONVERSION") * 1000),
                base: quantity(whole("DENOMINATOR") * 1000),
              },
            }
          : {}),
        ...(hsn ? { hsn } : {}),
        taxRates: rates,
        tracksBatches,
        tracksExpiry,
        valuation: /^fifo/i.test(method) ? ("fifo" as const) : ("average" as const),
      };
      const opening: OpeningStock[] = [];
      const allocations = childrenOf(node, "BATCHALLOCATIONS.LIST");
      for (const part of allocations.length > 0 ? allocations : [node]) {
        const held = quantityWithUnit(part, "OPENINGBALANCE");
        if (!held || held.quantity === 0) continue;
        const godownName = reference(part, "GODOWNNAME") ?? MAIN_GODOWN;
        const godown = godowns.get(nameKey(godownName));
        if (!godown) {
          log.add("error", "GODOWN_NOT_FOUND", record, godownName);
          continue;
        }
        const batchId = batchFor(base, part, company.booksBeginOn);
        opening.push({
          godownId: godown.id,
          ...(batchId === undefined ? {} : { batchId }),
          quantity: held.quantity,
          value: negate(amount(part, "OPENINGVALUE") ?? ZERO),
        });
      }
      const price = childrenOf(node, "STANDARDPRICELIST.LIST").at(-1);
      const cost = childrenOf(node, "STANDARDCOSTLIST.LIST").at(-1);
      const standardPrice = price && rateWithUnit(price, "RATE")?.rate;
      const standardCost = cost && rateWithUnit(cost, "RATE")?.rate;
      const item: StockItem = {
        ...base,
        ...(standardPrice === undefined ? {} : { standardPrice }),
        ...(standardCost === undefined ? {} : { standardCost }),
        ...(opening.length > 0 ? { opening } : {}),
      };
      const checked = validateStockItem(item, {
        ...masters,
        items: new Map(names.alike(item).map((i) => [i.id, i])),
      });
      if (!checked.ok && rates.length > 0) {
        log.add("warning", "ITEM_NEEDS_FIXING", record, describe(checked.error));
      }
      items.set(id, item);
      names.add(item);
    });
  }
  return items;
}

/** Finds or creates the batch named in an allocation. Undefined when the item has no batches. */
export type BatchFinder = (
  item: Pick<StockItem, "id" | "tracksBatches">,
  allocation: XmlNode,
  on: DateOnly,
) => string | undefined;

/** Tally has no batch masters: batches appear where goods first come in. */
function createBatchFinder(batches: Map<string, Batch>, linker: IdLinker): BatchFinder {
  return (item, allocation, on) => {
    if (!item.tracksBatches) return undefined;
    const number = textOf(allocation, "BATCHNAME") ?? "Primary Batch";
    const id = linker.idFor("batch", `${item.id}|${nameKey(number)}`);
    const known = batches.get(id);
    const manufacturedOn = date(allocation, "MFDON") ?? known?.manufacturedOn;
    const expiresOn =
      periodEnd(allocation, "EXPIRYPERIOD", manufacturedOn ?? on) ?? known?.expiresOn;
    batches.set(id, {
      id,
      itemId: item.id,
      number,
      ...(manufacturedOn ? { manufacturedOn } : {}),
      ...(expiresOn ? { expiresOn } : {}),
    });
    return id;
  };
}

/** Reads every master in the file. Problems go to the log; the rest is still imported. */
export function importMasters(
  root: XmlNode,
  company: Company,
  linker: IdLinker,
  log: IssueLog,
): { readonly masters: ImportedMasters; readonly batchFor: BatchFinder } {
  const groups = importGroups(root, linker, log);
  const tree = buildGroupTree(groups);
  const ledgers = importLedgers(root, company, tree, linker, log);
  const units = importUnits(root, linker, log);
  const plain = (_: XmlNode, base: TreeNode) => base;
  const stockGroups = importTree(root, "STOCKGROUP", "stockGroup", linker, log, plain);
  const stockCategories = importTree(root, "STOCKCATEGORY", "stockCategory", linker, log, plain);
  const read = importTree(root, "GODOWN", "godown", linker, log, (node, base) => {
    // Which of these means "their stock with us" needs a real sample; until then ask the user.
    if (flag(node, "ISEXTERNAL") || flag(node, "ISINTERNAL")) {
      log.add(
        "warning",
        "THIRD_PARTY_GODOWN",
        `GODOWN "${base.name}"`,
        "Imported as our own stock",
      );
    }
    return { ...base, isDefault: false, thirdParty: false };
  });
  const godowns = new Map<string, Godown>(read);
  const first =
    byName(godowns.values()).get(nameKey(MAIN_GODOWN)) ??
    [...godowns.values()].find((g) => !g.thirdParty);
  const main: Godown = first
    ? { ...first, isDefault: true }
    : {
        id: linker.idFor("godown", `name:${nameKey(MAIN_GODOWN)}`),
        name: MAIN_GODOWN,
        parentId: null,
        isDefault: true,
        thirdParty: false,
      };
  godowns.set(main.id, main);
  const batches = new Map<string, Batch>();
  const batchFor = createBatchFinder(batches, linker);
  const found = { groups, tree, ledgers, units, stockGroups, stockCategories, godowns };
  const items = importItems(root, company, found, batchFor, linker, log);
  return { masters: { ...found, items, batches }, batchFor };
}
