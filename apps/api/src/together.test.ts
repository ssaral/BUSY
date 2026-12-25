/**
 * Two people acting at the same moment. In CI these run on a real PostgreSQL server, where the
 * requests truly overlap; elsewhere the database takes them one by one and the rules still hold.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type Client, createClient, type DocumentInput } from "./index.ts";
import {
  day,
  openBooks,
  PASSWORD,
  type SampleBooks,
  sampleCompany,
  startTestApi,
  type TestApi,
} from "./testing.ts";

const ROUNDS = 5;
let api: TestApi;
let owner: Client;
let books: SampleBooks;
const key = () => crypto.randomUUID();
const june = { from: day("2026-06-01"), to: day("2026-06-30") };

beforeAll(async () => {
  api = await startTestApi();
  owner = api.browser().client;
  books = await openBooks(owner, "owner@example.com");
}, 60_000);
afterAll(() => api.close());

/** Starts both at once and says how many went through. */
const succeeded = async (...work: Promise<unknown>[]): Promise<number> =>
  (await Promise.allSettled(work)).filter((r) => r.status === "fulfilled").length;

it("imports the same Tally files once, even when they are sent twice at once", async () => {
  const files = ["masters", "vouchers"].map((name) =>
    readFileSync(
      fileURLToPath(new URL(`../../../fixtures/tally/made-up/${name}.xml`, import.meta.url)),
      "utf8",
    ),
  );
  const people = owner.organisation(books.org);
  const { company } = await people.createCompany(sampleCompany);
  const target = owner.company(books.org, company.id);
  const [a, b] = await Promise.all([
    target.importTally(files, false, key()),
    target.importTally(files, false, key()),
  ]);
  expect(Math.min(a.documents, b.documents)).toBe(0);
  const stored = await target.documents({ limit: 100 });
  expect(stored).toHaveLength(Math.max(a.documents, b.documents));
});

it("always leaves an organisation with an owner", async () => {
  const people = owner.organisation(books.org);
  const email = "second@example.com";
  const { token } = await people.invite({ email, role: "owner" });
  const second = api.browser().client;
  await second.acceptInvite({ token, name: "Second", password: PASSWORD });
  const idOf = async (address: string) =>
    (await people.members()).find((m) => m.email === address)?.id ?? "";
  const [first, other] = [await idOf("owner@example.com"), await idOf(email)];
  const off = { role: "owner", active: false } as const;
  for (let i = 0; i < ROUNDS; i++) {
    const done = await succeeded(
      people.updateMember(other, off),
      second.organisation(books.org).updateMember(first, off),
    );
    expect(done).toBe(1);
    // Whoever is left lets the other back in for the next round.
    const back = { role: "owner", active: true } as const;
    const rows = (await owner.me()).organisations.length > 0;
    if (rows) await people.updateMember(other, back);
    else await second.organisation(books.org).updateMember(first, back);
  }
});

it("never lets two moves put two groups inside each other", async () => {
  for (let i = 0; i < ROUNDS; i++) {
    const [north, south] = [key(), key()];
    const group = (id: string, parentId: string) => ({
      kind: "group" as const,
      data: {
        id,
        name: `Region ${id}`,
        parentId,
        nature: "Assets" as const,
        affectsGrossProfit: false,
      },
    });
    const { company, ids } = books;
    for (const id of [north, south])
      await company.saveMaster(group(id, ids.sundryDebtors), undefined, key());
    const done = await succeeded(
      company.saveMaster(group(north, south), 1, key()),
      company.saveMaster(group(south, north), 1, key()),
    );
    expect(done).toBe(1);
  }
});

it("bills a delivery note once, even from two places at once", async () => {
  // Two devices number their invoices separately, so their numbers do not make them take turns.
  const deviceCompany = async (prefix: string) => {
    const { client, fetch } = api.browser();
    await client.signIn({ email: "owner@example.com", password: PASSWORD });
    const answer = await fetch(`/api/orgs/${books.org}/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: `Counter ${prefix}`, prefix }),
    });
    const { token } = (await answer.json()) as { token: string };
    const withDevice = createClient((url, init) =>
      fetch(url, { ...init, headers: { ...init.headers, "x-device-token": token } }),
    );
    return withDevice.company(books.org, books.companyId);
  };
  const [a, b] = [await deviceCompany("A"), await deviceCompany("B")];
  const { ids } = books;
  const line = {
    lineId: "1",
    itemId: ids.soap,
    godownId: ids.main,
    unitId: ids.pcs,
    quantity: 5_000,
    rate: 800_000,
  };
  const customer = { date: "2026-06-10", partyLedgerId: ids.customer };
  for (let i = 0; i < ROUNDS; i++) {
    const documentId = key();
    const note = { form: "stock", content: { type: "deliveryNote", ...customer, items: [line] } };
    await books.company.post(documentId, note as unknown as DocumentInput, key());
    const source = { documentId, lineId: "1", kind: "note" };
    const content = {
      type: "sales",
      ...customer,
      tradingLedgerId: ids.sales,
      items: [{ ...line, source }],
    };
    const bill = { form: "invoice", content } as unknown as DocumentInput;
    expect(await succeeded(a.post(key(), bill, key()), b.post(key(), bill, key()))).toBe(1);
  }
  const query = { ...june, ledgerId: ids.customer, type: "deliveryNote" } as const;
  expect(await books.company.report("unbilled", query)).toEqual([]);
});
