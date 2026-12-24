import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { day, openBooks, type SampleBooks, startTestApi, type TestApi } from "./testing.ts";

const file = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../fixtures/tally/made-up/${name}`, import.meta.url)),
    "utf8",
  );
const files = [file("masters.xml"), file("vouchers.xml")];
const april = { from: day("2026-04-01"), to: day("2026-04-30") };
const key = () => crypto.randomUUID();
let api: TestApi;
let books: SampleBooks;

beforeAll(async () => {
  api = await startTestApi();
  books = await openBooks(api.browser().client, "owner@example.com");
}, 60_000);
afterAll(() => api.close());

describe("moving over from Tally", () => {
  it("shows what an import would do without doing it", async () => {
    const before = await books.company.masters();
    const plan = await books.company.importTally(files, true, key());
    expect([plan.documents, plan.issues.map((i) => i.code)]).toEqual([
      5,
      ["OPTIONAL_VOUCHER_SKIPPED"],
    ]);
    expect(await books.company.masters()).toEqual(before);
    expect(await books.company.documents({})).toEqual([]);
  });

  it("imports, joins masters that have the same name, and matches Tally's figures", async () => {
    await books.company.importTally(files, false, key());
    const { records } = await books.company.masters();
    const named = (name: string) => records.filter((r) => "name" in r.data && r.data.name === name);
    expect(named("Pcs")).toHaveLength(1);
    expect(named("Main Location")).toHaveLength(1);
    const trial = await books.company.report("trialBalance", april);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    const [customer] = await books.company.report("outstanding", april);
    expect(customer?.total).toBe(44_400);
    const [stock] = await books.company.report("stockSummary", april);
    expect(stock?.closing).toEqual({ quantity: 90_000, value: 450_000 });
  });

  it("adds nothing when the same files come again", async () => {
    const again = await books.company.importTally(files, false, key());
    expect([again.masters, again.documents]).toEqual([0, 0]);
    expect(await books.company.documents({})).toHaveLength(5);
  });

  it("lets an imported voucher be altered, although Tally chose its number", async () => {
    const [payment] = await books.company.documents({ types: ["payment"] });
    const [document] = await books.company.document(payment?.id ?? "");
    if (!document || !("lines" in document) || document.type !== "payment")
      throw new Error("No payment");
    const { date, type } = document;
    const lines = document.lines.map(({ bills, ...l }) => ({
      ...l,
      ...(bills ? { bills: [...bills] } : {}),
    }));
    const input = {
      form: "voucher" as const,
      content: { type, date, lines, narration: "Rent, April" },
    };
    const altered = await books.company.alter(document.id, { version: 1, input }, key());
    expect(altered.document).toMatchObject({ version: 2, number: "1", narration: "Rent, April" });
  });

  it("exports files that import into an empty company with the same balances", async () => {
    const masters = await books.company.exportTally({ what: "masters", ...april });
    const vouchers = await books.company.exportTally({ what: "vouchers", ...april });
    const other = await openBooks(api.browser().client, "other@example.com");
    const result = await other.company.importTally([masters.xml, vouchers.xml], false, key());
    expect(result.issues).toEqual([]);
    const totals = async (b: SampleBooks) => {
      const trial = await b.company.report("trialBalance", april);
      return [trial.totalDebit, trial.totalCredit, trial.openingStock];
    };
    expect(await totals(other)).toEqual(await totals(books));
  });

  it("refuses files that are not Tally exports", async () => {
    const send = (text: string) =>
      books.company.importTally([text], false, key()).catch((e) => e.details);
    expect(await send("hello")).toMatchObject([{ code: "XML_INVALID" }]);
    expect(
      await send(`<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><x>&a;</x>`),
    ).toMatchObject([{ code: "XML_DOCTYPE_NOT_ALLOWED" }]);
  });
});
