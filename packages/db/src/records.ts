/** External ids, repeated requests and the audit trail. */
import type { Scope } from "./masters.ts";
import { N } from "./names.ts";
import type { Sql } from "./sql.ts";

const S = N.schema;

export interface StoredExternalId {
  readonly kind: string;
  readonly externalId: string;
  readonly id: string;
}

export async function loadExternalIds(scope: Scope): Promise<StoredExternalId[]> {
  return scope.sql.query<StoredExternalId>(
    `select kind, external_id as "externalId", id from ${S}.${N.externalId} where company_id = $1`,
    [scope.companyId],
  );
}

export async function saveExternalIds(
  scope: Scope,
  links: readonly StoredExternalId[],
): Promise<void> {
  await scope.sql.query(
    `insert into ${S}.${N.externalId} (tenant_id, company_id, kind, external_id, id)
     select $1, $2, r.kind, r."externalId", r.id
     from jsonb_to_recordset($3::jsonb) as r(kind text, "externalId" text, id uuid)
     on conflict do nothing`,
    [scope.tenantId, scope.companyId, JSON.stringify(links)],
  );
}

export interface SavedResponse {
  readonly userId: string;
  readonly fingerprint: string;
  readonly response: unknown;
}

/** The answer already given to a request with this key, so a retry never posts twice. */
export async function findRequest(sql: Sql, key: string): Promise<SavedResponse | undefined> {
  const [row] = await sql.query<SavedResponse>(
    `select user_id as "userId", fingerprint, response from ${S}.${N.request} where key = $1`,
    [key],
  );
  return row;
}

export async function saveRequest(
  sql: Sql,
  tenantId: string,
  key: string,
  saved: SavedResponse,
): Promise<void> {
  await sql.query(
    `insert into ${S}.${N.request} (tenant_id, key, user_id, fingerprint, response) values ($1, $2, $3, $4, $5::jsonb)`,
    [tenantId, key, saved.userId, saved.fingerprint, JSON.stringify(saved.response)],
  );
}

export interface AuditEntry {
  readonly position: number;
  readonly at: string;
  readonly userId: string;
  readonly deviceId: string | null;
  readonly action: "create" | "alter" | "cancel";
  readonly entity: string;
  readonly entityId: string;
  readonly before: unknown;
  readonly after: unknown;
}

export async function listAudit(
  sql: Sql,
  filter: {
    /** One company's entries, or null for people, invitations and devices, which have no company. */
    readonly companyId?: string | null;
    readonly entityId?: string;
    readonly before?: number;
    readonly limit: number;
  },
): Promise<AuditEntry[]> {
  return sql.query<AuditEntry>(
    `select position, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at, user_id as "userId",
       device_id as "deviceId", action, entity, entity_id as "entityId", before, after
     from ${S}.${N.audit}
     where ($5 or company_id is not distinct from $1::uuid) and ($2::text is null or entity_id = $2)
       and ($3::bigint is null or position < $3)
     order by position desc limit $4`,
    [
      filter.companyId ?? null,
      filter.entityId ?? null,
      filter.before ?? null,
      filter.limit,
      filter.companyId === undefined,
    ],
  );
}
