/** Companies and their masters, stored as versioned JSON that the engine has already checked. */
import {
  type Batch,
  buildGroupTree,
  type Company,
  type Godown,
  type Group,
  type Ledger,
  type Masters,
  nameKey,
  type PriceEntry,
  type PriceLevel,
  type StockCategory,
  type StockGroup,
  type StockItem,
  type Unit,
} from "@distro/core";
import { N } from "./names.ts";
import type { Sql } from "./sql.ts";

const S = N.schema;

/** One company of one organisation, inside an open transaction. */
export interface Scope {
  readonly sql: Sql;
  readonly tenantId: string;
  readonly companyId: string;
}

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
export const MASTER_KINDS = [
  "group",
  "ledger",
  "unit",
  "stockGroup",
  "stockCategory",
  "item",
  "godown",
  "batch",
  "priceLevel",
  "price",
] as const satisfies readonly MasterKind[];

export interface MasterRecord<K extends MasterKind = MasterKind> {
  readonly kind: K;
  readonly version: number;
  readonly data: MasterTypes[K];
}

/** Everything the engine needs to know about a company. */
export interface CompanyMasters extends Masters {
  readonly stockGroups: ReadonlyMap<string, StockGroup>;
  readonly stockCategories: ReadonlyMap<string, StockCategory>;
  readonly priceLevels: ReadonlyMap<string, PriceLevel>;
  readonly prices: ReadonlyMap<string, PriceEntry>;
  /** Version of each master, for safe altering. */
  readonly versions: ReadonlyMap<string, number>;
  readonly revision: number;
}

export interface CompanyRecord {
  readonly company: Company;
  readonly version: number;
}

export async function listCompanies(sql: Sql): Promise<CompanyRecord[]> {
  return sql.query<CompanyRecord>(
    `select data as company, version from ${S}.${N.company} order by data ->> 'legalName', id`,
  );
}

export async function insertCompany(sql: Sql, tenantId: string, company: Company): Promise<void> {
  await sql.query(
    `insert into ${S}.${N.company} (tenant_id, id, data) values ($1, $2, $3::jsonb)`,
    [tenantId, company.id, JSON.stringify(company)],
  );
}

/** Returns false when someone else changed it first. */
export async function updateCompany(
  sql: Sql,
  company: Company,
  expectedVersion: number,
): Promise<boolean> {
  const rows = await sql.query(
    `update ${S}.${N.company} set data = $2::jsonb, version = version + 1, masters_revision = masters_revision + 1
     where id = $1 and version = $3 returning id`,
    [company.id, JSON.stringify(company), expectedVersion],
  );
  return rows.length === 1;
}

/** Changes whenever the company's settings or any master changes. Undefined if there is no such company. */
export async function mastersRevision(scope: Scope): Promise<number | undefined> {
  const [row] = await scope.sql.query<{ revision: number }>(
    `select masters_revision as revision from ${S}.${N.company} where id = $1`,
    [scope.companyId],
  );
  return row?.revision;
}

export async function loadMasters(scope: Scope): Promise<CompanyMasters | undefined> {
  const [found] = await scope.sql.query<{ company: Company; revision: number }>(
    `select data as company, masters_revision as revision from ${S}.${N.company} where id = $1`,
    [scope.companyId],
  );
  if (!found) return undefined;
  const rows = await scope.sql.query<MasterRecord>(
    `select kind, version, data from ${S}.${N.master} where company_id = $1 order by kind, name_key, id`,
    [scope.companyId],
  );
  const versions = new Map<string, number>();
  const maps = Object.fromEntries(MASTER_KINDS.map((k) => [k, new Map()])) as unknown as {
    [K in MasterKind]: Map<string, MasterTypes[K]>;
  };
  for (const { kind, version, data } of rows) {
    (maps[kind] as Map<string, unknown>).set(data.id, data);
    versions.set(data.id, version);
  }
  return {
    company: found.company,
    revision: found.revision,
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

/** Names must be unique within a kind; batch numbers only within their item. */
function naming(kind: MasterKind, data: MasterTypes[MasterKind]) {
  if (kind === "batch") {
    const batch = data as Batch;
    return { scope: `batch:${batch.itemId}`, key: nameKey(batch.number) };
  }
  return { scope: kind, key: "name" in data ? nameKey(data.name) : null };
}

const rowsOf = (records: readonly Pick<MasterRecord, "kind" | "data">[]) =>
  JSON.stringify(
    records.map(({ kind, data }) => {
      const { scope, key } = naming(kind, data);
      return { kind, id: data.id, name_scope: scope, name_key: key, data };
    }),
  );

export async function insertMasters(
  scope: Scope,
  records: readonly Pick<MasterRecord, "kind" | "data">[],
): Promise<void> {
  if (records.length === 0) return;
  await scope.sql.query(
    `insert into ${S}.${N.master} (tenant_id, company_id, kind, id, name_scope, name_key, data)
     select $1, $2, r.kind, r.id, r.name_scope, r.name_key, r.data
     from jsonb_to_recordset($3::jsonb) as r(kind text, id uuid, name_scope text, name_key text, data jsonb)`,
    [scope.tenantId, scope.companyId, rowsOf(records)],
  );
}

/** Returns false when someone else changed it first. */
export async function updateMaster(
  scope: Scope,
  record: Pick<MasterRecord, "kind" | "data">,
  expectedVersion: number,
): Promise<boolean> {
  const { scope: nameScope, key } = naming(record.kind, record.data);
  const rows = await scope.sql.query(
    `update ${S}.${N.master} set data = $4::jsonb, name_scope = $5, name_key = $6, version = version + 1, updated_at = now()
     where company_id = $1 and kind = $2 and id = $3 and version = $7 returning id`,
    [
      scope.companyId,
      record.kind,
      record.data.id,
      JSON.stringify(record.data),
      nameScope,
      key,
      expectedVersion,
    ],
  );
  return rows.length === 1;
}
