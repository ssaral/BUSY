/** Companies and their masters, stored as versioned JSON that the engine has already checked. */
import {
  assembleMasters,
  type Company,
  type CompanyMasters,
  type MasterChange,
  type MasterRecord,
  nameKey,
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

/** A company's masters, and the revision they were read at. */
export interface StoredMasters extends CompanyMasters {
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

/** Makes changes that are checked against the company's other records take turns. */
export async function lockCompany(scope: Scope): Promise<void> {
  await scope.sql.query(`select 1 from ${S}.${N.company} where id = $1 for no key update`, [
    scope.companyId,
  ]);
}

/** Makes documents that use up the same party's orders and notes take turns. */
export async function lockParties(scope: Scope, ledgerIds: readonly string[]): Promise<void> {
  await scope.sql.query(
    `select 1 from ${S}.${N.master} where company_id = $1 and kind = 'ledger' and id = any($2::uuid[])
     order by id for no key update`,
    [scope.companyId, ledgerIds],
  );
}

/** Changes whenever the company's settings or any master changes. Undefined if there is no such company. */
export async function mastersRevision(scope: Scope): Promise<number | undefined> {
  const [row] = await scope.sql.query<{ revision: number }>(
    `select masters_revision as revision from ${S}.${N.company} where id = $1`,
    [scope.companyId],
  );
  return row?.revision;
}

export async function loadMasters(scope: Scope): Promise<StoredMasters | undefined> {
  const [found] = await scope.sql.query<{ company: Company; revision: number }>(
    `select data as company, masters_revision as revision from ${S}.${N.company} where id = $1`,
    [scope.companyId],
  );
  if (!found) return undefined;
  const rows = await scope.sql.query<MasterRecord>(
    `select kind, version, data from ${S}.${N.master} where company_id = $1 order by kind, name_key, id`,
    [scope.companyId],
  );
  return { ...assembleMasters(found.company, rows), revision: found.revision };
}

/** Names must be unique within a kind; batch numbers only within their item. */
function naming({ kind, data }: MasterChange) {
  if (kind === "batch") return { scope: `batch:${data.itemId}`, key: nameKey(data.number) };
  return { scope: kind, key: "name" in data ? nameKey(data.name) : null };
}

const rowsOf = (records: readonly MasterChange[]) =>
  JSON.stringify(
    records.map((record) => {
      const { kind, data } = record;
      const { scope, key } = naming(record);
      return { kind, id: data.id, name_scope: scope, name_key: key, data };
    }),
  );

export async function insertMasters(scope: Scope, records: readonly MasterChange[]): Promise<void> {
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
  record: MasterChange,
  expectedVersion: number,
): Promise<boolean> {
  const { scope: nameScope, key } = naming(record);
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
