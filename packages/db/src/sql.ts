/** The small interface the rest of the code uses to reach PostgreSQL (ADR 0012). */

export type SqlValue =
  | string
  | number
  | boolean
  | null
  | readonly string[]
  | readonly (number | null)[]
  | readonly (string | null)[];

export interface Sql {
  /** Runs one statement. Values always travel separately as $1, $2 and so on, never in the text. */
  query<Row = Record<string, unknown>>(text: string, values?: readonly SqlValue[]): Promise<Row[]>;
}

/** Who is acting. Set on the transaction, where row-level security and the audit trail read it. */
export interface Actor {
  readonly tenantId: string;
  readonly userId: string;
  readonly deviceId?: string;
}

export interface Database {
  /**
   * Runs work in one transaction as the application role. With an actor, only that tenant's rows
   * exist. With null, no tenant's rows do, which is all that signing in needs.
   */
  transaction<T>(actor: Actor | null, work: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** PostgreSQL type numbers we convert ourselves. */
export const INT8 = 20;
export const DATE = 1082;

/** bigint columns hold paise and thousandths. Anything past the safe range is an error, not a rounding. */
export function parseBigint(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new RangeError(`Number out of safe range: ${text}`);
  return value;
}

/** Applies the actor to an open transaction. */
export async function actAs(sql: Sql, actor: Actor | null, role: string): Promise<void> {
  await sql.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true),
            set_config('app.device_id', $3, true)`,
    [actor?.tenantId ?? "", actor?.userId ?? "", actor?.deviceId ?? ""],
  );
  await sql.query(`set local role ${role}`);
}

/** The SQLSTATE of a database error, if it is one. */
export function sqlState(error: unknown): string | undefined {
  const code =
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}
export const UNIQUE_VIOLATION = "23505";
/** Raised by our own triggers. */
export const VERSION_CONFLICT = "DS409";
export const RULE_BROKEN = "DS422";
