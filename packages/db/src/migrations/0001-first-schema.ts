/**
 * The first schema. The database enforces the rules that must hold even if the API has a bug:
 * tenant isolation (R12), append-only vouchers (R4), balanced vouchers (R2), the audit trail (R9)
 * and unique voucher numbers (R11).
 */
import type { Migration } from "../migrate.ts";
import { N } from "../names.ts";

const S = N.schema;
export const table = (name: Exclude<keyof typeof N, "database" | "schema" | "appRole">) =>
  `${S}.${N[name]}`;
const t = table;
const tenant = `nullif(current_setting('app.tenant_id', true), '')::uuid`;
const actor = `nullif(current_setting('app.user_id', true), '')::uuid`;
const device = `nullif(current_setting('app.device_id', true), '')`;

/** Trigger and sign-in functions run as the owner, with a fixed search path so they cannot be hijacked. */
export const databaseFunction = (name: string, args: string, returns: string, body: string) => `
create function ${S}.${name}(${args}) returns ${returns}
language plpgsql security definer set search_path = pg_catalog, pg_temp as $fn$
${body}
$fn$`;

const fn = databaseFunction;

const tables = [
  `create table ${t("organisation")} (
    id uuid primary key,
    name text not null check (length(trim(name)) between 1 and 200),
    created_at timestamptz not null default now())`,
  `create table ${t("user")} (
    id uuid primary key,
    email text not null unique check (email = lower(email) and length(email) <= 254),
    name text not null check (length(trim(name)) between 1 and 200),
    password_hash text not null,
    failed_logins integer not null default 0,
    locked_until timestamptz,
    created_at timestamptz not null default now())`,
  `create table ${t("session")} (
    token_hash text primary key,
    user_id uuid not null references ${t("user")},
    created_at timestamptz not null default now(),
    expires_at timestamptz not null)`,
  `create index on ${t("session")} (user_id)`,
  `create table ${t("member")} (
    tenant_id uuid not null references ${t("organisation")},
    id uuid not null references ${t("user")},
    role text not null check (role in ('owner','accountant','operator','salesperson','auditor')),
    active boolean not null default true,
    created_at timestamptz not null default now(),
    primary key (tenant_id, id))`,
  `create index on ${t("member")} (id)`,
  `create table ${t("invite")} (
    tenant_id uuid not null references ${t("organisation")},
    id uuid primary key,
    email text not null check (email = lower(email)),
    role text not null check (role in ('owner','accountant','operator','salesperson','auditor')),
    token_hash text not null unique,
    expires_at timestamptz not null,
    accepted_at timestamptz,
    created_at timestamptz not null default now())`,
  `create table ${t("device")} (
    tenant_id uuid not null references ${t("organisation")},
    id uuid primary key,
    name text not null check (length(trim(name)) between 1 and 100),
    prefix text not null check (prefix ~ '^[A-Z0-9]{1,4}$'),
    token_hash text not null unique,
    user_id uuid not null references ${t("user")},
    revoked_at timestamptz,
    created_at timestamptz not null default now(),
    unique (tenant_id, prefix))`,

  `create table ${t("company")} (
    tenant_id uuid not null references ${t("organisation")},
    id uuid primary key,
    data jsonb not null,
    version integer not null default 1,
    masters_revision bigint not null default 0,
    created_at timestamptz not null default now(),
    unique (tenant_id, id))`,
  `create table ${t("master")} (
    tenant_id uuid not null,
    company_id uuid not null,
    kind text not null,
    id uuid not null,
    version integer not null default 1,
    name_scope text not null,
    name_key text,
    data jsonb not null,
    updated_at timestamptz not null default now(),
    primary key (company_id, kind, id),
    unique (company_id, name_scope, name_key),
    foreign key (tenant_id, company_id) references ${t("company")} (tenant_id, id))`,
  `create table ${t("series")} (
    tenant_id uuid not null,
    company_id uuid not null,
    type text not null,
    prefix text not null,
    financial_year integer not null,
    last_used integer not null check (last_used >= 0),
    primary key (company_id, type, prefix, financial_year),
    foreign key (tenant_id, company_id) references ${t("company")} (tenant_id, id))`,

  // The head only points at the latest version. It is kept by a trigger and can be rebuilt.
  `create table ${t("documentHead")} (
    tenant_id uuid not null,
    company_id uuid not null,
    id uuid not null,
    type text not null,
    financial_year integer not null,
    number text not null,
    own_number boolean not null,
    version integer not null,
    status text not null,
    date date not null,
    party_id uuid,
    total bigint not null,
    made_by uuid not null,
    search text not null,
    primary key (company_id, id),
    unique (id),
    foreign key (tenant_id, company_id) references ${t("company")} (tenant_id, id))`,
  // A number we issued is never used twice, even after cancelling (R11). Imported ones may repeat.
  `create unique index on ${t("documentHead")} (company_id, type, financial_year, number) where own_number`,
  `create index on ${t("documentHead")} (company_id, date desc, id desc)`,
  `create index on ${t("documentHead")} (company_id, type, date desc, id desc)`,
  `create index on ${t("documentHead")} (company_id, party_id, date desc)`,
  `create table ${t("documentVersion")} (
    tenant_id uuid not null,
    company_id uuid not null,
    document_id uuid not null,
    version integer not null check (version >= 1),
    type text not null,
    status text not null check (status in ('posted','cancelled')),
    date date not null,
    financial_year integer not null,
    number text not null check (length(number) between 1 and 60),
    own_number boolean not null default true,
    party_id uuid,
    total bigint not null,
    search text not null default '',
    content jsonb not null,
    reason text,
    made_by uuid not null references ${t("user")},
    device_id text,
    made_at timestamptz not null default now(),
    tx bigint not null default txid_current(),
    primary key (company_id, document_id, version),
    foreign key (tenant_id, company_id) references ${t("company")} (tenant_id, id))`,
  ...(
    [
      [
        "ledgerLine",
        `ledger_id uuid not null, amount bigint not null check (amount <> 0)`,
        "ledger_id",
      ],
      [
        "billLine",
        `line_no integer not null, ledger_id uuid not null, kind text not null check (kind in ('new','against','advance','onAccount')),
         ref text, due_date date, amount bigint not null check (amount <> 0)`,
        "ledger_id",
      ],
      [
        "stockMove",
        `line_id text not null, item_id uuid not null, godown_id uuid not null, batch_id uuid, kind text not null,
         quantity bigint not null, value bigint, revalues bigint`,
        "item_id",
      ],
    ] as const
  ).flatMap(([name, columns, by]) => [
    `create table ${t(name)} (
      tenant_id uuid not null,
      company_id uuid not null,
      document_id uuid not null,
      version integer not null,
      position integer not null,
      date date not null,
      ${columns},
      primary key (company_id, document_id, version, position),
      foreign key (company_id, document_id, version) references ${t("documentVersion")} (company_id, document_id, version))`,
    `create index on ${t(name)} (company_id, ${by}, date)`,
  ]),

  `create table ${t("externalId")} (
    tenant_id uuid not null,
    company_id uuid not null,
    kind text not null,
    external_id text not null,
    id uuid not null,
    primary key (company_id, kind, external_id),
    foreign key (tenant_id, company_id) references ${t("company")} (tenant_id, id))`,
  `create table ${t("request")} (
    tenant_id uuid not null references ${t("organisation")},
    key text not null check (length(key) between 8 and 100),
    user_id uuid not null,
    fingerprint text not null,
    response jsonb not null,
    created_at timestamptz not null default now(),
    primary key (tenant_id, key))`,
  `create table ${t("audit")} (
    tenant_id uuid not null,
    position bigint generated always as identity,
    company_id uuid,
    at timestamptz not null default clock_timestamp(),
    user_id uuid not null,
    device_id text,
    action text not null,
    entity text not null,
    entity_id text not null,
    before jsonb,
    after jsonb,
    primary key (tenant_id, position))`,
  `create index on ${t("audit")} (tenant_id, company_id, entity_id)`,
];

const rules = [
  // Nothing may change or remove these rows, whoever asks.
  fn(
    "refuse_change",
    "",
    "trigger",
    `begin
    raise exception 'Rows in % are permanent', tg_table_name using errcode = 'DS422';
  end`,
  ),
  ...(["documentVersion", "ledgerLine", "billLine", "stockMove", "audit"] as const).flatMap(
    (name) => [
      `create trigger permanent before update or delete on ${t(name)} for each row execute function ${S}.refuse_change()`,
      `create trigger no_truncate before truncate on ${t(name)} for each statement execute function ${S}.refuse_change()`,
    ],
  ),

  // Lines may only be written together with their version, never added to an older one.
  fn(
    "same_transaction",
    "",
    "trigger",
    `begin
    perform 1 from ${t("documentVersion")} v
      where v.company_id = new.company_id and v.document_id = new.document_id and v.version = new.version
        and v.tenant_id = new.tenant_id and v.date = new.date and v.tx = txid_current();
    if not found then
      raise exception 'Lines must be written with their version' using errcode = 'DS422';
    end if;
    return new;
  end`,
  ),
  ...(["ledgerLine", "billLine", "stockMove"] as const).map(
    (name) =>
      `create trigger with_version before insert on ${t(name)} for each row execute function ${S}.same_transaction()`,
  ),

  // Each new version must follow the one before it. Locking the head makes two people take turns.
  fn(
    "check_turn",
    "",
    "trigger",
    `declare
    head ${t("documentHead")}%rowtype;
  begin
    if new.tx <> txid_current() then
      raise exception 'Wrong transaction' using errcode = 'DS422';
    end if;
    if new.made_by is distinct from ${actor} then
      raise exception 'Documents carry the name of whoever made them' using errcode = 'DS422';
    end if;
    if new.version = 1 then return new; end if;
    select * into head from ${t("documentHead")}
      where company_id = new.company_id and id = new.document_id and tenant_id = new.tenant_id for update;
    if not found or head.version <> new.version - 1 then
      raise exception 'Someone else changed this document' using errcode = 'DS409';
    end if;
    if head.status <> 'posted' then
      raise exception 'A cancelled document cannot change' using errcode = 'DS422';
    end if;
    if head.type <> new.type or head.financial_year <> new.financial_year or head.number <> new.number
       or head.own_number <> new.own_number then
      raise exception 'Type, year and number cannot change' using errcode = 'DS422';
    end if;
    return new;
  end`,
  ),
  `create trigger check_turn before insert on ${t("documentVersion")} for each row execute function ${S}.check_turn()`,
  fn(
    "move_head",
    "",
    "trigger",
    `begin
    if new.version = 1 then
      insert into ${t("documentHead")} (tenant_id, company_id, id, type, financial_year, number, own_number,
        version, status, date, party_id, total, made_by, search)
      values (new.tenant_id, new.company_id, new.document_id, new.type, new.financial_year, new.number,
        new.own_number, 1, new.status, new.date, new.party_id, new.total, new.made_by, new.search);
      return new;
    end if;
    update ${t("documentHead")} set version = new.version, status = new.status, date = new.date,
      party_id = new.party_id, total = new.total, search = new.search
      where company_id = new.company_id and id = new.document_id;
    return new;
  end`,
  ),
  `create trigger move_head after insert on ${t("documentVersion")} for each row execute function ${S}.move_head()`,

  // Checked at commit, when all lines are in.
  fn(
    "check_balance",
    "",
    "trigger",
    `declare
    lines integer;
    total numeric;
  begin
    if new.status <> 'posted' or new.type not in
      ('sales','purchase','receipt','payment','journal','contra','creditNote','debitNote') then
      return null;
    end if;
    select count(*), coalesce(sum(amount), 0) into lines, total from ${t("ledgerLine")}
      where company_id = new.company_id and document_id = new.document_id and version = new.version;
    if lines < 2 or total <> 0 then
      raise exception 'Debits and credits do not match' using errcode = 'DS422';
    end if;
    return null;
  end`,
  ),
  `create constraint trigger balanced after insert on ${t("documentVersion")}
    deferrable initially deferred for each row execute function ${S}.check_balance()`,

  fn(
    "series_forward",
    "",
    "trigger",
    `begin
    if new.last_used <= old.last_used or (new.company_id, new.type, new.prefix, new.financial_year)
       is distinct from (old.company_id, old.type, old.prefix, old.financial_year) then
      raise exception 'Voucher numbers only go up' using errcode = 'DS422';
    end if;
    return new;
  end`,
  ),
  `create trigger forward before update on ${t("series")} for each row execute function ${S}.series_forward()`,

  fn(
    "masters_changed",
    "",
    "trigger",
    `begin
    update ${t("company")} set masters_revision = masters_revision + 1 where id = new.company_id;
    return null;
  end`,
  ),
  `create trigger changed after insert or update on ${t("master")} for each row execute function ${S}.masters_changed()`,

  fn(
    "keep_an_owner",
    "",
    "trigger",
    `begin
    if not exists (select 1 from ${t("member")} where tenant_id = new.tenant_id and role = 'owner' and active) then
      raise exception 'An organisation needs an owner' using errcode = 'DS422';
    end if;
    return null;
  end`,
  ),
  `create trigger owner_left after update on ${t("member")} for each row execute function ${S}.keep_an_owner()`,

  // The audit trail is written by the database, so no code path can skip it (R9).
  fn(
    "write_audit",
    "",
    "trigger",
    `declare
    -- Full contents of documents stay in their own permanent versions, so they are not repeated.
    hidden text[] := case when tg_table_name = '${N.documentVersion}'
      then array['tx', 'content', 'search'] else array['token_hash'] end;
    row_after jsonb := to_jsonb(new) - hidden;
    row_before jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - hidden end;
  begin
    if ${actor} is null then
      raise exception 'Every change needs a user' using errcode = 'DS422';
    end if;
    if tg_table_name = '${N.documentVersion}' and (row_after ->> 'version')::integer > 1 then
      select to_jsonb(v) - hidden into row_before from ${t("documentVersion")} v
        where v.company_id = new.company_id and v.document_id = new.document_id and v.version = new.version - 1;
    end if;
    insert into ${t("audit")} (tenant_id, company_id, user_id, device_id, action, entity, entity_id, before, after)
    values (new.tenant_id,
      case when tg_argv[0] = 'company' then (row_after ->> 'id')::uuid else (row_after ->> 'company_id')::uuid end,
      ${actor}, ${device},
      case when tg_table_name = '${N.documentVersion}' and (row_after ->> 'version')::integer > 1
             then case when row_after ->> 'status' = 'cancelled' then 'cancel' else 'alter' end
           when tg_op = 'UPDATE' then 'alter' else 'create' end,
      coalesce(row_after ->> 'kind', row_after ->> 'type', tg_argv[0]),
      coalesce(row_after ->> 'document_id', row_after ->> 'id'),
      row_before, row_after);
    return null;
  end`,
  ),
  ...(["member", "invite", "device", "master", "documentVersion"] as const).map(
    (name) =>
      `create trigger audit after insert or update on ${t(name)} for each row execute function ${S}.write_audit('${name}')`,
  ),
  // Not on every bump of masters_revision, only when the settings change.
  `create trigger audit_new after insert on ${t("company")} for each row execute function ${S}.write_audit('company')`,
  `create trigger audit_change after update on ${t("company")} for each row
    when (old.data is distinct from new.data) execute function ${S}.write_audit('company')`,
];

/** Signing in happens before any tenant is known, so it goes through these narrow functions. */
const signIn = [
  fn(
    "auth_find",
    "p_email text",
    "table (id uuid, password_hash text, locked boolean)",
    `begin
    return query select u.id, u.password_hash, coalesce(u.locked_until > now(), false)
      from ${t("user")} u where u.email = lower(p_email);
  end`,
  ),
  fn(
    "auth_register",
    "p_id uuid, p_email text, p_name text, p_hash text",
    "void",
    `begin
    insert into ${t("user")} (id, email, name, password_hash) values (p_id, lower(p_email), p_name, p_hash);
  end`,
  ),
  // Five wrong passwords lock the account for 15 minutes.
  fn(
    "auth_record",
    "p_id uuid, p_ok boolean",
    "void",
    `begin
    update ${t("user")} set
      failed_logins = case when p_ok or failed_logins >= 4 then 0 else failed_logins + 1 end,
      locked_until = case when not p_ok and failed_logins >= 4 then now() + interval '15 minutes'
                          when p_ok then null else locked_until end
      where id = p_id;
  end`,
  ),
  fn(
    "session_open",
    "p_hash text, p_user uuid, p_hours integer",
    "void",
    `begin
    delete from ${t("session")} where user_id = p_user and expires_at < now();
    insert into ${t("session")} (token_hash, user_id, expires_at)
      values (p_hash, p_user, now() + make_interval(hours => p_hours));
  end`,
  ),
  fn(
    "session_find",
    "p_hash text",
    "table (id uuid, email text, name text)",
    `begin
    return query select u.id, u.email, u.name from ${t("session")} s join ${t("user")} u on u.id = s.user_id
      where s.token_hash = p_hash and s.expires_at > now();
  end`,
  ),
  fn(
    "session_orgs",
    "p_hash text",
    "table (id uuid, name text, role text)",
    `begin
    return query select o.id, o.name, m.role from ${t("session")} s
      join ${t("member")} m on m.id = s.user_id and m.active
      join ${t("organisation")} o on o.id = m.tenant_id
      where s.token_hash = p_hash and s.expires_at > now() order by o.name;
  end`,
  ),
  fn(
    "session_close",
    "p_hash text",
    "void",
    `begin
    delete from ${t("session")} where token_hash = p_hash;
  end`,
  ),
  // Changing the password signs every other session out.
  fn(
    "password_change",
    "p_session text, p_hash text",
    "boolean",
    `declare
    who uuid;
  begin
    select user_id into who from ${t("session")} where token_hash = p_session and expires_at > now();
    if who is null then return false; end if;
    update ${t("user")} set password_hash = p_hash where id = who;
    delete from ${t("session")} where user_id = who and token_hash <> p_session;
    return true;
  end`,
  ),
  fn(
    "organisation_create",
    "p_session text, p_id uuid, p_name text",
    "boolean",
    `declare
    who uuid;
  begin
    select user_id into who from ${t("session")} where token_hash = p_session and expires_at > now();
    if who is null then return false; end if;
    perform set_config('app.user_id', who::text, true);
    insert into ${t("organisation")} (id, name) values (p_id, p_name);
    insert into ${t("member")} (tenant_id, id, role) values (p_id, who, 'owner');
    return true;
  end`,
  ),
  fn(
    "invite_find",
    "p_hash text",
    "table (email text, organisation text, registered boolean)",
    `begin
    return query select i.email, o.name, exists (select 1 from ${t("user")} u where u.email = i.email)
      from ${t("invite")} i join ${t("organisation")} o on o.id = i.tenant_id
      where i.token_hash = p_hash and i.accepted_at is null and i.expires_at > now();
  end`,
  ),
  // The signed-in user's email must be the invited one.
  fn(
    "invite_accept",
    "p_session text, p_hash text",
    "boolean",
    `declare
    who uuid;
    invited ${t("invite")}%rowtype;
  begin
    select s.user_id into who from ${t("session")} s where s.token_hash = p_session and s.expires_at > now();
    if who is null then return false; end if;
    perform set_config('app.user_id', who::text, true);
    update ${t("invite")} i set accepted_at = now()
      from ${t("user")} u
      where i.token_hash = p_hash and i.accepted_at is null and i.expires_at > now()
        and u.id = who and u.email = i.email
      returning i.* into invited;
    if not found then return false; end if;
    insert into ${t("member")} (tenant_id, id, role) values (invited.tenant_id, who, invited.role)
      on conflict (tenant_id, id) do update set role = excluded.role, active = true;
    return true;
  end`,
  ),
  // Names of people in the current tenant only.
  fn(
    "people",
    "",
    "table (id uuid, email text, name text)",
    `begin
    return query select u.id, u.email, u.name from ${t("user")} u
      join ${t("member")} m on m.id = u.id where m.tenant_id = ${tenant};
  end`,
  ),
];

const app = N.appRole;
const access = [
  `do $$ begin
    if not exists (select 1 from pg_roles where rolname = '${app}') then
      create role ${app} nologin nosuperuser nobypassrls nocreatedb nocreaterole;
    end if;
  end $$`,
  `revoke all on schema ${S} from public`,
  `revoke all on all tables in schema ${S} from public`,
  `revoke all on all functions in schema ${S} from public`,
  `grant usage on schema ${S} to ${app}`,
  ...[
    "auth_find(text)",
    "auth_register(uuid, text, text, text)",
    "auth_record(uuid, boolean)",
    "session_open(text, uuid, integer)",
    "session_find(text)",
    "session_orgs(text)",
    "session_close(text)",
    "password_change(text, text)",
    "organisation_create(text, uuid, text)",
    "invite_find(text)",
    "invite_accept(text, text)",
    "people()",
  ].map((f) => `grant execute on function ${S}.${f} to ${app}`),
  // Users and sessions: no direct access at all. No table allows DELETE.
  `alter table ${t("user")} enable row level security`,
  `alter table ${t("session")} enable row level security`,
  `alter table ${t("organisation")} enable row level security`,
  `create policy own on ${t("organisation")} for select to ${app} using (id = ${tenant})`,
  `grant select on ${t("organisation")} to ${app}`,
  ...(
    [
      ["member", "select, update (role, active)"],
      ["invite", "select, insert"],
      ["device", "select, insert, update (revoked_at)"],
      ["company", "select, insert, update (data, version)"],
      ["master", "select, insert, update (data, version, name_scope, name_key, updated_at)"],
      ["series", "select, insert, update (last_used)"],
      ["documentHead", "select"],
      ["documentVersion", "select, insert"],
      ["ledgerLine", "select, insert"],
      ["billLine", "select, insert"],
      ["stockMove", "select, insert"],
      ["externalId", "select, insert"],
      ["request", "select, insert"],
      ["audit", "select"],
    ] as const
  ).flatMap(([name, rights]) => [
    `alter table ${t(name)} enable row level security`,
    `create policy tenant on ${t(name)} to ${app} using (tenant_id = ${tenant}) with check (tenant_id = ${tenant})`,
    `grant ${rights} on ${t(name)} to ${app}`,
  ]),
];

export const firstSchema: Migration = {
  id: "0001-first-schema",
  statements: [...tables, ...rules, ...signIn, ...access],
};
