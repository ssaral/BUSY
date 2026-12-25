import {
  activityFromVouchers,
  allMovements,
  alter,
  cancel,
  dateOnly,
  type Masters,
  openingMovements,
  partyOutstanding,
  type Voucher,
} from "@distro/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as accounts from "./accounts.ts";
import {
  billVouchers,
  documentVersions,
  isAccounting,
  ledgerActivity,
  listDocuments,
  postedDocuments,
  saveVersions,
  stockMovements,
  takeNumber,
  vouchersOfLedgers,
} from "./documents.ts";
import { createTenant, type Tenant } from "./fixture.ts";
import { verifyBooks } from "./maintenance.ts";
import { loadMasters, mastersRevision, updateCompany, updateMaster } from "./masters.ts";
import { migrate } from "./migrate.ts";
import { N } from "./names.ts";
import { findRequest, listAudit, saveRequest } from "./records.ts";
import { sqlState } from "./sql.ts";
import { createTestDatabase, type TestDatabase } from "./testing.ts";

let db: TestDatabase;
let ours: Tenant;
let theirs: Tenant;
const S = N.schema;
const april = { from: dateOnly("2026-04-01"), to: dateOnly("2026-04-30") };

beforeAll(async () => {
  db = await createTestDatabase();
  ours = await createTenant(db, 1);
  theirs = await createTenant(db, 2);
  for (const tenant of [ours, theirs]) {
    await tenant.run((scope) => saveVersions(scope, tenant.documents, tenant.masters));
  }
}, 60_000);
afterAll(() => db.close());

/** The error code of something that must fail. */
async function refusal(work: Promise<unknown>): Promise<string | undefined> {
  try {
    await work;
  } catch (error) {
    return sqlState(error);
  }
  return "it was allowed";
}
const DENIED = "42501";
const asUs = (text: string) => refusal(ours.run((scope) => scope.sql.query(text)));

const vouchers = () => ours.documents.filter(isAccounting);
const sale = () => vouchers().find((v) => v.type === "sales") as Voucher;
const tenantTables = [
  N.member,
  N.invite,
  N.device,
  N.company,
  N.master,
  N.series,
  N.documentHead,
  N.documentVersion,
  N.ledgerLine,
  N.billLine,
  N.stockMove,
  N.externalId,
  N.request,
  N.audit,
];

describe("migrations", () => {
  it("run once only", async () => {
    expect(await migrate(db.owner)).toEqual([]);
  });

  it("let the application change a company's settings, and notice an outdated change", async () => {
    const change = { ...ours.masters.company, tradeName: "New name" };
    const save = (version: number) =>
      ours.run((scope) => updateCompany(scope.sql, change, version));
    const revision = () => ours.run((scope) => mastersRevision(scope));
    const before = Number(await revision());
    expect([await save(1), await save(1)]).toEqual([true, false]);
    expect(await revision()).toBe(before + 1);
  });

  it("protect every table with row-level security", async () => {
    const open = await db.owner.query<{ name: string }>(
      `select relname as name from pg_class where relnamespace = '${S}'::regnamespace and relkind = 'r' and not relrowsecurity`,
    );
    expect(open.map((o) => o.name)).toEqual([N.migrations]);
  });

  it("have a test for every table that belongs to an organisation", async () => {
    const found = await db.owner.query<{ name: string }>(
      `select table_name as name from information_schema.columns where table_schema = '${S}' and column_name = 'tenant_id'`,
    );
    expect(found.map((f) => f.name).sort()).toEqual([...tenantTables].sort());
  });
});

describe("keeping organisations apart (R12)", () => {
  it.each(tenantTables)("shows only our own rows in %s", async (table) => {
    const seen = await ours.run((s) =>
      s.sql.query<{ tenant_id: string }>(`select distinct tenant_id from ${S}.${table}`),
    );
    expect(seen.every((row) => row.tenant_id === ours.actor.tenantId)).toBe(true);
  });

  it("cannot read, change or add to another organisation, even by its exact ids", async () => {
    const id = theirs.companyId;
    await ours.run(async ({ sql }) => {
      expect(await sql.query(`select * from ${S}.${N.company} where id = $1`, [id])).toEqual([]);
      expect(
        await sql.query(`update ${S}.${N.company} set data = '{}' where id = $1 returning id`, [
          id,
        ]),
      ).toEqual([]);
      expect(await sql.query(`select * from ${S}.${N.organisation}`)).toHaveLength(1);
      expect((await accounts.listMembers(sql)).map((m) => m.email)).toEqual(["owner1@example.com"]);
    });
    const insert = `insert into ${S}.${N.series} values ('${theirs.actor.tenantId}', '${id}', 'sales', 'X', 2026, 1)`;
    expect(await asUs(insert)).toBe(DENIED);
    // Our own tenant id with their company does not work either.
    const mixed = `insert into ${S}.${N.series} values ('${ours.actor.tenantId}', '${id}', 'sales', 'X', 2026, 1)`;
    expect(await asUs(mixed)).toBe("23503");
  });

  it("shows nothing at all when no organisation is set", async () => {
    for (const table of tenantTables) {
      const rows = await db.transaction(null, (sql) => sql.query(`select 1 from ${S}.${table}`));
      expect(rows).toEqual([]);
    }
  });

  it("keeps users, passwords and sessions out of reach", async () => {
    expect(await asUs(`select * from ${S}.${N.user}`)).toBe(DENIED);
    expect(await asUs(`select * from ${S}.${N.session}`)).toBe(DENIED);
  });
});

describe("permanent records (R4, R9)", () => {
  const permanent = [N.documentVersion, N.ledgerLine, N.billLine, N.stockMove, N.audit];

  it.each(permanent)("refuses to change or delete rows of %s", async (table) => {
    expect(await asUs(`update ${S}.${table} set tenant_id = tenant_id`)).toBe(DENIED);
    expect(await asUs(`delete from ${S}.${table}`)).toBe(DENIED);
    expect(await asUs(`truncate ${S}.${table} cascade`)).toBe(DENIED);
    // Even the owner of the database is stopped by the trigger.
    expect(await refusal(db.owner.query(`update ${S}.${table} set tenant_id = tenant_id`))).toBe(
      "DS422",
    );
    expect(await refusal(db.owner.query(`delete from ${S}.${table}`))).toBe("DS422");
  });

  it("does not let the application switch protections off or write its own audit entries", async () => {
    expect(await asUs(`alter table ${S}.${N.documentVersion} disable trigger all`)).toBe(DENIED);
    expect(
      await asUs(
        `insert into ${S}.${N.audit} (tenant_id, user_id, action, entity, entity_id) values ('${ours.actor.tenantId}', '${ours.actor.userId}', 'create', 'x', 'x')`,
      ),
    ).toBe(DENIED);
    expect(await asUs(`update ${S}.${N.documentHead} set status = 'cancelled'`)).toBe(DENIED);
    expect(await asUs(`delete from ${S}.${N.master}`)).toBe(DENIED);
  });

  it("does not let lines be added to a voucher later", async () => {
    const line = `insert into ${S}.${N.ledgerLine} (tenant_id, company_id, document_id, version, position, date, ledger_id, amount)
      select tenant_id, company_id, document_id, version, 90, date, ledger_id, 100 from ${S}.${N.ledgerLine} limit 1`;
    expect(await asUs(line)).toBe("DS422");
  });

  it("does not let anyone post under another person's name", async () => {
    const forged = {
      ...sale(),
      id: crypto.randomUUID(),
      number: "F-1",
      made: { ...sale().made, userId: theirs.actor.userId },
    };
    expect(await refusal(ours.run((s) => saveVersions(s, [forged], ours.masters)))).toBe("DS422");
  });
});

describe("vouchers", () => {
  it("come back exactly as they were saved", async () => {
    for (const document of ours.documents) {
      const [stored] = await ours.run((s) => documentVersions(s, document.id));
      expect(stored).toEqual({ ...document, made: { ...document.made, at: expect.any(Number) } });
    }
  });

  it("must balance, whatever the application says (R2)", async () => {
    const [first, ...rest] = sale().lines;
    if (!first) throw new Error("No line");
    const lines = [{ ...first, amount: first.amount + 1 } as typeof first, ...rest];
    const bad = { ...sale(), id: crypto.randomUUID(), number: "BAD", lines };
    expect(await refusal(ours.run((s) => saveVersions(s, [bad], ours.masters)))).toBe("DS422");
    const oneLine = { ...bad, lines: [first] };
    expect(await refusal(ours.run((s) => saveVersions(s, [oneLine], ours.masters)))).toBe("DS422");
  });

  it("never use one of our numbers twice (R11)", async () => {
    const again = { ...sale(), id: crypto.randomUUID() };
    expect(await refusal(ours.run((s) => saveVersions(s, [again], ours.masters)))).toBe("23505");
  });

  it("hand out numbers in order, per series", async () => {
    const take = (prefix: string) =>
      ours.run((s) => takeNumber(s, { type: "sales", prefix, financialYear: 2026 }));
    expect([await take("A"), await take("A"), await take("B"), await take("A")]).toEqual([
      1, 2, 1, 3,
    ]);
    expect(await asUs(`update ${S}.${N.series} set last_used = 0`)).toBe("DS422");
  });

  it("keep every version when altered and cancelled, and count only the latest", async () => {
    const receipt = vouchers().find((v) => v.type === "receipt") as Voucher;
    const doubled = {
      ...receipt,
      lines: receipt.lines.map((l) => ({ ...l, amount: (l.amount * 2) as typeof l.amount })),
    };
    const fresh = { ...receipt, id: crypto.randomUUID(), number: "R-NEW" };
    const second = alter(fresh, doubled, fresh.made, 1, "typing mistake");
    if (!second.ok) throw new Error("alter");
    const third = cancel(second.value, fresh.made, 2, "entered twice");
    if (!third.ok) throw new Error("cancel");
    const before = await ours.run((s) => ledgerActivity(s, april));
    const save = (v: Voucher) => ours.run((s) => saveVersions(s, [v], ours.masters));
    await save(fresh);
    // Two people alter version 1: the second one is told.
    await save(second.value);
    expect(await refusal(save(second.value))).toBe("DS409");
    const bank = [...ours.masters.ledgers.values()].find((l) => l.name === "bank")?.id ?? "";
    const altered = await ours.run((s) => ledgerActivity(s, april));
    expect((altered.get(bank)?.debit ?? 0) - (before.get(bank)?.debit ?? 0)).toBe(100_000_000);
    await save(third.value);
    expect(await ours.run((s) => ledgerActivity(s, april))).toEqual(before);
    expect(await refusal(save({ ...third.value, version: 4, status: "posted" }))).toBe("DS422");
    const versions = await ours.run((s) => documentVersions(s, fresh.id));
    expect(versions.map((v) => [v.version, v.status, v.reason])).toEqual([
      [3, "cancelled", "entered twice"],
      [2, "posted", "typing mistake"],
      [1, "posted", undefined],
    ]);
    const trail = await ours.run((s) => listAudit(s.sql, { entityId: fresh.id, limit: 10 }));
    expect(trail.map((t) => t.action)).toEqual(["cancel", "alter", "create"]);
    expect(trail[1]).toMatchObject({
      userId: ours.actor.userId,
      before: { version: 1 },
      after: { version: 2 },
    });
  });

  it("can be listed page by page, filtered and searched", async () => {
    const types = ["sales", "purchase", "creditNote", "debitNote"] as const;
    const page = await ours.run((s) => listDocuments(s, { types, limit: 2 }));
    const last = page[1];
    if (!last) throw new Error("No page");
    const next = await ours.run((s) =>
      listDocuments(s, { types, limit: 10, after: { date: last.date, id: last.id } }),
    );
    expect([...page, ...next].map((d) => d.date)).toEqual([
      "2026-04-15",
      "2026-04-12",
      "2026-04-08",
      "2026-04-06",
      "2026-04-02",
    ]);
    const found = await ours.run((s) => listDocuments(s, { types, limit: 10, search: "Customer" }));
    expect(found.map((d) => d.type)).toEqual(["creditNote", "sales"]);
    expect(
      await ours.run((s) => listDocuments(s, { types, limit: 10, search: "%' or 1=1 --" })),
    ).toEqual([]);
  });
});

describe("reports from the database agree with the engine", () => {
  const books = () => ({ ...(ours.masters as Masters), vouchers: vouchers() });

  it("for ledger totals", async () => {
    for (const period of [april, { from: dateOnly("2026-04-07"), to: dateOnly("2026-04-12") }]) {
      const fromDatabase = await ours.run((s) => ledgerActivity(s, period));
      expect(fromDatabase).toEqual(new Map(activityFromVouchers(books(), period)));
    }
  });

  it("for stock movements", async () => {
    const stored = await ours.run((s) => stockMovements(s, { to: april.to }));
    const key = (m: object) => JSON.stringify(Object.entries(m).sort());
    const expected = allMovements(ours.documents as Voucher[], ours.masters);
    expect([...openingMovements(ours.masters), ...stored].map(key).sort()).toEqual(
      expected.map(key).sort(),
    );
  });

  it("for outstanding bills", async () => {
    const parties = [...ours.masters.ledgers.values()].filter((l) => l.billWise);
    const options = { asOf: april.to, booksBeginOn: april.from };
    const light = await ours.run((s) =>
      billVouchers(
        s,
        april.to,
        parties.map((l) => l.id),
      ),
    );
    expect(partyOutstanding(parties, light, options)).toEqual(
      partyOutstanding(parties, vouchers(), options),
    );
  });

  it("for one ledger's vouchers", async () => {
    const customer = sale().partyLedgerId ?? "";
    const found = await ours.run((s) => vouchersOfLedgers(s, [customer], april.to));
    expect(found.map((v) => v.type)).toEqual(["sales", "creditNote"]);
    expect(await ours.run((s) => postedDocuments(s, ["physicalStock"], april))).toHaveLength(1);
  });
});

describe("masters", () => {
  it("are altered only from the version the user saw, and every change is audited", async () => {
    const ledger = [...ours.masters.ledgers.values()].find((l) => l.name === "rent");
    if (!ledger) throw new Error("No ledger");
    const data = { ...ledger, name: "Shop rent" };
    const change = () => ours.run((s) => updateMaster(s, { kind: "ledger", data }, 1));
    expect([await change(), await change()]).toEqual([true, false]);
    const after = await ours.run(loadMasters);
    expect(after?.ledgers.get(ledger.id)?.name).toBe("Shop rent");
    expect(after?.revision).toBeGreaterThan(ours.masters.revision);
    const [entry] = await ours.run((s) => listAudit(s.sql, { entityId: ledger.id, limit: 1 }));
    expect(entry).toMatchObject({
      action: "alter",
      entity: "ledger",
      before: { data: { name: "rent" } },
    });
  });

  it("cannot share a name", async () => {
    const [a, b] = [...ours.masters.items.values()];
    if (!a || !b) throw new Error("No items");
    const data = { ...a, name: b.name.toUpperCase() };
    expect(await refusal(ours.run((s) => updateMaster(s, { kind: "item", data }, 1)))).toBe(
      "23505",
    );
  });
});

describe("accounts", () => {
  const plain = <T>(work: Parameters<typeof db.transaction<T>>[1]) => db.transaction(null, work);

  it("lock after five wrong passwords, and not before", async () => {
    const id = ours.actor.userId;
    const locked = async () =>
      (await plain((s) => accounts.beginLogin(s, "OWNER1@example.com")))?.locked;
    // Every attempt counts as wrong until the password turns out to be right.
    for (let i = 0; i < 5; i++) expect(await locked()).toBe(false);
    expect(await locked()).toBe(true);
    await plain((s) => accounts.recordLogin(s, id));
    for (let i = 0; i < 4; i++) expect(await locked()).toBe(false);
    await plain((s) => accounts.recordLogin(s, id));
    for (let i = 0; i < 5; i++) expect(await locked()).toBe(false);
  });

  it("give an invited person access only with the invited email, and only once", async () => {
    const guest = {
      id: crypto.randomUUID(),
      email: "guest@example.com",
      name: "Guest",
      passwordHash: "x",
    };
    await plain(async (s) => {
      await accounts.registerUser(s, guest);
      await accounts.openSession(s, "guest", guest.id, 1);
    });
    const invite = {
      id: crypto.randomUUID(),
      email: "Guest@Example.com",
      role: "auditor" as const,
      tokenHash: "inv",
      days: 7,
    };
    await ours.run((s) => accounts.createInvite(s.sql, ours.actor.tenantId, invite));
    expect(await plain((s) => accounts.acceptInvite(s, "session-2", "inv"))).toBe(false);
    expect(await plain((s) => accounts.acceptInvite(s, "guest", "inv"))).toBe(true);
    expect(await plain((s) => accounts.acceptInvite(s, "guest", "inv"))).toBe(false);
    const session = await plain((s) => accounts.findSession(s, "guest"));
    expect(session?.organisations.map((o) => o.role)).toEqual(["auditor"]);
    await ours.run((s) =>
      accounts.updateMember(s.sql, guest.id, { role: "auditor", active: false }),
    );
    expect((await plain((s) => accounts.findSession(s, "guest")))?.organisations).toEqual([]);
  });

  it("always leave an organisation with an owner", async () => {
    const change = (role: accounts.Role, active: boolean) =>
      refusal(ours.run((s) => accounts.updateMember(s.sql, ours.actor.userId, { role, active })));
    expect(await change("operator", true)).toBe("DS422");
    expect(await change("owner", false)).toBe("DS422");
  });

  it("sign other sessions out when the password changes", async () => {
    await plain((s) => accounts.openSession(s, "other", ours.actor.userId, 1));
    expect(await plain((s) => accounts.changePassword(s, "session-1", "new"))).toBe(true);
    expect(await plain((s) => accounts.findSession(s, "other"))).toBeUndefined();
    expect(await plain((s) => accounts.findSession(s, "session-1"))).toBeDefined();
  });

  it("remember answered requests per organisation", async () => {
    const saved = { userId: ours.actor.userId, fingerprint: "f", response: { id: "1" } };
    await ours.run((s) => saveRequest(s.sql, ours.actor.tenantId, "request-1", saved));
    expect(await ours.run((s) => findRequest(s.sql, "request-1"))).toEqual(saved);
    expect(await theirs.run((s) => findRequest(s.sql, "request-1"))).toBeUndefined();
  });
});

describe("checking the books after a restore", () => {
  it("finds nothing wrong in good books, and says what is wrong in damaged ones", async () => {
    expect(await verifyBooks(db.owner)).toEqual([]);
    const damaged = await createTestDatabase();
    const tenant = await createTenant(damaged, 1);
    const saved = tenant.documents.filter(isAccounting);
    await tenant.run((scope) => saveVersions(scope, saved, tenant.masters));
    const id = saved[0]?.id ?? "";
    await damaged.owner.query("set session_replication_role = replica");
    await damaged.owner.query(
      `update ${S}.${N.ledgerLine} set amount = amount + 1 where document_id = $1 and position = 0`,
      [id],
    );
    await damaged.owner.query(`update ${S}.${N.documentHead} set version = 9 where id = $1`, [id]);
    await damaged.owner.query(`delete from ${S}.${N.migrations}`);
    expect(await verifyBooks(damaged.owner)).toEqual([
      expect.stringContaining("migrations not run"),
      "1 voucher versions that do not balance",
      "1 documents whose latest version is not the current one",
    ]);
    await damaged.close();
  }, 30_000);
});
