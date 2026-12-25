/** Runs migrations that have not run yet. Forward only: never edit one after it is merged. */
import { firstSchema } from "./migrations/0001-first-schema.ts";
import { companyRevision } from "./migrations/0002-company-revision.ts";
import { saferPeople } from "./migrations/0003-safer-people.ts";
import { N } from "./names.ts";
import type { Sql } from "./sql.ts";

export interface Migration {
  readonly id: string;
  readonly statements: readonly string[];
}

export const MIGRATIONS: readonly Migration[] = [firstSchema, companyRevision, saferPeople];

/** Any fixed number works; it only has to be the same for every process that migrates. */
const LOCK = 724_511_903;

/** Returns the ids of the migrations it ran. Must be called as the schema's owner. */
export async function migrate(sql: Sql): Promise<string[]> {
  await sql.query("begin");
  try {
    await sql.query("select pg_advisory_xact_lock($1)", [LOCK]);
    await sql.query(`create schema if not exists ${N.schema}`);
    await sql.query(
      `create table if not exists ${N.schema}.${N.migrations} (id text primary key, ran_at timestamptz not null default now())`,
    );
    const done = await sql.query<{ id: string }>(`select id from ${N.schema}.${N.migrations}`);
    const ran = new Set(done.map((m) => m.id));
    const waiting = MIGRATIONS.filter((m) => !ran.has(m.id));
    for (const migration of waiting) {
      for (const statement of migration.statements) await sql.query(statement);
      await sql.query(`insert into ${N.schema}.${N.migrations} (id) values ($1)`, [migration.id]);
    }
    await sql.query("commit");
    return waiting.map((m) => m.id);
  } catch (error) {
    await sql.query("rollback");
    throw error;
  }
}
