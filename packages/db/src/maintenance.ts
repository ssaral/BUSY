/** Checks and repairs that only the schema's owner can run. */
import { MIGRATIONS } from "./migrate.ts";
import { N } from "./names.ts";
import type { Sql } from "./sql.ts";

const S = N.schema;

/** Each finds rows that must not exist. Used after a restore; see docs/runbooks/restore.md. */
const PROBLEMS = {
  "voucher versions that do not balance": `
    select document_id from ${S}.${N.ledgerLine} group by company_id, document_id, version having sum(amount) <> 0`,
  "documents with a missing version": `
    select document_id from ${S}.${N.documentVersion} group by company_id, document_id having count(*) <> max(version)`,
  "documents whose latest version is not the current one": `
    select v.document_id from (
      select company_id, document_id, max(version) as version from ${S}.${N.documentVersion} group by company_id, document_id
    ) v left join ${S}.${N.documentHead} h on h.company_id = v.company_id and h.id = v.document_id
    where h.version is distinct from v.version`,
  "documents missing from the audit trail": `
    select h.id from ${S}.${N.documentHead} h
    where not exists (select 1 from ${S}.${N.audit} a where a.company_id = h.company_id and a.entity_id = h.id::text)`,
  "issued numbers above their series counter": `
    select h.id from ${S}.${N.documentHead} h
    join ${S}.${N.series} s on s.company_id = h.company_id and s.type = h.type and s.financial_year = h.financial_year
      and s.prefix = split_part(h.number, '/', 1)
    where h.own_number and split_part(h.number, '/', 3) ~ '^[0-9]{1,9}$' and split_part(h.number, '/', 3)::integer > s.last_used`,
} as const;

/** Returns what is wrong with the stored books, in plain words. Empty when everything is fine. */
export async function verifyBooks(owner: Sql): Promise<string[]> {
  const problems: string[] = [];
  const ran = await owner.query<{ id: string }>(`select id from ${S}.${N.migrations}`);
  const done = new Set(ran.map((m) => m.id));
  const missing = MIGRATIONS.filter((m) => !done.has(m.id)).map((m) => m.id);
  if (missing.length > 0) problems.push(`migrations not run: ${missing.join(", ")}`);
  for (const [name, query] of Object.entries(PROBLEMS)) {
    const [row] = await owner.query<{ count: number }>(
      `select count(*)::integer as count from (${query}) x`,
    );
    if (row && row.count > 0) problems.push(`${row.count} ${name}`);
  }
  return problems;
}

/** Sets a new password hash, unlocks the account and signs it out everywhere. False if there is no such user. */
export async function replacePassword(
  owner: Sql,
  email: string,
  passwordHash: string,
): Promise<boolean> {
  const [user] = await owner.query<{ id: string }>(
    `update ${S}.${N.user} set password_hash = $2, failed_logins = 0, locked_until = null where email = lower($1) returning id`,
    [email, passwordHash],
  );
  if (user) await owner.query(`delete from ${S}.${N.session} where user_id = $1`, [user.id]);
  return user !== undefined;
}
