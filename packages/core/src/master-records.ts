/** All of a company's masters together: assembling them from records, and checking changes. */
import { type Batch, validateBatch } from "./batches.ts";
import type { Company } from "./company.ts";
import { type Godown, validateGodown } from "./godowns.ts";
import { buildGroupTree, type Group, validateGroup } from "./groups.ts";
import { type StockCategory, type StockGroup, validateTreeNode } from "./hierarchy.ts";
import { type Ledger, validateLedger } from "./ledgers.ts";
import type { Masters } from "./masters.ts";
import { checkName } from "./names.ts";
import { type PriceEntry, type PriceLevel, validatePriceEntry } from "./pricing.ts";
import { type StockItem, validateStockItem } from "./stock-items.ts";
import { type Unit, validateUnit } from "./units.ts";

export interface MasterTypes {
  group: Group;
  ledger: Ledger;
  unit: Unit;
  stockGroup: StockGroup;
  stockCategory: StockCategory;
  item: StockItem;
  godown: Godown;
  batch: Batch;
  priceLevel: PriceLevel;
  price: PriceEntry;
}
export type MasterKind = keyof MasterTypes;

/** In an order where each kind only refers to earlier ones. */
export const MASTER_KINDS = [
  "group",
  "priceLevel",
  "ledger",
  "unit",
  "stockGroup",
  "stockCategory",
  "godown",
  "item",
  "batch",
  "price",
] as const satisfies readonly MasterKind[];

/** One master as stored: what it is, how often it has changed, and its data. */
export type MasterRecord = {
  [K in MasterKind]: { readonly kind: K; readonly version: number; readonly data: MasterTypes[K] };
}[MasterKind];
export type MasterChange = {
  [K in MasterKind]: { readonly kind: K; readonly data: MasterTypes[K] };
}[MasterKind];

/** Everything the engine needs to know about a company. */
export interface CompanyMasters extends Masters {
  readonly stockGroups: ReadonlyMap<string, StockGroup>;
  readonly stockCategories: ReadonlyMap<string, StockCategory>;
  readonly priceLevels: ReadonlyMap<string, PriceLevel>;
  readonly prices: ReadonlyMap<string, PriceEntry>;
  /** Version of each master by id, for safe altering. */
  readonly versions: ReadonlyMap<string, number>;
}

/** Builds the lookups from stored records. */
export function assembleMasters(company: Company, records: Iterable<MasterRecord>): CompanyMasters {
  const versions = new Map<string, number>();
  const maps = Object.fromEntries(MASTER_KINDS.map((k) => [k, new Map()])) as unknown as {
    [K in MasterKind]: Map<string, MasterTypes[K]>;
  };
  for (const { kind, version, data } of records) {
    (maps[kind] as Map<string, unknown>).set(data.id, data);
    versions.set(data.id, version);
  }
  return {
    company,
    tree: buildGroupTree(maps.group.values()),
    ledgers: maps.ledger,
    units: maps.unit,
    items: maps.item,
    godowns: maps.godown,
    batches: maps.batch,
    stockGroups: maps.stockGroup,
    stockCategories: maps.stockCategory,
    priceLevels: maps.priceLevel,
    prices: maps.price,
    versions,
  };
}

/** The lookup that holds masters of one kind. */
export function mastersOfKind<K extends MasterKind>(
  masters: CompanyMasters,
  kind: K,
): ReadonlyMap<string, MasterTypes[K]> {
  const maps: { [P in MasterKind]: ReadonlyMap<string, MasterTypes[P]> } = {
    group: masters.tree.byId,
    ledger: masters.ledgers,
    unit: masters.units,
    stockGroup: masters.stockGroups,
    stockCategory: masters.stockCategories,
    item: masters.items,
    godown: masters.godowns,
    batch: masters.batches,
    priceLevel: masters.priceLevels,
    price: masters.prices,
  };
  return maps[kind];
}

/** Any problem with a master. `code` is stable; the other fields depend on it. */
export interface MasterError {
  readonly code: string;
  readonly [detail: string]: unknown;
}

/**
 * Fields that existing vouchers rely on. Changing one would silently change the meaning of
 * quantities or reports already recorded, so a new master is needed instead.
 */
const FIXED_FIELDS: { readonly [K in MasterKind]?: readonly (keyof MasterTypes[K])[] } = {
  group: ["nature", "affectsGrossProfit", "predefined"],
  item: ["baseUnitId", "tracksBatches"],
  batch: ["itemId"],
  godown: ["thirdParty"],
  price: ["itemId", "priceLevelId"],
};

const problems = (result: { ok: true } | { ok: false; error: readonly { code: string }[] }) =>
  result.ok ? [] : (result.error as unknown as MasterError[]);

/** Checks a new or altered master against all the others. Returns every problem. */
export function checkMasterChange(change: MasterChange, masters: CompanyMasters): MasterError[] {
  const { kind, data } = change;
  const errors: MasterError[] = [];
  const before = mastersOfKind(masters, kind).get(data.id) as Record<string, unknown> | undefined;
  if (before) {
    for (const field of (FIXED_FIELDS[kind] ?? []) as readonly string[]) {
      const after = (data as unknown as Record<string, unknown>)[field];
      if (before[field] !== after) errors.push({ code: "FIELD_CANNOT_CHANGE", field });
    }
  } else if (kind === "group" && data.predefined !== undefined) {
    errors.push({ code: "PREDEFINED_GROUP_CHANGED", key: data.predefined });
  }
  switch (kind) {
    case "group":
      return [...errors, ...problems(validateGroup(data, masters.tree.byId.values()))];
    case "ledger":
      if (data.priceLevelId !== undefined && !masters.priceLevels.has(data.priceLevelId)) {
        errors.push({ code: "PRICE_LEVEL_NOT_FOUND", id: data.priceLevelId });
      }
      return [...errors, ...problems(validateLedger(data, masters.tree, masters.ledgers.values()))];
    case "unit":
      return [...errors, ...problems(validateUnit(data, masters.units))];
    case "stockGroup":
      return [...errors, ...problems(validateTreeNode(data, masters.stockGroups))];
    case "stockCategory":
      return [...errors, ...problems(validateTreeNode(data, masters.stockCategories))];
    case "item":
      (data.opening ?? []).forEach((stock, index) => {
        if (!masters.godowns.has(stock.godownId)) {
          errors.push({ code: "GODOWN_NOT_FOUND", index, godownId: stock.godownId });
        }
        if (stock.batchId !== undefined && masters.batches.get(stock.batchId)?.itemId !== data.id) {
          errors.push({ code: "BATCH_NOT_FOUND", index, batchId: stock.batchId });
        }
      });
      return [...errors, ...problems(validateStockItem(data, masters))];
    case "godown":
      // Choosing a new default is allowed; `mastersToSave` takes the mark off the old one.
      return [
        ...errors,
        ...problems(validateGodown(data, masters.godowns, { replacesDefault: true })),
      ];
    case "batch": {
      const item = masters.items.get(data.itemId);
      if (!item) return [...errors, { code: "ITEM_NOT_FOUND", itemId: data.itemId }];
      return [...errors, ...problems(validateBatch(data, item, masters.batches.values()))];
    }
    case "priceLevel":
      return [
        ...errors,
        ...(checkName(data, masters.priceLevels.values()) as unknown as MasterError[]),
      ];
    case "price": {
      const { priceLevels: levels, items, prices } = masters;
      const checked = validatePriceEntry(data, { levels, items, entries: prices.values() });
      return [...errors, ...problems(checked)];
    }
  }
}

/** The change itself, plus any other master that must change with it. */
export function mastersToSave(change: MasterChange, masters: CompanyMasters): MasterChange[] {
  if (change.kind !== "godown" || !change.data.isDefault) return [change];
  const old = [...masters.godowns.values()].filter((g) => g.isDefault && g.id !== change.data.id);
  return [
    change,
    ...old.map((g) => ({ kind: "godown" as const, data: { ...g, isDefault: false } })),
  ];
}
