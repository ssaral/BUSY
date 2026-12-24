/** Starts the API server from environment variables (see .env.example). */
import { randomBytes } from "node:crypto";
import { createUuidV7Generator } from "@distro/core";
import { connectPostgres } from "@distro/db";
import { buildApp } from "./app.ts";

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} first (see .env.example)`);
  return value;
};

const clock = { now: () => Date.now() };
const database = connectPostgres(need("DATABASE_URL"));
const app = await buildApp({
  database,
  clock,
  ids: createUuidV7Generator(clock, (length) => randomBytes(length)),
  webOrigin: need("WEB_ORIGIN"),
  allowSignUp: process.env.ALLOW_SIGNUP === "yes",
  trustProxy: process.env.TRUST_PROXY === "yes",
  logger: true,
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.close().then(() => database.close());
  });
}
await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? "127.0.0.1" });
