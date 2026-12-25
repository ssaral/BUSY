import { replacePassword } from "@distro/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiFailure, type Client, type DocumentInput, type Role } from "./index.ts";
import { hashPassword } from "./secrets.ts";
import {
  day,
  ORIGIN,
  openBooks,
  PASSWORD,
  type SampleBooks,
  sampleCompany,
  startTestApi,
  type TestApi,
} from "./testing.ts";

let api: TestApi;
let owner: Client;
let books: SampleBooks;
const june = { from: day("2026-06-01"), to: day("2026-06-30") };
const key = () => crypto.randomUUID();

beforeAll(async () => {
  api = await startTestApi();
  owner = api.browser().client;
  books = await openBooks(owner, "owner@example.com");
}, 60_000);
afterAll(() => api.close());

const failure = async (work: Promise<unknown>): Promise<ApiFailure> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof ApiFailure) return error;
    throw error;
  }
  throw new Error("It was allowed");
};
const code = async (work: Promise<unknown>) => (await failure(work)).code;
const reasons = async (work: Promise<unknown>) =>
  ((await failure(work)).details as { code: string }[]).map((d) => d.code);

const goods = (units: number, rupees: number, over: object = {}) => ({
  lineId: "1",
  itemId: books.ids.soap,
  godownId: books.ids.main,
  unitId: books.ids.pcs,
  quantity: (units * 1000) as never,
  rate: (rupees * 10_000) as never,
  ...over,
});
type InvoiceType = "sales" | "purchase" | "creditNote" | "debitNote";
const invoice = (
  type: InvoiceType,
  on: string,
  items: object[],
  over: object = {},
): DocumentInput => {
  const selling = type === "sales" || type === "creditNote";
  return {
    form: "invoice",
    content: {
      type,
      date: day(on),
      partyLedgerId: selling ? books.ids.customer : books.ids.supplier,
      tradingLedgerId: selling ? books.ids.sales : books.ids.purchase,
      items,
      ...over,
    },
  } as DocumentInput;
};
const receipt = (rupees: number, over: object = {}): DocumentInput =>
  ({
    form: "voucher",
    content: {
      type: "receipt",
      date: "2026-06-20",
      lines: [
        { ledgerId: books.ids.cash, side: "Dr", amount: rupees * 100 },
        {
          ledgerId: books.ids.customer,
          side: "Cr",
          amount: rupees * 100,
          bills: [{ kind: "onAccount", amount: rupees * 100 }],
        },
      ],
      ...over,
    },
  }) as unknown as DocumentInput;
const post = (input: DocumentInput, id = key()) => books.company.post(id, input, key());

/** Invites someone and signs them in, in a browser of their own. */
async function join(role: Role, email = `${role}-${key().slice(0, 8)}@example.com`) {
  const { token } = await owner.organisation(books.org).invite({ email, role });
  const browser = api.browser();
  await browser.client.acceptInvite({ token, name: role, password: PASSWORD });
  return { ...browser, email, company: browser.client.company(books.org, books.companyId) };
}

describe("a month of work", () => {
  it("posts, numbers and reports correctly", async () => {
    // 100 at 50 plus 18% GST = 5,900.
    const bought = await post(
      invoice("purchase", "2026-06-02", [goods(100, 50)], { reference: "SF/77" }),
    );
    expect(bought.document).toMatchObject({ number: "P/26-27/0001", status: "posted", version: 1 });
    // 30 at 80 = 2,400 + 432 GST = 2,832.
    const sold = await post(invoice("sales", "2026-06-10", [goods(30, 80)]));
    expect(sold.document).toMatchObject({ number: "S/26-27/0001", invoice: { total: 283_200 } });
    expect(sold.warnings).toEqual([]);
    await post(receipt(1_000));

    const { company } = books;
    const trial = await company.report("trialBalance", june);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    const profit = await company.report("profitAndLoss", june);
    expect([profit.closingStock, profit.grossProfit]).toEqual([350_000, 90_000]);
    const sheet = await company.report("balanceSheet", june);
    expect(sheet.totalAssets).toBe(sheet.totalLiabilities);
    const [stock] = await company.report("stockSummary", june);
    expect(stock?.closing).toEqual({ quantity: 70_000, value: 350_000 });
    const owed = await company.report("outstanding", june);
    expect(owed.map((p) => [p.ledgerId, p.total])).toEqual([
      [books.ids.customer, 183_200],
      [books.ids.supplier, -590_000],
    ]);
    // Bills carry the number each side knows them by.
    expect(owed.flatMap((p) => p.bills.map((b) => b.ref))).toEqual(["S/26-27/0001", "SF/77"]);
    const statement = await company.report("ledger", { ...june, ledgerId: books.ids.customer });
    expect(statement.entries.map((e) => e.balance)).toEqual([283_200, 183_200]);
    const [cash] = await company.report("cashBook", june);
    expect(cash?.statement.closing).toBe(100_000);
    const gross = await company.report("grossProfit", june);
    expect(gross.items).toMatchObject([{ sales: 240_000, cost: 150_000, profit: 90_000 }]);
  });

  it("answers every report without error, before and after there is data", async () => {
    const names = [
      "bankBook",
      "godownStock",
      "batchStock",
      "negativeStock",
      "reorder",
      "pendingOrders",
    ] as const;
    for (const name of names) expect(await books.company.report(name, june)).toBeInstanceOf(Array);
    const moves = await books.company.report("movementAnalysis", {
      ...june,
      itemId: books.ids.soap,
    });
    expect(moves.map((m) => m.kind)).toEqual(["purchase", "sale"]);
    expect(await code(books.company.report("ledger", june))).toBe("MISSING_FIELD");
    expect(await code(books.company.report("trialBalance", { from: june.to, to: june.from }))).toBe(
      "PERIOD_INVALID",
    );
  });

  it("warns, but does not stop, when stock goes below zero or credit runs over", async () => {
    const id = key();
    const { warnings, document } = await post(invoice("sales", "2026-06-25", [goods(200, 80)]), id);
    expect(warnings).toEqual([
      {
        code: "NEGATIVE_STOCK",
        itemId: books.ids.soap,
        godownId: books.ids.main,
        quantity: -130_000,
      },
      // 1,832 owed + 18,880 - limit 5,000.
      { code: "OVER_CREDIT_LIMIT", ledgerId: books.ids.customer, excess: 1_571_200 },
    ]);
    await books.company.cancel(id, { version: document.version, reason: "Test" }, key());
  });

  it("supplies an order in parts and keeps track of what is pending", async () => {
    const orderId = key();
    const order: DocumentInput = {
      form: "order",
      content: {
        type: "salesOrder",
        date: day("2026-06-11"),
        partyLedgerId: books.ids.customer,
        lines: [
          {
            lineId: "o1",
            itemId: books.ids.soap,
            unitId: books.ids.pcs,
            quantity: 10_000 as never,
            rate: 800_000 as never,
          },
        ],
      },
    };
    await post(order, orderId);
    const source = { documentId: orderId, lineId: "o1", kind: "order" };
    const noteId = key();
    const note = {
      type: "deliveryNote",
      date: "2026-06-12",
      partyLedgerId: books.ids.customer,
      items: [goods(4, 80, { source })],
    };
    await post({ form: "stock", content: note } as unknown as DocumentInput, noteId);
    const pending = await books.company.report("pendingOrders", { ...june, type: "salesOrder" });
    expect(pending).toMatchObject([{ orderId, ordered: 10_000, pending: 6_000 }]);

    // The rest of the order, and the delivered goods, are offered for the next bill.
    const unbilled = (type: "salesOrder" | "deliveryNote") =>
      books.company.report("unbilled", { ...june, type, ledgerId: books.ids.customer });
    expect(await unbilled("salesOrder")).toMatchObject([
      { documentId: orderId, lines: [{ quantity: 6_000, rate: 800_000, source }] },
    ]);
    expect(await unbilled("deliveryNote")).toMatchObject([
      { documentId: noteId, lines: [{ quantity: 4_000 }] },
    ]);

    const fromNote = { documentId: noteId, lineId: "1", kind: "note" };
    const bill = (units: number) =>
      invoice("sales", "2026-06-13", [goods(units, 80, { source: fromNote })]);
    expect(await reasons(post(bill(5)))).toEqual(["SOURCE_EXCEEDED"]);
    const billed = await post(bill(4));
    expect(await unbilled("deliveryNote")).toEqual([]);
    // The note moved the goods, so the invoice does not move them again.
    const moves = await books.company.report("movementAnalysis", {
      ...june,
      itemId: books.ids.soap,
    });
    expect(moves.map((m) => [m.kind, m.quantity])).toContainEqual(["delivery", -4_000]);
    expect(await reasons(books.company.cancel(noteId, { version: 1, reason: "x" }, key()))).toEqual(
      ["USED_BY_OTHER_DOCUMENTS"],
    );
    await books.company.cancel(billed.document.id, { version: 1, reason: "x" }, key());
    await books.company.cancel(noteId, { version: 1, reason: "x" }, key());
    const unknown = { documentId: key(), lineId: "1", kind: "note" };
    expect(
      await reasons(post(invoice("sales", "2026-06-13", [goods(1, 80, { source: unknown })]))),
    ).toEqual(["SOURCE_NOT_FOUND"]);
  });

  it("records a stock count against what the books say, not what the client says", async () => {
    const count = {
      type: "physicalStock",
      date: "2026-06-30",
      counts: [{ lineId: "1", itemId: books.ids.soap, godownId: books.ids.main, counted: 69_000 }],
    };
    const id = key();
    const { document } = await post(
      { form: "stock", content: count } as unknown as DocumentInput,
      id,
    );
    expect(document).toMatchObject({ counts: [{ counted: 69_000, booked: 70_000 }] });
    // Altering it compares with the books again, without its own correction.
    const input = {
      form: "stock",
      content: { ...count, counts: [{ ...count.counts[0], counted: 70_000 }] },
    } as unknown as DocumentInput;
    const altered = await books.company.alter(id, { version: 1, input }, key());
    expect(altered.document).toMatchObject({ counts: [{ counted: 70_000, booked: 70_000 }] });
  });
});

describe("altering and cancelling", () => {
  it("keeps every version, and refuses an outdated change", async () => {
    const id = key();
    await post(receipt(10), id);
    const change = (version: number) =>
      books.company.alter(id, { version, reason: "Wrong amount", input: receipt(20) }, key());
    expect((await change(1)).document).toMatchObject({ version: 2, reason: "Wrong amount" });
    expect(await code(change(1))).toBe("CHANGED_BY_SOMEONE_ELSE");
    await books.company.cancel(id, { version: 2, reason: "Duplicate" }, key());
    const versions = await books.company.document(id);
    expect(versions.map((v) => v.status)).toEqual(["cancelled", "posted", "posted"]);
    expect(await reasons(books.company.cancel(id, { version: 3, reason: "Again" }, key()))).toEqual(
      ["WRONG_STATUS"],
    );
    const trail = await books.company.audit({ entityId: id });
    expect(trail.map((t) => t.action)).toEqual(["cancel", "alter", "create"]);
  });

  it("never gives a cancelled number to another voucher, nor wastes one on a refused voucher", async () => {
    const first = await post(receipt(1));
    await books.company.cancel(first.document.id, { version: 1, reason: "x" }, key());
    expect(await code(post(receipt(1, { lines: [] })))).toBe("REQUEST_NOT_VALID");
    const unknown = receipt(1);
    if (unknown.form === "voucher")
      (unknown.content.lines[0] as { ledgerId: string }).ledgerId = key();
    expect(await reasons(post(unknown))).toContain("LEDGER_NOT_FOUND");
    const next = await post(receipt(1));
    const count = (n: string | undefined) => Number(n?.split("/")[2]);
    expect(count(next.document.number)).toBe(count(first.document.number) + 1);
  });

  it("answers a repeated request the same way without posting twice (idempotency)", async () => {
    const [id, once] = [key(), key()];
    const send = () => books.company.post(id, receipt(7), once);
    const first = await send();
    expect(await send()).toEqual(first);
    expect(await books.company.document(id)).toHaveLength(1);
    expect(await code(books.company.post(key(), receipt(8), once))).toBe("IDEMPOTENCY_KEY_REUSED");
  });
});

describe("the server trusts nothing it is sent", () => {
  it("works out tax and postings itself", async () => {
    const forged = invoice("sales", "2026-06-10", [goods(1, 100)], { lines: [], total: 1 });
    expect(await code(post(forged))).toBe("REQUEST_NOT_VALID");
  });

  it.each([
    [
      "an unbalanced voucher",
      () =>
        receipt(1, {
          lines: [
            { ledgerId: books.ids.cash, side: "Dr", amount: 100 },
            {
              ledgerId: books.ids.customer,
              side: "Cr",
              amount: 99,
              bills: [{ kind: "onAccount", amount: 99 }],
            },
          ],
        }),
      "NOT_VALID",
    ],
    [
      "a fraction of a paisa",
      () => invoice("sales", "2026-06-10", [goods(1, 80, { rate: 0.5 })]),
      "REQUEST_NOT_VALID",
    ],
    [
      "a date that does not exist",
      () => invoice("sales", "2026-02-30", [goods(1, 80)]),
      "REQUEST_NOT_VALID",
    ],
    [
      "a date before the books begin",
      () => invoice("sales", "2026-03-31", [goods(1, 80)]),
      "NOT_VALID",
    ],
    [
      "absurdly large figures",
      () => invoice("sales", "2026-06-10", [goods(9_000_000_000, 9_000_000_000)]),
      "NOT_VALID",
    ],
    ["a negative quantity", () => invoice("sales", "2026-06-10", [goods(-1, 80)]), "NOT_VALID"],
  ])("refuses %s", async (_name, input, expected) => {
    expect(await code(post(input()))).toBe(expected);
  });

  it("refuses changes sent from another website", async () => {
    const { client, fetch } = api.browser();
    await client.signIn({ email: "owner@example.com", password: PASSWORD });
    const evil = await fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    expect([evil.status, await evil.json()]).toEqual([403, { error: { code: "WRONG_ORIGIN" } }]);
    expect((await client.me()).user.email).toBe("owner@example.com");
  });

  it("does not reveal anything in unexpected errors", async () => {
    const broken = await startTestApi();
    await broken.database.owner.query("drop schema tansyfen cascade");
    const { fetch } = broken.browser();
    const answer = await fetch("/api/auth/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@example.com", password: "x" }),
    });
    expect([answer.status, await answer.json()]).toEqual([
      500,
      { error: { code: "SERVER_ERROR" } },
    ]);
    await broken.close();
  });

  it("sends safe headers and a cookie scripts cannot read", async () => {
    const body = { email: "owner@example.com", password: PASSWORD };
    const answer = await api.app.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: { origin: ORIGIN },
      payload: body,
    });
    const cookie = String(answer.headers["set-cookie"]);
    for (const part of ["__Host-session=", "HttpOnly", "Secure", "SameSite=Strict", "Path=/"])
      expect(cookie).toContain(part);
    expect(answer.headers).toMatchObject({
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    expect(answer.body).not.toContain("password");
  });
});

describe("masters", () => {
  it("are checked by the engine and protected from outdated changes", async () => {
    const data = { id: key(), name: "Rent", groupId: books.ids.sundryDebtors, billWise: false };
    const save = (change: object, version?: number) =>
      books.company.saveMaster({ kind: "ledger", data: { ...data, ...change } }, version, key());
    expect(await save({})).toEqual({ id: data.id, version: 1 });
    expect(await reasons(save({ id: key(), name: "RENT" }))).toEqual(["NAME_IN_USE"]);
    expect(await save({ name: "Shop rent" }, 1)).toEqual({ id: data.id, version: 2 });
    expect(await code(save({ name: "Old copy" }, 1))).toBe("CHANGED_BY_SOMEONE_ELSE");
    expect(
      await reasons(
        save(
          { party: { registrationType: "regular", stateCode: "27", gstin: "27AAAAA0000A1Z9" } },
          2,
        ),
      ),
    ).toHaveLength(1);
    const { records } = await books.company.masters();
    expect(records.find((r) => r.data.id === data.id)?.version).toBe(2);
  });

  it("keep one default godown", async () => {
    const data = { id: key(), name: "North", parentId: null, isDefault: true, thirdParty: false };
    await books.company.saveMaster({ kind: "godown", data }, undefined, key());
    const { records } = await books.company.masters();
    const defaults = records.filter((r) => r.kind === "godown" && r.data.isDefault);
    expect(defaults.map((r) => r.data.id)).toEqual([data.id]);
  });

  it("do not let the start of the books move", async () => {
    const { version } = (await owner.organisation(books.org).companies())[0] ?? { version: 0 };
    const moved = { ...sampleCompany, booksBeginOn: day("2025-04-01") };
    expect(await reasons(books.company.update(moved, version))).toEqual(["FIELD_CANNOT_CHANGE"]);
    const renamed = await books.company.update({ ...sampleCompany, tradeName: "MUD" }, version);
    expect(renamed.version).toBe(version + 1);
    expect((await books.company.masters()).company.tradeName).toBe("MUD");
  });
});

describe("who may do what", () => {
  it("lets a salesperson book orders and receipts only, and see only their own", async () => {
    const { company, client } = await join("salesperson");
    expect(
      await code(company.post(key(), invoice("sales", "2026-06-10", [goods(1, 80)]), key())),
    ).toBe("NOT_ALLOWED");
    const mine = await company.post(key(), receipt(5), key());
    expect((await company.documents({})).map((d) => d.id)).toEqual([mine.document.id]);
    const [someoneElses] = await books.company.documents({
      types: ["receipt"],
      limit: 500,
      search: "R/26-27/0001",
    });
    expect(await code(company.document(someoneElses?.id ?? ""))).toBe("NOT_FOUND");
    for (const name of ["trialBalance", "grossProfit", "stockSummary"] as const) {
      expect(await code(company.report(name, june))).toBe("NOT_ALLOWED");
    }
    expect((await company.report("outstanding", june)).map((p) => p.ledgerId)).toEqual([
      books.ids.customer,
    ]);
    expect(await code(client.organisation(books.org).members())).toBe("NOT_ALLOWED");
  });

  it("stops a salesperson posting to an account they cannot see", async () => {
    const { company } = await join("salesperson");
    const hidden = receipt(5);
    if (hidden.form === "voucher")
      (hidden.content.lines[0] as { ledgerId: string }).ledgerId = books.ids.purchase;
    expect(await reasons(company.post(key(), hidden, key()))).toEqual(["LEDGER_NOT_FOUND"]);
  });

  it("never sends costs or suppliers to a salesperson", async () => {
    const { company } = await join("salesperson");
    const text = JSON.stringify(await company.masters());
    expect(text).not.toMatch(/standardCost|opening|Soap Factory/);
    expect(text).toContain("Sharma Stores");
  });

  it("lets an auditor see everything and change nothing", async () => {
    const { company } = await join("auditor");
    expect((await company.report("trialBalance", june)).totalDebit).toBeGreaterThan(0);
    expect((await company.audit({})).length).toBeGreaterThan(0);
    expect(await code(company.post(key(), receipt(1), key()))).toBe("NOT_ALLOWED");
    expect(
      await code(
        company.saveMaster(
          { kind: "priceLevel", data: { id: key(), name: "W" } },
          undefined,
          key(),
        ),
      ),
    ).toBe("NOT_ALLOWED");
  });

  it("lets an operator enter vouchers but not cancel them or see the balance sheet", async () => {
    const { company } = await join("operator");
    const { document } = await company.post(key(), receipt(2), key());
    expect(await code(company.cancel(document.id, { version: 1, reason: "x" }, key()))).toBe(
      "NOT_ALLOWED",
    );
    expect(await code(company.report("balanceSheet", june))).toBe("NOT_ALLOWED");
    expect(
      await code(
        company.saveMaster(
          {
            kind: "godown",
            data: { id: key(), name: "X", parentId: null, isDefault: false, thirdParty: false },
          },
          undefined,
          key(),
        ),
      ),
    ).toBe("NOT_ALLOWED");
  });

  it("stops access at once when someone is switched off", async () => {
    const { company, client } = await join("accountant");
    await company.masters();
    const { user } = await client.me();
    await owner
      .organisation(books.org)
      .updateMember(user.id, { role: "accountant", active: false });
    expect(await code(company.masters())).toBe("NOT_FOUND");
  });

  it("keeps other organisations out, even with every id known", async () => {
    const stranger = api.browser().client;
    const theirs = await openBooks(stranger, "stranger@example.com");
    expect(await code(stranger.company(books.org, books.companyId).masters())).toBe("NOT_FOUND");
    // Their own organisation with our company, and a voucher naming our ledgers.
    expect(await code(stranger.company(theirs.org, books.companyId).masters())).toBe("NOT_FOUND");
    expect(await reasons(theirs.company.post(key(), receipt(1), key()))).toContain(
      "LEDGER_NOT_FOUND",
    );
    const [ours] = await books.company.documents({ limit: 1 });
    expect(await code(theirs.company.document(ours?.id ?? ""))).toBe("NOT_FOUND");
    expect(await code(theirs.company.post(ours?.id ?? "", { ...receipt(1) }, key()))).not.toBe("");
  });
});

describe("signing in", () => {
  it("needs a session for everything", async () => {
    const { client } = api.browser();
    expect(await code(client.me())).toBe("NOT_SIGNED_IN");
    expect(await code(client.company(books.org, books.companyId).masters())).toBe("NOT_SIGNED_IN");
  });

  it("gives the same answer for a wrong email and a wrong password, and locks after five tries", async () => {
    const { email } = await join("auditor");
    const { client } = api.browser();
    const wrong = (address: string) =>
      code(client.signIn({ email: address, password: "wrong password" }));
    expect(await wrong("nobody@example.com")).toBe("WRONG_EMAIL_OR_PASSWORD");
    for (let i = 0; i < 5; i++) expect(await wrong(email)).toBe("WRONG_EMAIL_OR_PASSWORD");
    // Locked, so even the right password is refused, with an answer that does not say so.
    expect(await code(client.signIn({ email, password: PASSWORD }))).toBe(
      "WRONG_EMAIL_OR_PASSWORD",
    );
  });

  it("counts guesses sent all at once", async () => {
    const { email } = await join("auditor");
    const { client } = api.browser();
    const guesses = Array.from({ length: 20 }, () =>
      code(client.signIn({ email, password: "wrong password" })),
    );
    const right = code(client.signIn({ email, password: PASSWORD }));
    expect(new Set(await Promise.all([...guesses, right]))).toEqual(
      new Set(["WRONG_EMAIL_OR_PASSWORD"]),
    );
  });

  it("ends when the user signs out, even if the cookie was copied", async () => {
    const { client, cookies } = await join("auditor");
    const cookie = cookies();
    await client.signOut();
    const answer = await api.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(answer.statusCode).toBe(401);
  });

  it("changes the password only with the current one", async () => {
    const { client, email } = await join("auditor");
    const next = "another long password";
    expect(await code(client.changePassword({ current: "not it", next }))).toBe(
      "WRONG_EMAIL_OR_PASSWORD",
    );
    await client.changePassword({ current: PASSWORD, next });
    await api.browser().client.signIn({ email, password: next });
  });

  it("lets an administrator replace a forgotten password, which signs the user out", async () => {
    const { client, email } = await join("auditor");
    const next = "a replacement password";
    const hash = await hashPassword(next, { n: 16, r: 1, p: 1 });
    expect(await replacePassword(api.database.owner, email, hash)).toBe(true);
    expect(await code(client.me())).toBe("NOT_SIGNED_IN");
    await client.signIn({ email, password: next });
    expect(await replacePassword(api.database.owner, "nobody@example.com", hash)).toBe(false);
  });

  it("uses an invitation once", async () => {
    const { token } = await owner
      .organisation(books.org)
      .invite({ email: "once@example.com", role: "auditor" });
    const accept = () =>
      api.browser().client.acceptInvite({ token, name: "Once", password: PASSWORD });
    await accept();
    expect(await code(accept())).toBe("NOT_FOUND");
  });

  it("limits how often anyone can try", async () => {
    const small = await startTestApi({
      limits: { requests: 1000, signIns: 3 },
      allowSignUp: false,
    });
    const { client } = small.browser();
    const tries = [];
    for (let i = 0; i < 4; i++)
      tries.push(await code(client.signIn({ email: "a@example.com", password: "x" })));
    expect(tries.at(-1)).toBe("TOO_MANY_REQUESTS");
    const open = client.signUp({
      email: "a@example.com",
      name: "A",
      password: PASSWORD,
      organisation: "A",
    });
    expect(await code(open)).toBe("NOT_ALLOWED");
    await small.close();
  });

  it("does not let a made-up address get around the limit on sign-ins", async () => {
    const small = await startTestApi({ limits: { requests: 1000, signIns: 3 }, proxies: 1 });
    const { fetch } = small.browser();
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      // Our proxy adds the real address last; everything before it came from the client.
      const headers = {
        "content-type": "application/json",
        "x-forwarded-for": `10.0.0.${i}, 203.0.113.9`,
      };
      const body = JSON.stringify({ email: "a@example.com", password: "x" });
      statuses.push((await fetch("/api/auth/sign-in", { method: "POST", headers, body })).status);
    }
    expect(statuses).toEqual([401, 401, 401, 429]);
    await small.close();
  });

  it("refuses a large upload before reading it when the sender may not import", async () => {
    const url = `/api/orgs/${books.org}/companies/${books.companyId}/tally/import`;
    // The body is not even JSON: reading it would answer 400.
    const upload = { method: "POST", headers: { "content-type": "application/json" }, body: "{" };
    expect((await api.browser().fetch(url, upload)).status).toBe(401);
    expect((await (await join("operator")).fetch(url, upload)).status).toBe(403);
  });

  it("gives each device its own number series and lets the owner revoke it", async () => {
    const { fetch } = await join("operator");
    const headers = { "content-type": "application/json" };
    const made = await fetch(`/api/orgs/${books.org}/devices`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Counter", prefix: "D1" }),
    });
    const device = (await made.json()) as { id: string; token: string };
    const send = async () => {
      const body = JSON.stringify({ id: key(), input: receipt(3) });
      const url = `/api/orgs/${books.org}/companies/${books.companyId}/documents`;
      const answer = await fetch(url, {
        method: "POST",
        headers: { ...headers, "x-device-token": device.token },
        body,
      });
      return (await answer.json()) as {
        document?: { number: string; made: object };
        error?: { code: string };
      };
    };
    expect((await send()).document).toMatchObject({
      number: "D1R/26-27/0001",
      made: { deviceId: device.id },
    });
    await owner.organisation(books.org).revokeDevice(device.id);
    expect((await send()).error?.code).toBe("DEVICE_NOT_KNOWN");
  });
});
