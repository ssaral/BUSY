/** Database chores: `migrate`, `create-login` and `reset`. See docs/runbooks/database.md. */
import { migrate } from "./migrate.ts";
import { N } from "./names.ts";
import { openOwner } from "./postgres.ts";

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} first (see .env.example)`);
  return value;
};

const url = need("OWNER_DATABASE_URL");
const command = process.argv[2];
const owner = await openOwner(url);
try {
  if (command === "reset") {
    if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
      throw new Error("Refusing to reset a database that is not on this machine");
    }
    await owner.sql.query(`drop schema if exists ${N.schema} cascade`);
  }
  if (command === "migrate" || command === "reset") {
    const ran = await migrate(owner.sql);
    console.log(ran.length > 0 ? `Ran ${ran.join(", ")}` : "Nothing to migrate");
  } else if (command === "create-login") {
    // PostgreSQL quotes the name and password itself, so neither can break out of the statement.
    const [row] = await owner.sql.query<{ statement: string }>(
      "select format('create role %I login password %L in role %I', $1::text, $2::text, $3::text) as statement",
      [need("APP_DATABASE_USER"), need("APP_DATABASE_PASSWORD"), N.appRole],
    );
    if (row) await owner.sql.query(row.statement);
    console.log("Login created");
  } else {
    throw new Error("Use: migrate, create-login or reset");
  }
} finally {
  await owner.close();
}
