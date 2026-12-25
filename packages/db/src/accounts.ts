/** Users, sessions, organisations, invitations and devices. Only hashes of secrets reach this file. */
import { N } from "./names.ts";
import type { Sql } from "./sql.ts";

const S = N.schema;

export const ROLES = ["owner", "accountant", "operator", "salesperson", "auditor"] as const;
export type Role = (typeof ROLES)[number];

export interface Person {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}
export interface OrganisationAccess {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
}

/**
 * Finds an account to sign in to, and counts the attempt as failed until `recordLogin` says
 * otherwise. Five in a row lock the account for a while.
 */
export async function beginLogin(sql: Sql, email: string) {
  const [row] = await sql.query<{ id: string; password_hash: string; locked: boolean }>(
    `select * from ${S}.auth_begin($1)`,
    [email],
  );
  return row && { id: row.id, passwordHash: row.password_hash, locked: row.locked };
}

export async function registerUser(
  sql: Sql,
  user: Person & { readonly passwordHash: string },
): Promise<void> {
  await sql.query(`select ${S}.auth_register($1, $2, $3, $4)`, [
    user.id,
    user.email,
    user.name,
    user.passwordHash,
  ]);
}

/** The password was right, so earlier failures no longer count. */
export async function recordLogin(sql: Sql, userId: string): Promise<void> {
  await sql.query(`select ${S}.auth_record($1, true)`, [userId]);
}

export async function openSession(
  sql: Sql,
  tokenHash: string,
  userId: string,
  hours: number,
): Promise<void> {
  await sql.query(`select ${S}.session_open($1, $2, $3)`, [tokenHash, userId, hours]);
}

export async function findSession(
  sql: Sql,
  tokenHash: string,
): Promise<{ user: Person; organisations: OrganisationAccess[] } | undefined> {
  const [user] = await sql.query<Person>(`select * from ${S}.session_find($1)`, [tokenHash]);
  if (!user) return undefined;
  const organisations = await sql.query<OrganisationAccess>(`select * from ${S}.session_orgs($1)`, [
    tokenHash,
  ]);
  return { user, organisations };
}

export async function closeSession(sql: Sql, tokenHash: string): Promise<void> {
  await sql.query(`select ${S}.session_close($1)`, [tokenHash]);
}

const asked = async (sql: Sql, call: string, values: string[]): Promise<boolean> => {
  const [row] = await sql.query<{ ok: boolean }>(`select ${S}.${call} as ok`, values);
  return row?.ok === true;
};

export const changePassword = (sql: Sql, tokenHash: string, passwordHash: string) =>
  asked(sql, "password_change($1, $2)", [tokenHash, passwordHash]);

export const createOrganisation = (sql: Sql, tokenHash: string, id: string, name: string) =>
  asked(sql, "organisation_create($1, $2, $3)", [tokenHash, id, name]);

export async function findInvite(sql: Sql, tokenHash: string) {
  const [row] = await sql.query<{ email: string; organisation: string; registered: boolean }>(
    `select * from ${S}.invite_find($1)`,
    [tokenHash],
  );
  return row;
}

export const acceptInvite = (sql: Sql, sessionHash: string, inviteHash: string) =>
  asked(sql, "invite_accept($1, $2)", [sessionHash, inviteHash]);

// Everything below needs an actor, and only ever sees that actor's organisation.

export interface Member extends Person {
  readonly role: Role;
  readonly active: boolean;
}

export async function listMembers(sql: Sql): Promise<Member[]> {
  return sql.query<Member>(
    `select p.id, p.email, p.name, m.role, m.active from ${S}.people() p
     join ${S}.${N.member} m on m.id = p.id order by p.name, p.id`,
  );
}

export async function updateMember(
  sql: Sql,
  userId: string,
  change: { role: Role; active: boolean },
): Promise<boolean> {
  const rows = await sql.query(
    `update ${S}.${N.member} set role = $2, active = $3 where id = $1 returning id`,
    [userId, change.role, change.active],
  );
  return rows.length === 1;
}

export async function createInvite(
  sql: Sql,
  tenantId: string,
  invite: { id: string; email: string; role: Role; tokenHash: string; days: number },
): Promise<void> {
  // Only the newest invitation of an address works.
  await sql.query(
    `update ${S}.${N.invite} set expires_at = now()
     where email = lower($1) and accepted_at is null and expires_at > now()`,
    [invite.email],
  );
  await sql.query(
    `insert into ${S}.${N.invite} (tenant_id, id, email, role, token_hash, expires_at)
     values ($1, $2, lower($3), $4, $5, now() + make_interval(days => $6))`,
    [tenantId, invite.id, invite.email, invite.role, invite.tokenHash, invite.days],
  );
}

export interface OpenInvite {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
}

/** Invitations that could still be accepted. */
export async function listInvites(sql: Sql): Promise<OpenInvite[]> {
  return sql.query<OpenInvite>(
    `select id, email, role from ${S}.${N.invite}
     where accepted_at is null and expires_at > now() order by created_at`,
  );
}

export async function withdrawInvite(sql: Sql, id: string): Promise<boolean> {
  const rows = await sql.query(
    `update ${S}.${N.invite} set expires_at = now()
     where id = $1 and accepted_at is null and expires_at > now() returning id`,
    [id],
  );
  return rows.length === 1;
}

export interface Device {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly userId: string;
  readonly revoked: boolean;
}

export async function createDevice(
  sql: Sql,
  tenantId: string,
  device: Omit<Device, "revoked"> & { readonly tokenHash: string },
): Promise<void> {
  await sql.query(
    `insert into ${S}.${N.device} (tenant_id, id, name, prefix, user_id, token_hash) values ($1, $2, $3, $4, $5, $6)`,
    [tenantId, device.id, device.name, device.prefix, device.userId, device.tokenHash],
  );
}

const DEVICE = `id, name, prefix, user_id as "userId", revoked_at is not null as revoked`;

export async function listDevices(sql: Sql): Promise<Device[]> {
  return sql.query<Device>(`select ${DEVICE} from ${S}.${N.device} order by created_at`);
}

export async function findDevice(sql: Sql, tokenHash: string): Promise<Device | undefined> {
  const [device] = await sql.query<Device>(
    `select ${DEVICE} from ${S}.${N.device} where token_hash = $1 and revoked_at is null`,
    [tokenHash],
  );
  return device;
}

export async function revokeDevice(sql: Sql, id: string): Promise<boolean> {
  const rows = await sql.query(
    `update ${S}.${N.device} set revoked_at = now() where id = $1 and revoked_at is null returning id`,
    [id],
  );
  return rows.length === 1;
}
