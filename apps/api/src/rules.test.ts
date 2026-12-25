/** Accounting and safety rules found by independent review, each tried through the whole API. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiFailure, type Client, type DocumentInput, type Role } from "./index.ts";
import {
  day,
  openBooks,
  PASSWORD,
  type SampleBooks,
  startTestApi,
  type TestApi,
} from "./testing.ts";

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

const problem = async (work: Promise<unknown>): Promise<string[]> => {
  try {
    await work;
  } catch (error) {
    if (!(error instanceof ApiFailure)) throw error;
    return Array.isArray(error.details)
      ? (error.details as { code: string }[]).map((d) => d.code ?? error.code)
      : [error.code];
  }
  return [];
};
const save = (kind: string, data: { id: string }, version?: number) =>
  books.company.saveMaster({ kind, data } as never, version, key());
const post = async (input: DocumentInput, by = books.company) => {
  const id = key();
  return {
    ...(await by.post(id, input, key())),
    id,
  };
};

/** A party or item of its own for each test, so that tests do not disturb each other. */
async function newParty(name: string, over: object = {}, supplier = false): Promise<string> {
  const id = key();
  const groupId = supplier ? books.ids.sundryCreditors : books.ids.sundryDebtors;
  const party = { registrationType: "unregistered", stateCode: "27" };
  await save("ledger", { id, name, groupId, billWise: true, party, ...over } as { id: string });
  return id;
}
const newItem = async (name: string, over: object = {}): Promise<string> => {
  const id = key();
  const taxRates = [{ from: "2017-07-01", taxability: "taxable", rateBp: 1800 }];
  const rest = { baseUnitId: books.ids.pcs, hsn: "3401", taxRates, valuation: "average" };
  await save("item", { id, name, tracksBatches: false, tracksExpiry: false, ...rest, ...over } as {
    id: string;
  });
  return id;
};
const line = (itemId: string, units: number, rupees: number, over: object = {}) => ({
  lineId: "1",
  itemId,
  godownId: books.ids.main,
  unitId: books.ids.pcs,
  quantity: units * 1000,
  rate: rupees * 10_000,
  ...over,
});
const invoice = (type: "sales" | "purchase", party: string, items: object[], over: object = {}) =>
  ({
    form: "invoice",
    content: {
      type,
      date: "2026-06-10",
      partyLedgerId: party,
      tradingLedgerId: books.ids[type],
      items,
      ...over,
    },
  }) as unknown as DocumentInput;
const stock = (content: object) => ({ form: "stock", content }) as unknown as DocumentInput;
const money = (type: string, lines: object[]) =>
  ({ form: "voucher", content: { type, date: "2026-06-20", lines } }) as unknown as DocumentInput;
const receipt = (party: string, amount: number, bills?: object[]) =>
  money("receipt", [
    { ledgerId: books.ids.cash, side: "Dr", amount },
    { ledgerId: party, side: "Cr", amount, ...(bills ? { bills } : {}) },
  ]);

async function join(role: Role) {
  const email = `${role}-${key().slice(0, 8)}@example.com`;
  const people = owner.organisation(books.org);
  const { token } = await people.invite({ email, role });
  const { client } = api.browser();
  await client.acceptInvite({ token, name: role, password: PASSWORD });
  const id = (await people.members()).find((m) => m.email === email)?.id ?? "";
  return { client, email, id, company: client.company(books.org, books.companyId) };
}

describe("bills", () => {
  it("are all settled by one receipt for several, which can then be altered", async () => {
    const party = await newParty("Two Bills");
    const [a, b] = [
      await post(invoice("sales", party, [line(books.ids.soap, 10, 100)])),
      await post(invoice("sales", party, [line(books.ids.soap, 10, 100)])),
    ];
    const refs = [a, b].map((s) => s.document.number ?? "");
    const bills = refs.map((ref) => ({ kind: "against", ref, amount: 118_000 }));
    const paid = await post(receipt(party, 236_000, bills));
    const owed = (over = {}) =>
      books.company.report("outstanding", { ...june, ledgerId: party, ...over });
    expect(await owed()).toEqual([]);
    // While the receipt is altered, its bills are open again.
    const [open] = await owed({ exceptId: paid.id });
    expect(open?.bills.map((x) => [x.ref, x.pending])).toEqual(refs.map((r) => [r, 118_000]));
  });

  it("warn about credit for a customer who is not tracked bill by bill", async () => {
    const party = await newParty("Running Account", { billWise: false, creditLimit: 100_000 });
    const { warnings } = await post(invoice("sales", party, [line(books.ids.soap, 10, 100)]));
    expect(warnings).toContainEqual({
      code: "OVER_CREDIT_LIMIT",
      ledgerId: party,
      excess: 18_000,
    });
  });
});

describe("notes", () => {
  it("take the supplier's price once billed, whatever the client says the goods were worth", async () => {
    const party = await newParty("Note Supplier", {}, true);
    const itemId = await newItem("Priced later");
    const value = async () =>
      (await books.company.report("stockSummary", june)).find((r) => r.itemId === itemId)?.closing
        .value;
    const note = { type: "receiptNote", date: "2026-06-05", partyLedgerId: party };
    const received = await post(stock({ ...note, items: [line(itemId, 10, 100)] }));
    expect(await value()).toBe(100_000);
    const [offered] = await books.company.report("unbilled", {
      ...june,
      ledgerId: party,
      type: "receiptNote",
    });
    const [pending] = offered?.lines ?? [];
    const source = { ...pending?.source, noteValue: 1 };
    const billed = (over: object) =>
      invoice("purchase", party, [{ ...pending, rate: 900_000, source, ...over }]);
    expect(await problem(post(billed({ godownId: await godown() })))).toEqual([
      "NOTE_PLACE_DIFFERS",
    ]);
    // Half billed at 90: only that half changes.
    const half = await post(billed({ quantity: 5_000 }));
    expect(await value()).toBe(95_000);
    await books.company.cancel(half.id, { version: 1, reason: "x" }, key());
    await post(billed({}));
    expect(await value()).toBe(90_000);
    // The narration may still change, although the note is billed.
    const input = stock({ ...note, narration: "Late", items: [line(itemId, 10, 100)] });
    const altered = await books.company.alter(received.id, { version: 1, input }, key());
    expect(altered.document.version).toBe(2);
    const more = stock({ ...note, items: [line(itemId, 11, 100)] });
    expect(
      await problem(books.company.alter(received.id, { version: 2, input: more }, key())),
    ).toEqual(["USED_BY_OTHER_DOCUMENTS"]);
  });

  const godown = async () => {
    const id = key();
    const place = { name: `Shed ${id}`, parentId: null, isDefault: false, thirdParty: false };
    await save("godown", { id, ...place } as { id: string });
    return id;
  };
});

describe("masters", () => {
  it("keep the conversion of a unit that vouchers were entered in", async () => {
    const box = key();
    await save("unit", {
      id: box,
      name: "Carton of 12",
      kind: "simple",
      decimals: 0,
      uqc: "BOX",
    } as {
      id: string;
    });
    const alternateUnit = { unitId: box, alternate: 1_000, base: 12_000 };
    const id = await newItem("By the box", { alternateUnit });
    const { records } = await books.company.masters();
    const item = records.find((r) => r.data.id === id)?.data as { id: string };
    const ten = { ...item, alternateUnit: { ...alternateUnit, base: 10_000 } };
    await save("item", ten, 1);
    await post(invoice("sales", await newParty("Boxes"), [line(id, 1, 100, { unitId: box })]));
    expect(await problem(save("item", item, 2))).toEqual(["FIELD_CANNOT_CHANGE"]);
    const { alternateUnit: _, ...without } = ten;
    expect(await problem(save("item", without, 2))).toEqual(["FIELD_CANNOT_CHANGE"]);
    await save("item", { ...ten, name: "By the carton" } as { id: string }, 2);
  });
});

describe("people", () => {
  it("who are switched off stay out, even with an older invitation", async () => {
    const people = owner.organisation(books.org);
    const { client, email, id } = await join("operator");
    // Someone else's invitation is not touched by any of this.
    await people.invite({ email: "other@example.com", role: "auditor" });
    const old = await people.invite({ email, role: "owner" });
    await people.updateMember(id, { role: "operator", active: false });
    expect(await problem(client.acceptInvite({ token: old.token, password: PASSWORD }))).toEqual([
      "NOT_FOUND",
    ]);
    expect((await people.invites()).map((i) => i.email)).toEqual(["other@example.com"]);
    // A newer invitation is the owner's decision to let them in again.
    const first = await people.invite({ email, role: "auditor" });
    const second = await people.invite({ email, role: "auditor" });
    expect(await problem(client.findInvite(first.token))).toEqual(["NOT_FOUND"]);
    await client.acceptInvite({ token: second.token, password: PASSWORD });
    expect((await client.me()).organisations).toMatchObject([{ role: "auditor" }]);
  });

  it("can be uninvited, and changes to them are on record", async () => {
    const people = owner.organisation(books.org);
    const { token } = await people.invite({ email: "typo@example.com", role: "owner" });
    const invited = (await people.invites()).find((i) => i.email === "typo@example.com");
    await people.withdrawInvite(invited?.id ?? "");
    expect(await problem(owner.findInvite(token))).toEqual(["NOT_FOUND"]);
    const trail = await people.audit({});
    expect(trail[0]).toMatchObject({ entity: "invite", action: "alter", entityId: invited?.id });
    expect(JSON.stringify(trail)).not.toContain("token_hash");
    // A company's own trail does not mix with it.
    expect((await books.company.audit({})).every((a) => a.entity !== "invite")).toBe(true);
    const { client } = await join("operator");
    expect(await problem(client.organisation(books.org).audit({}))).toEqual(["NOT_ALLOWED"]);
    expect(await problem(client.organisation(books.org).invites())).toEqual(["NOT_ALLOWED"]);
  });

  it("without the right to post journals cannot post one as a payment", async () => {
    const { company } = await join("operator");
    const { sales, purchase, cash } = books.ids;
    const hidden = money("payment", [
      { ledgerId: sales, side: "Dr", amount: 1_000_001 },
      { ledgerId: purchase, side: "Cr", amount: 1_000_000 },
      { ledgerId: cash, side: "Cr", amount: 1 },
    ]);
    expect(await problem(post(hidden, company))).toEqual(["NEEDS_JOURNAL_RIGHT"]);
    const honest = money("payment", [
      { ledgerId: purchase, side: "Dr", amount: 100 },
      { ledgerId: cash, side: "Cr", amount: 100 },
    ]);
    expect((await post(honest, company)).document.status).toBe("posted");
  });
});

describe("damaging input", () => {
  it("is refused when it is too large for reports to add up", async () => {
    const party = await newParty("Too Large");
    const huge = receipt(party, 2_000_000_000_000, [
      { kind: "onAccount", amount: 2_000_000_000_000 },
    ]);
    expect(await problem(post(huge))).toEqual(["NUMBER_TOO_LARGE"]);
    const adjustment = { ...line(books.ids.soap, 1_000_000, 90_000_000), direction: "in" };
    const { unitId: _, ...adjusted } = adjustment;
    const journal = { type: "stockJournal", date: "2026-06-10", transfers: [] };
    expect(await problem(post(stock({ ...journal, adjustments: [adjusted] })))).toEqual([
      "NUMBER_TOO_LARGE",
    ]);
  });

  it("with a character the database cannot store is refused, not a server error", async () => {
    const party = await newParty("Nul");
    const input = receipt(party, 100, [{ kind: "onAccount", amount: 100 }]);
    (input.content as { narration?: string }).narration = "a\u0000b";
    expect(await problem(post(input))).toEqual(["REQUEST_NOT_VALID"]);
    expect(await problem(books.company.documents({ search: "a\u0000b" }))).toEqual([
      "REQUEST_NOT_VALID",
    ]);
  });
});
