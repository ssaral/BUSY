/** Connecting to a real PostgreSQL server. */
import pg from "pg";
import { N } from "./names.ts";
import { actAs, DATE, type Database, INT8, parseBigint, type Sql } from "./sql.ts";

const types: pg.CustomTypesConfig = {
  getTypeParser: ((oid: number, format?: "text" | "binary") => {
    if (oid === INT8) return parseBigint;
    // Dates stay as YYYY-MM-DD text, so no time zone can move them (R17).
    if (oid === DATE) return (text: string) => text;
    return pg.types.getTypeParser(oid, format as "text");
  }) as pg.CustomTypesConfig["getTypeParser"],
};

const sqlOf = (client: pg.ClientBase): Sql => ({
  async query(text, values = []) {
    const result = await client.query(text, [...values]);
    return result.rows;
  },
});

export function connectPostgres(
  url: string,
  options: { readonly maxConnections?: number } = {},
): Database {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.maxConnections ?? 10,
    statement_timeout: 30_000,
    idle_in_transaction_session_timeout: 30_000,
    types,
  });
  // An idle connection that drops must not bring the whole server down.
  pool.on("error", () => {});
  return {
    async transaction(actor, work) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("begin");
        const sql = sqlOf(client);
        await actAs(sql, actor, N.appRole);
        const result = await work(sql);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => {
          broken = true;
        });
        throw error;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

/** One connection as the schema's owner. Only for migrations, maintenance and tests. */
export async function openOwner(url: string): Promise<{ sql: Sql; close(): Promise<void> }> {
  const client = new pg.Client({ connectionString: url, types });
  await client.connect();
  return { sql: sqlOf(client), close: () => client.end() };
}
