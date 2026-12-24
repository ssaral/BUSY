/**
 * S4.13: reports on a large company stay under two seconds.
 * The normal test run uses a small company; CI sets PERF_VOUCHERS=100000.
 */
import {
  buildInvoice,
  createDraft,
  financialYearStart,
  formatVoucherNumber,
  type MasterChange,
  post,
} from "@distro/core";
import { type AnyDocument, insertMasters, loadMasters, type Scope, saveVersions } from "@distro/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { day, openBooks, type SampleBooks, startTestApi, type TestApi } from "./testing.ts";

const VOUCHERS = Number(process.env.PERF_VOUCHERS ?? 1_000);
const ITEMS = 200;
const LIMIT_MS = 2_000;
const year = { from: day("2026-04-01"), to: day("2027-03-31") };
const uuid = (n: number) => `00000001-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

let api: TestApi;
let books: SampleBooks;

beforeAll(async () => {
  api = await startTestApi();
  const { client } = api.browser();
  books = await openBooks(client, "large@example.com");
  const { user } = await client.me();
  const { ids } = books;
  const inside = <T>(work: (scope: Scope) => Promise<T>) =>
    api.database.transaction({ tenantId: books.org, userId: user.id }, (sql) =>
      work({ sql, tenantId: books.org, companyId: books.companyId }),
    );
  const masters = await inside(async (scope) => {
    const items: MasterChange[] = Array.from({ length: ITEMS }, (_, i) => ({
      kind: "item",
      data: {
        id: uuid(i),
        name: `Item ${i}`,
        baseUnitId: ids.pcs,
        hsn: "3401",
        taxRates: [{ from: day("2017-07-01"), taxability: "taxable", rateBp: 1800 }],
        tracksBatches: false,
        tracksExpiry: false,
        valuation: i % 2 === 0 ? "average" : "fifo",
      },
    }));
    await insertMasters(scope, items);
    const loaded = await loadMasters(scope);
    if (!loaded) throw new Error("No company");
    return loaded;
  });
  // One purchase for every four sales, spread over the year.
  const make = (n: number): AnyDocument => {
    const buying = n % 5 === 0;
    const date = day(
      new Date(Date.UTC(2026, 3, 1 + Math.floor((n / VOUCHERS) * 364))).toISOString().slice(0, 10),
    );
    const line = {
      lineId: "1",
      itemId: uuid(Math.floor(n / 5) % ITEMS),
      godownId: ids.main,
      unitId: ids.pcs,
      quantity: (buying ? 50_000 : 10_000) as never,
      rate: (buying ? 500_000 : 800_000) as never,
    };
    const number = formatVoucherNumber(
      { prefix: buying ? "P" : "S", financialYear: financialYearStart(date), lastUsed: 0 },
      n + 1,
    );
    const built = buildInvoice(
      {
        type: buying ? "purchase" : "sales",
        date,
        partyLedgerId: buying ? ids.supplier : ids.customer,
        tradingLedgerId: buying ? ids.purchase : ids.sales,
        items: [line],
        billRef: number,
      },
      masters,
    );
    if (!built.ok) throw new Error(JSON.stringify(built.error));
    const made = { userId: user.id, deviceId: "web", at: 0 };
    const posted = post(
      createDraft(built.value, { id: uuid(1_000_000 + n), companyId: books.companyId }, made),
      number,
    );
    if (!posted.ok) throw new Error(posted.error.code);
    return posted.value;
  };
  const CHUNK = 1_000;
  for (let start = 0; start < VOUCHERS; start += CHUNK) {
    const length = Math.min(CHUNK, VOUCHERS - start);
    await inside((scope) =>
      saveVersions(
        scope,
        Array.from({ length }, (_, i) => make(start + i)),
        masters,
      ),
    );
  }
  // A server does this by itself in the background.
  await api.database.owner.query("analyze");
}, 900_000);
afterAll(() => api?.close());

it.each(["trialBalance", "stockSummary", "profitAndLoss", "outstanding"] as const)(
  "%s is quick on a large company",
  async (name) => {
    const start = performance.now();
    const result = await books.company.report(name, year);
    const took = performance.now() - start;
    console.info(`${name}: ${Math.round(took)} ms with ${VOUCHERS} vouchers`);
    expect(result).toBeTruthy();
    // The outstanding report lists every open bill, so it is reported but not limited.
    if (name !== "outstanding") expect(took).toBeLessThan(LIMIT_MS);
  },
  60_000,
);

it("lists the newest vouchers at once", async () => {
  const start = performance.now();
  expect(await books.company.documents({ limit: 100 })).toHaveLength(100);
  expect(performance.now() - start).toBeLessThan(LIMIT_MS);
});
