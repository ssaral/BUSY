/**
 * A fresh database for each test file. Normally PostgreSQL running inside the test process, with
 * nothing installed, hosted or written to disk. With TEST_DATABASE_URL set, as in CI, the same
 * tests run on that server instead, in a temporary database that is dropped afterwards.
 */
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { migrate } from "./migrate.ts";
import { N } from "./names.ts";
import { connectPostgres, openOwner } from "./postgres.ts";
import { actAs, DATE, type Database, INT8, parseBigint, type Sql, type SqlValue } from "./sql.ts";

export interface TestDatabase extends Database {
  /** Runs as the owner, past every protection. For arranging and inspecting tests only. */
  readonly owner: Sql;
}

export function createTestDatabase(): Promise<TestDatabase> {
  const url = process.env.TEST_DATABASE_URL;
  return url ? onServer(url) : inProcess();
}

async function onServer(url: string): Promise<TestDatabase> {
  const name = `test_${crypto.randomUUID().replaceAll("-", "")}`;
  const server = await openOwner(url);
  await server.sql.query(`create database ${name}`);
  const target = new URL(url);
  target.pathname = `/${name}`;
  const owner = await openOwner(target.href);
  await migrate(owner.sql);
  const database = connectPostgres(target.href);
  return {
    owner: owner.sql,
    transaction: database.transaction,
    async close() {
      await database.close();
      await owner.close();
      await server.sql.query(`drop database ${name} with (force)`);
      await server.close();
    },
  };
}

async function inProcess(): Promise<TestDatabase> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = await PGlite.create({
    parsers: { [INT8]: parseBigint, [DATE]: (text: string) => text },
  });
  const sqlOf = (target: PGlite | Transaction): Sql => ({
    async query<Row>(text: string, values: readonly SqlValue[] = []) {
      const result = await target.query<Row>(text, [...values]);
      return result.rows;
    },
  });
  const owner = sqlOf(db);
  await migrate(owner);
  return {
    owner,
    transaction: (actor, work) =>
      db.transaction(async (tx) => {
        const sql = sqlOf(tx);
        await actAs(sql, actor, N.appRole);
        return work(sql);
      }) as ReturnType<typeof work>,
    close: () => db.close(),
  };
}
