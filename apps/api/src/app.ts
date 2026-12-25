/**
 * The API: authenticate, check permissions, let the engine decide, store in one transaction.
 * Every route is listed here so that who may do what can be read in one place.
 */
import { createHash } from "node:crypto";
import {
  type Clock,
  type Company,
  type IdGenerator,
  isCashOrBank,
  type MadeBy,
  newCompanyMasters,
  validateCompany,
} from "@distro/core";
import {
  type Actor,
  acceptInvite,
  beginLogin,
  changePassword,
  closeSession,
  createDevice,
  createInvite,
  createOrganisation,
  type Database,
  type DocumentFilter,
  type DocumentType,
  documentVersions,
  findDevice,
  findInvite,
  findRequest,
  findSession,
  insertCompany,
  insertMasters,
  listAudit,
  listCompanies,
  listDevices,
  listDocuments,
  listInvites,
  listMembers,
  lockCompany,
  openSession,
  type Person,
  RULE_BROKEN,
  recordLogin,
  registerUser,
  revokeDevice,
  type Scope,
  type Sql,
  saveRequest,
  sqlState,
  UNIQUE_VIOLATION,
  updateCompany,
  updateMember,
  VERSION_CONFLICT,
  withdrawInvite,
} from "@distro/db";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError, conflict, forbidden, notFound, refused } from "./errors.ts";
import { MasterCache, saveMaster, visibleMasters } from "./masters-service.ts";
import { DOCUMENT_TYPES, PERMISSIONS, type Permissions } from "./permissions.ts";
import { alterDocument, cancelDocument, postNew } from "./posting.ts";
import { runReport } from "./reports.ts";
import * as s from "./schemas.ts";
import {
  checkPassword,
  DEFAULT_COST,
  type HashCost,
  hashPassword,
  hashToken,
  newToken,
} from "./secrets.ts";
import { exportToTally, importFromTally } from "./tally-service.ts";

export interface AppOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  /** Where the web app is served. Changes sent from any other site are refused. */
  readonly webOrigin: string;
  readonly allowSignUp: boolean;
  /** How many proxies of our own stand in front. Addresses added before theirs may be forged. */
  readonly proxies?: number;
  /** Lower only in tests. */
  readonly hashCost?: HashCost;
  readonly limits?: { readonly requests: number; readonly signIns: number };
  readonly logger?: boolean;
}

const SESSION_HOURS = 12;
const INVITE_DAYS = 7;
const SMALL_BODY = 2 * 1024 * 1024;
const TALLY_BODY = 60 * 1024 * 1024;

/** Everything a signed-in request to an organisation carries. */
interface Caller {
  readonly user: Person;
  readonly actor: Actor;
  readonly may: Permissions;
}
interface InCompany extends Caller {
  readonly scope: Scope;
  readonly made: MadeBy;
  readonly devicePrefix: string;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues
    .slice(0, 20)
    .map((i) => ({ path: i.path.join("."), message: i.message }));
  throw new ApiError(400, "REQUEST_NOT_VALID", issues);
}

const hasNul = (value: unknown): boolean =>
  typeof value === "string"
    ? value.includes("\0")
    : typeof value === "object" && value !== null && Object.values(value).some(hasNul);

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { database, clock, ids, webOrigin } = options;
  const cost = options.hashCost ?? DEFAULT_COST;
  const secure = webOrigin.startsWith("https:");
  // The __Host- prefix stops other sites on the same domain from setting this cookie.
  const cookieName = secure ? "__Host-session" : "session";
  const cache = new MasterCache();
  const app = Fastify({
    logger: options.logger
      ? {
          serializers: {
            // Without the query, which may hold a customer's name being searched for.
            req: (request: FastifyRequest) => ({
              method: request.method,
              url: request.url.replace(/\?.*/s, ""),
              remoteAddress: request.ip,
            }),
          },
          redact: [
            "req.headers.cookie",
            "req.headers.authorization",
            'req.headers["x-device-token"]',
          ],
        }
      : false,
    // `true` would believe an address the client made up, and so defeat the limit on sign-ins.
    trustProxy: (_address, hop) => hop < (options.proxies ?? 0),
    bodyLimit: SMALL_BODY,
  });
  // Used when an email is unknown, so that a wrong email takes as long as a wrong password.
  const nobody = await hashPassword(newToken(), cost);

  await app.register(cookie);
  const limits = options.limits ?? { requests: 600, signIns: 10 };
  await app.register(rateLimit, { max: limits.requests, timeWindow: "1 minute" });
  const strict = { config: { rateLimit: { max: limits.signIns, timeWindow: "1 minute" } } };

  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store");
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    reply.header("referrer-policy", "no-referrer");
    if (secure) reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
    // Browsers always send Origin with changes, so a page on another site cannot act for the user.
    if (
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      request.headers.origin !== webOrigin
    ) {
      throw new ApiError(403, "WRONG_ORIGIN");
    }
  });

  // The database cannot store this character, and no real text contains it.
  app.addHook("preHandler", async (request) => {
    if (hasNul(request.body) || hasNul(request.query)) throw new ApiError(400, "REQUEST_NOT_VALID");
  });

  app.setErrorHandler((error, request, reply) => {
    const send = (status: number, code: string, details?: unknown) =>
      reply.code(status).send({ error: { code, ...(details === undefined ? {} : { details }) } });
    if (error instanceof ApiError) return send(error.status, error.code, error.details);
    const state = sqlState(error);
    if (state === VERSION_CONFLICT || state === UNIQUE_VIOLATION)
      return send(409, "CHANGED_BY_SOMEONE_ELSE");
    if (state === RULE_BROKEN)
      return send(422, "RULE_BROKEN", [{ code: "RULE_BROKEN", message: (error as Error).message }]);
    // The engine throws this when figures go past what can be stored exactly.
    if (error instanceof RangeError) return send(422, "NOT_VALID", [{ code: "NUMBER_TOO_LARGE" }]);
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status === 429) return send(429, "TOO_MANY_REQUESTS");
    if (status >= 400 && status < 500) return send(status, "REQUEST_NOT_VALID");
    // Not the whole error: the database's own details can repeat what the user entered.
    const { name, message, stack } = error as Error;
    request.log.error({ name, message, stack, state });
    return send(500, "SERVER_ERROR");
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: { code: "NOT_FOUND" } }),
  );

  // --- Signing in ---

  const plain = <T>(work: (sql: Sql) => Promise<T>) => database.transaction(null, work);
  const sessionOf = (request: FastifyRequest) => {
    const token = request.cookies[cookieName];
    return token === undefined ? undefined : hashToken(token);
  };
  const signedIn = async (request: FastifyRequest) => {
    const hash = sessionOf(request);
    const session = hash && (await plain((sql) => findSession(sql, hash)));
    if (!session) throw new ApiError(401, "NOT_SIGNED_IN");
    return { ...session, hash };
  };
  const startSession = async (reply: FastifyReply, userId: string): Promise<string> => {
    const token = newToken();
    const hash = hashToken(token);
    await plain((sql) => openSession(sql, hash, userId, SESSION_HOURS));
    reply.setCookie(cookieName, token, {
      httpOnly: true,
      secure,
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_HOURS * 3600,
    });
    return hash;
  };
  const signIn = async (email: string, password: string): Promise<string> => {
    const login = await plain((sql) => beginLogin(sql, email));
    const matches = await checkPassword(password, login?.passwordHash ?? nobody);
    // A locked account gives the same answer, or the lock would tell which emails have accounts.
    if (!login || login.locked || !matches) throw new ApiError(401, "WRONG_EMAIL_OR_PASSWORD");
    await plain((sql) => recordLogin(sql, login.id));
    return login.id;
  };

  app.get("/api/health", async () => ({ ok: true }));

  app.post("/api/auth/sign-up", strict, async (request, reply) => {
    if (!options.allowSignUp) throw forbidden();
    const { email, name, password, organisation } = parse(s.signUp, request.body);
    const id = ids.next();
    const passwordHash = await hashPassword(password, cost);
    await plain((sql) => registerUser(sql, { id, email, name, passwordHash })).catch((error) => {
      throw sqlState(error) === UNIQUE_VIOLATION ? new ApiError(409, "EMAIL_IN_USE") : error;
    });
    const session = await startSession(reply, id);
    await plain((sql) => createOrganisation(sql, session, ids.next(), organisation));
    return plain((sql) => findSession(sql, session));
  });

  app.post("/api/auth/sign-in", strict, async (request, reply) => {
    const { email, password } = parse(s.logIn, request.body);
    const session = await startSession(reply, await signIn(email, password));
    return plain((sql) => findSession(sql, session));
  });

  app.post("/api/auth/sign-out", async (request, reply) => {
    const hash = sessionOf(request);
    if (hash) await plain((sql) => closeSession(sql, hash));
    reply.clearCookie(cookieName, { path: "/", secure });
    return { ok: true };
  });

  app.get("/api/me", async (request) => {
    const { user, organisations } = await signedIn(request);
    return { user, organisations };
  });

  app.post("/api/auth/password", strict, async (request) => {
    const { user, hash } = await signedIn(request);
    const { current, next } = parse(s.changePassword, request.body);
    await signIn(user.email, current);
    const passwordHash = await hashPassword(next, cost);
    await plain((sql) => changePassword(sql, hash, passwordHash));
    return { ok: true };
  });

  app.post("/api/auth/invite", strict, async (request) => {
    const { token } = parse(z.strictObject({ token: s.token }), request.body);
    const invite = await plain((sql) => findInvite(sql, hashToken(token)));
    if (!invite) throw notFound();
    return invite;
  });

  app.post("/api/auth/accept-invite", strict, async (request, reply) => {
    const { token, name, password } = parse(s.acceptInvite, request.body);
    const hash = hashToken(token);
    const invite = await plain((sql) => findInvite(sql, hash));
    if (!invite) throw notFound();
    let userId: string;
    if (invite.registered) {
      userId = await signIn(invite.email, password);
    } else {
      const signUp = { email: invite.email, name, password, organisation: "-" };
      const user = parse(s.signUp, signUp);
      userId = ids.next();
      const passwordHash = await hashPassword(password, cost);
      await plain((sql) =>
        registerUser(sql, { id: userId, email: user.email, name: user.name, passwordHash }),
      );
    }
    const session = await startSession(reply, userId);
    if (!(await plain((sql) => acceptInvite(sql, session, hash)))) throw notFound();
    return plain((sql) => findSession(sql, session));
  });

  app.post("/api/orgs", async (request) => {
    const { hash } = await signedIn(request);
    if (!options.allowSignUp) throw forbidden();
    const { name } = parse(s.newOrganisation, request.body);
    const id = ids.next();
    await plain((sql) => createOrganisation(sql, hash, id, name));
    return { id, name, role: "owner" };
  });

  // --- Inside one organisation ---

  const callerOf = async (request: FastifyRequest): Promise<Caller> => {
    const { user, organisations } = await signedIn(request);
    const { org } = request.params as { org: string };
    const membership = organisations.find((o) => o.id === org);
    // The same answer whether it does not exist or is not theirs.
    if (!membership) throw notFound();
    return {
      user,
      may: PERMISSIONS[membership.role],
      actor: { tenantId: membership.id, userId: user.id },
    };
  };
  const inOrganisation = async <T>(
    request: FastifyRequest,
    allowed: (may: Permissions) => boolean,
    work: (sql: Sql, caller: Caller) => Promise<T>,
  ): Promise<T> => {
    const caller = await callerOf(request);
    if (!allowed(caller.may)) throw forbidden();
    return database.transaction(caller.actor, (sql) => work(sql, caller));
  };
  const anyone = () => true;
  const params = (request: FastifyRequest) => request.params as Record<string, string>;
  const idParam = (request: FastifyRequest, name: string) => {
    const checked = s.id.safeParse(params(request)[name]);
    if (!checked.success) throw notFound();
    return checked.data;
  };

  app.get("/api/orgs/:org/members", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      (sql) => listMembers(sql),
    ),
  );

  app.put("/api/orgs/:org/members/:user", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      async (sql) => {
        const change = parse(s.memberChange, request.body);
        if (!(await updateMember(sql, idParam(request, "user"), change))) throw notFound();
        return { ok: true };
      },
    ),
  );

  app.post("/api/orgs/:org/invites", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      async (sql, { actor }) => {
        const { email, role } = parse(s.invite, request.body);
        const token = newToken();
        await createInvite(sql, actor.tenantId, {
          id: ids.next(),
          email,
          role,
          tokenHash: hashToken(token),
          days: INVITE_DAYS,
        });
        // Shown once, for the owner to pass on. Sending email needs a mail service (ADR 0014).
        return { token, days: INVITE_DAYS };
      },
    ),
  );

  app.get("/api/orgs/:org/invites", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      (sql) => listInvites(sql),
    ),
  );

  app.delete("/api/orgs/:org/invites/:invite", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      async (sql) => {
        if (!(await withdrawInvite(sql, idParam(request, "invite")))) throw notFound();
        return { ok: true };
      },
    ),
  );

  // Changes to people and devices belong to no company, so they have a trail of their own.
  app.get("/api/orgs/:org/audit", (request) =>
    inOrganisation(
      request,
      (m) => m.seeAudit,
      (sql) => listAudit(sql, { companyId: null, ...parse(s.auditQuery, request.query) }),
    ),
  );

  app.get("/api/orgs/:org/devices", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      (sql) => listDevices(sql),
    ),
  );

  app.post("/api/orgs/:org/devices", (request) =>
    inOrganisation(
      request,
      (m) => m.create.length > 0,
      async (sql, { actor }) => {
        const { name, prefix } = parse(s.newDevice, request.body);
        const token = newToken();
        const device = { id: ids.next(), name, prefix, userId: actor.userId };
        await createDevice(sql, actor.tenantId, { ...device, tokenHash: hashToken(token) });
        return { ...device, token };
      },
    ),
  );

  app.delete("/api/orgs/:org/devices/:device", (request) =>
    inOrganisation(
      request,
      (m) => m.managePeople,
      async (sql) => {
        if (!(await revokeDevice(sql, idParam(request, "device")))) throw notFound();
        return { ok: true };
      },
    ),
  );

  app.get("/api/orgs/:org/companies", (request) =>
    inOrganisation(request, anyone, (sql) => listCompanies(sql)),
  );

  const checkedCompany = (company: Company): Company => {
    const checked = validateCompany(company);
    if (!checked.ok) throw refused(checked.error);
    return checked.value;
  };

  app.post("/api/orgs/:org/companies", (request) =>
    inOrganisation(
      request,
      (m) => m.manageCompany,
      async (sql, { actor }) => {
        const company = checkedCompany({ ...parse(s.company, request.body), id: ids.next() });
        await insertCompany(sql, actor.tenantId, company);
        const scope = { sql, tenantId: actor.tenantId, companyId: company.id };
        await insertMasters(scope, newCompanyMasters(company, ids));
        return { company, version: 1 };
      },
    ),
  );

  // --- Inside one company ---

  /**
   * Runs work inside one company. With an `Idempotency-Key` header, a repeated request gets the
   * first answer again instead of posting twice.
   */
  const inCompany = async <T>(
    request: FastifyRequest,
    allowed: (may: Permissions) => boolean,
    work: (c: InCompany) => Promise<T>,
  ): Promise<T> => {
    const companyId = idParam(request, "company");
    return inOrganisation(request, allowed, async (sql, caller) => {
      const key = request.method === "GET" ? undefined : request.headers["idempotency-key"];
      const body = typeof request.body === "object" ? JSON.stringify(request.body) : "";
      const fingerprint = createHash("sha256")
        .update(`${request.method} ${request.url}\n${body}`)
        .digest("hex");
      if (typeof key === "string") {
        if (key.length < 8 || key.length > 100)
          throw new ApiError(400, "IDEMPOTENCY_KEY_NOT_VALID");
        const earlier = await findRequest(sql, key);
        if (earlier) {
          if (earlier.userId !== caller.user.id || earlier.fingerprint !== fingerprint) {
            throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED");
          }
          return earlier.response as T;
        }
      }
      const token = request.headers["x-device-token"];
      const device =
        typeof token === "string" ? await findDevice(sql, hashToken(token)) : undefined;
      if (typeof token === "string" && device?.userId !== caller.user.id)
        throw new ApiError(401, "DEVICE_NOT_KNOWN");
      const scope = { sql, tenantId: caller.actor.tenantId, companyId };
      const made = { userId: caller.user.id, deviceId: device?.id ?? "web", at: clock.now() };
      const result = await work({ ...caller, scope, made, devicePrefix: device?.prefix ?? "" });
      if (typeof key === "string") {
        await saveRequest(sql, caller.actor.tenantId, key, {
          userId: caller.user.id,
          fingerprint,
          response: result,
        });
      }
      return result;
    });
  };
  const at = "/api/orgs/:org/companies/:company";

  app.put(at, (request) =>
    inCompany(
      request,
      (m) => m.manageCompany,
      async ({ scope }) => {
        const { company, version } = parse(s.companyChange, request.body);
        const masters = await cache.get(scope);
        const next = checkedCompany({ ...company, id: scope.companyId });
        if (next.booksBeginOn !== masters.company.booksBeginOn) {
          throw refused([{ code: "FIELD_CANNOT_CHANGE", field: "booksBeginOn" }]);
        }
        if (!(await updateCompany(scope.sql, next, version))) throw conflict();
        return { company: next, version: version + 1 };
      },
    ),
  );

  app.get(`${at}/masters`, (request) =>
    inCompany(request, anyone, async ({ scope, may }) => {
      const masters = await cache.get(scope);
      return {
        company: masters.company,
        revision: masters.revision,
        records: visibleMasters(masters, may),
      };
    }),
  );

  app.post(`${at}/masters`, (request) =>
    inCompany(
      request,
      (m) => m.editMasters.length > 0,
      async ({ scope, may }) => {
        const { change, version } = parse(s.saveMaster, request.body);
        if (!may.editMasters.includes(change.kind)) throw forbidden();
        await lockCompany(scope);
        return saveMaster(scope, await cache.get(scope), change, version);
      },
    ),
  );

  app.get(`${at}/documents`, (request) =>
    inCompany(
      request,
      (m) => m.view.length > 0,
      async ({ scope, may, user }) => {
        const { types, afterDate, afterId, ...rest } = parse(s.documentQuery, request.query);
        const asked = types === undefined ? DOCUMENT_TYPES : types.split(",");
        const filter: DocumentFilter = {
          ...rest,
          types: may.view.filter((t) => (asked as readonly string[]).includes(t)),
          ...(may.ownDocumentsOnly ? { madeBy: user.id } : {}),
          ...(afterDate && afterId ? { after: { date: afterDate, id: afterId } } : {}),
        };
        return listDocuments(scope, filter);
      },
    ),
  );

  /** Finds a document this role may use, or answers as if it did not exist. */
  const visibleVersions = async ({ scope, may, user }: InCompany, id: string) => {
    const versions = await documentVersions(scope, id);
    const first = versions.at(-1);
    if (!first || !may.view.includes(first.type)) throw notFound();
    if (may.ownDocumentsOnly && first.made.userId !== user.id) throw notFound();
    return versions;
  };
  /** Someone who cannot see an account must not be able to post to it by knowing its id. */
  const onlyVisibleLedgers = async ({ scope, may }: InCompany, input: s.DocumentInput) => {
    if (may.seeCosts) return;
    const visible = new Set(visibleMasters(await cache.get(scope), may).map((r) => r.data.id));
    const { content } = input;
    const used = [
      ...("partyLedgerId" in content && content.partyLedgerId ? [content.partyLedgerId] : []),
      ...(input.form === "voucher" ? input.content.lines.map((l) => l.ledgerId) : []),
    ];
    if (!used.every((id) => visible.has(id))) throw refused([{ code: "LEDGER_NOT_FOUND" }]);
  };
  /**
   * Money received or paid goes into or out of cash or bank. Anything else on that side is a
   * journal in disguise, so it needs the right to post journals.
   */
  const onlyMoney = async ({ scope, may }: InCompany, { content }: s.DocumentInput) => {
    if (may.create.includes("journal")) return;
    if (content.type !== "receipt" && content.type !== "payment") return;
    const { ledgers, tree } = await cache.get(scope);
    const moneySide = content.type === "receipt" ? "Dr" : "Cr";
    const other = content.lines.findIndex((l) => {
      const ledger = l.side === moneySide ? ledgers.get(l.ledgerId) : undefined;
      return ledger !== undefined && !isCashOrBank(ledger, tree);
    });
    if (other >= 0) throw refused([{ code: "NEEDS_JOURNAL_RIGHT", lineIndex: other }]);
  };
  const allow = (types: readonly DocumentType[], type: DocumentType) => {
    if (!types.includes(type)) throw forbidden();
  };

  app.get(`${at}/documents/:id`, (request) =>
    inCompany(
      request,
      (m) => m.view.length > 0,
      (c) => visibleVersions(c, idParam(request, "id")),
    ),
  );

  app.post(`${at}/documents`, (request) =>
    inCompany(
      request,
      (m) => m.create.length > 0,
      async (c) => {
        const { id, input } = parse(s.postDocument, request.body);
        allow(c.may.create, input.content.type);
        await onlyVisibleLedgers(c, input);
        await onlyMoney(c, input);
        return postNew(c.scope, await cache.get(c.scope), id, input, c.made, c.devicePrefix);
      },
    ),
  );

  app.put(`${at}/documents/:id`, (request) =>
    inCompany(
      request,
      (m) => m.alter.length > 0,
      async (c) => {
        const change = parse(s.alterDocument, request.body);
        const id = idParam(request, "id");
        const [current] = await visibleVersions(c, id);
        if (current) allow(c.may.alter, current.type);
        await onlyVisibleLedgers(c, change.input);
        await onlyMoney(c, change.input);
        return alterDocument(c.scope, await cache.get(c.scope), id, change, c.made);
      },
    ),
  );

  app.post(`${at}/documents/:id/cancel`, (request) =>
    inCompany(
      request,
      (m) => m.cancel.length > 0,
      async (c) => {
        const change = parse(s.cancelDocument, request.body);
        const id = idParam(request, "id");
        const [current] = await visibleVersions(c, id);
        if (current) allow(c.may.cancel, current.type);
        return cancelDocument(c.scope, await cache.get(c.scope), id, change, c.made);
      },
    ),
  );

  app.get(`${at}/reports/:name`, (request) => {
    const checked = s.reportName.safeParse(params(request).name);
    if (!checked.success) throw notFound();
    const name = checked.data;
    return inCompany(
      request,
      (m) => m.reports.includes(name),
      async ({ scope, may }) => {
        const masters = await cache.get(scope);
        const result = await runReport(name, scope, masters, parse(s.reportQuery, request.query));
        if (name !== "outstanding" || may.seeCosts) return result;
        // Field staff see what customers owe, not what the company owes suppliers.
        const visible = new Set(visibleMasters(masters, may).map((r) => r.data.id));
        return (result as { ledgerId: string }[]).filter((row) => visible.has(row.ledgerId));
      },
    );
  });

  app.get(`${at}/audit`, (request) =>
    inCompany(
      request,
      (m) => m.seeAudit,
      async ({ scope }) =>
        listAudit(scope.sql, { companyId: scope.companyId, ...parse(s.auditQuery, request.query) }),
    ),
  );

  // Large files are read only from people who are signed in and may import.
  const mayImport = async (request: FastifyRequest) => {
    if (!(await callerOf(request)).may.exchangeWithTally) throw forbidden();
  };
  app.post(`${at}/tally/import`, { bodyLimit: TALLY_BODY, onRequest: mayImport }, (request) =>
    inCompany(
      request,
      (m) => m.exchangeWithTally,
      async ({ scope, made }) => {
        const { files, dryRun } = parse(s.tallyImport, request.body);
        // Two imports at once would each think the other's vouchers are new.
        await lockCompany(scope);
        return importFromTally(scope, await cache.get(scope), files, { ids, made, dryRun });
      },
    ),
  );

  app.get(`${at}/tally/export`, (request) =>
    inCompany(
      request,
      (m) => m.exchangeWithTally,
      async ({ scope }) => ({
        xml: await exportToTally(
          scope,
          await cache.get(scope),
          parse(s.tallyExport, request.query),
        ),
      }),
    ),
  );

  return app;
}
