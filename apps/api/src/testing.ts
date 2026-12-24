/** The whole API running inside a test, with the typed client talking to it. No network is used. */
import {
  type Company,
  createUuidV7Generator,
  type DateOnly,
  type MasterRecord,
} from "@distro/core";
import { createTestDatabase, type TestDatabase } from "@distro/db/testing";
import type { FastifyInstance } from "fastify";
import { type AppOptions, buildApp } from "./app.ts";
import { type Client, type CompanyClient, createClient, type Fetch } from "./client.ts";

export const ORIGIN = "https://books.example";
export const PASSWORD = "a long enough password";

export interface TestApi {
  readonly database: TestDatabase;
  readonly app: FastifyInstance;
  /** A separate browser: its own cookies, its own sign-in. */
  browser(origin?: string): { client: Client; fetch: Fetch; cookies(): string };
  close(): Promise<void>;
}

export async function startTestApi(over: Partial<AppOptions> = {}): Promise<TestApi> {
  const database = await createTestDatabase();
  const clock = { now: () => Date.now() };
  const app = await buildApp({
    database,
    clock,
    ids: createUuidV7Generator(clock, (length) => crypto.getRandomValues(new Uint8Array(length))),
    webOrigin: ORIGIN,
    allowSignUp: true,
    hashCost: { n: 16, r: 1, p: 1 },
    limits: { requests: 100_000, signIns: 100_000 },
    ...over,
  });
  return {
    database,
    app,
    browser(origin = ORIGIN) {
      let cookie = "";
      const fetch: Fetch = async (url, init) => {
        const response = await app.inject({
          method: init.method as "GET",
          url,
          headers: { origin, ...(cookie ? { cookie } : {}), ...init.headers },
          ...(init.body === undefined ? {} : { payload: init.body }),
        });
        for (const c of response.cookies) cookie = c.value === "" ? "" : `${c.name}=${c.value}`;
        return { status: response.statusCode, json: async () => response.json() };
      };
      return { client: createClient(fetch), fetch, cookies: () => cookie };
    },
    async close() {
      await app.close();
      await database.close();
    },
  };
}

export const day = (value: string) => value as DateOnly;

export const sampleCompany: Omit<Company, "id"> = {
  legalName: "Made Up Distributor",
  registrationType: "regular",
  gstin: "27AAAAA0000A1Z2",
  stateCode: "27",
  booksBeginOn: day("2026-04-01"),
  baseCurrency: "INR",
  features: { billWise: true, multipleGodowns: true, batches: true },
  roundInvoiceTotals: true,
};

export interface SampleBooks {
  readonly org: string;
  readonly company: CompanyClient;
  readonly companyId: string;
  readonly ids: Record<
    | "customer"
    | "supplier"
    | "soap"
    | "pcs"
    | "main"
    | "sales"
    | "purchase"
    | "cash"
    | "sundryDebtors"
    | "sundryCreditors",
    string
  >;
}

const key = () => crypto.randomUUID();

/** Signs a new owner up and makes a company with a customer, a supplier and one item. */
export async function openBooks(client: Client, email: string): Promise<SampleBooks> {
  const session = await client.signUp({
    email,
    name: "Owner",
    password: PASSWORD,
    organisation: `Org of ${email}`,
  });
  const org = session.organisations[0]?.id ?? "";
  const { company } = await client.organisation(org).createCompany(sampleCompany);
  const books = client.company(org, company.id);
  const { records } = await books.masters();
  const find = (kind: MasterRecord["kind"], name: string) =>
    records.find((r) => r.kind === kind && "name" in r.data && r.data.name === name)?.data.id ?? "";
  const ids = {
    customer: key(),
    supplier: key(),
    soap: key(),
    pcs: find("unit", "Pcs"),
    main: find("godown", "Main Location"),
    sales: find("ledger", "Sales"),
    purchase: find("ledger", "Purchase"),
    cash: find("ledger", "Cash"),
    sundryDebtors: find("group", "Sundry Debtors"),
    sundryCreditors: find("group", "Sundry Creditors"),
  };
  const party = { registrationType: "regular" as const, stateCode: "27", gstin: "27AAAAA0000A1Z2" };
  const ledger = (id: string, name: string, groupId: string, more: object) =>
    books.saveMaster(
      { kind: "ledger", data: { id, name, groupId, billWise: true, party, ...more } },
      undefined,
      key(),
    );
  await ledger(ids.customer, "Sharma Stores", ids.sundryDebtors, {
    creditDays: 30,
    creditLimit: 500_000,
  });
  await ledger(ids.supplier, "Soap Factory", ids.sundryCreditors, { creditDays: 45 });
  await books.saveMaster(
    {
      kind: "item",
      data: {
        id: ids.soap,
        name: "Soap 100g",
        baseUnitId: ids.pcs,
        hsn: "3401",
        taxRates: [{ from: day("2017-07-01"), taxability: "taxable", rateBp: 1800 }],
        standardCost: 500_000 as never,
        tracksBatches: false,
        tracksExpiry: false,
        valuation: "average",
      },
    },
    undefined,
    key(),
  );
  return { org, company: books, companyId: company.id, ids };
}
