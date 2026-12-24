/** Test data: two organisations, each with the engine's sample company, under real UUIDs. */
import type { Masters } from "@distro/core";
import { sampleStockDocuments } from "../../core/src/sample-stock.fixture.ts";
import { testMasters } from "../../core/src/testing.ts";
import * as accounts from "./accounts.ts";
import type { AnyDocument } from "./documents.ts";
import {
  type CompanyMasters,
  insertCompany,
  insertMasters,
  loadMasters,
  type MasterRecord,
  type Scope,
} from "./masters.ts";
import type { Actor } from "./sql.ts";
import type { TestDatabase } from "./testing.ts";

/** Readable UUIDs for tests: a letter for the owner and a number. */
export const uuid = (n: number, owner = 1): string =>
  `${owner.toString(16).padStart(8, "0")}-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** Replaces the engine's short test ids (such as "soap") with UUIDs everywhere in some data. */
export function withUuids<T>(value: T, owner: number): T {
  const known = new Map<string, string>();
  const ids = [
    testMasters.company.id,
    ...testMasters.tree.byId.keys(),
    ...[
      testMasters.ledgers,
      testMasters.units,
      testMasters.items,
      testMasters.godowns,
      testMasters.batches,
    ].flatMap((m) => [...m.keys()]),
    ...sampleStockDocuments.map((d) => d.id),
  ];
  ids.forEach((id, i) => {
    if (!known.has(id)) known.set(id, uuid(1000 + i, owner));
  });
  // Names equal ids in the engine's test data, so names are left alone.
  const swap = (v: unknown, key: string): unknown => {
    if (Array.isArray(v)) return v.map((x) => swap(x, key));
    if (v !== null && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x, k)]));
    return typeof v === "string" && /(^id|Id)$/.test(key) && key !== "lineId"
      ? (known.get(v) ?? v)
      : v;
  };
  return swap(value, "") as T;
}

export const masterRecords = (m: Masters): Pick<MasterRecord, "kind" | "data">[] => [
  ...[...m.tree.byId.values()].map((data) => ({ kind: "group" as const, data })),
  ...[...m.ledgers.values()].map((data) => ({ kind: "ledger" as const, data })),
  ...[...m.units.values()].map((data) => ({ kind: "unit" as const, data })),
  ...[...m.items.values()].map((data) => ({ kind: "item" as const, data })),
  ...[...m.godowns.values()].map((data) => ({ kind: "godown" as const, data })),
  ...[...m.batches.values()].map((data) => ({ kind: "batch" as const, data })),
];

export interface Tenant {
  readonly actor: Actor;
  readonly companyId: string;
  readonly masters: CompanyMasters;
  readonly documents: AnyDocument[];
  /** Runs work inside this tenant's company. */
  run<T>(work: (scope: Scope) => Promise<T>): Promise<T>;
}

export async function createTenant(db: TestDatabase, owner: number): Promise<Tenant> {
  const actor = { tenantId: uuid(1, owner), userId: uuid(2, owner), deviceId: "test" };
  const session = `session-${owner}`;
  await db.transaction(null, async (sql) => {
    await accounts.registerUser(sql, {
      id: actor.userId,
      email: `owner${owner}@example.com`,
      name: `Owner ${owner}`,
      passwordHash: "x",
    });
    await accounts.openSession(sql, session, actor.userId, 1);
    await accounts.createOrganisation(sql, session, actor.tenantId, `Organisation ${owner}`);
  });
  const company = withUuids(testMasters.company, owner);
  const records = withUuids(masterRecords(testMasters), owner);
  const run: Tenant["run"] = (work) =>
    db.transaction(actor, (sql) => work({ sql, tenantId: actor.tenantId, companyId: company.id }));
  const masters = await run(async (scope) => {
    await insertCompany(scope.sql, actor.tenantId, company);
    await insertMasters(scope, records);
    return loadMasters(scope);
  });
  if (!masters) throw new Error("No masters");
  const made = { userId: actor.userId, deviceId: "test", at: 0 };
  const documents = withUuids(sampleStockDocuments, owner).map((d) => ({
    ...d,
    made,
  })) as AnyDocument[];
  return { actor, companyId: company.id, masters, documents, run };
}
