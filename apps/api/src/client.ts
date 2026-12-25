/** A typed client for the API, used by the apps. */
import type { Company, CompanyMasters, DateOnly, MasterChange, MasterRecord } from "@distro/core";
import type {
  AnyDocument,
  AuditEntry,
  CompanyRecord,
  Device,
  DocumentSummary,
  DocumentType,
  Member,
  OpenInvite,
  OrganisationAccess,
  Person,
  Role,
} from "@distro/db";
import type { ReportName } from "./permissions.ts";
import type { PostingResult } from "./posting.ts";
import type { ReportRequest, ReportResults } from "./reports.ts";
import type { DocumentInput } from "./schemas.ts";
import type { TallyImportResult } from "./tally-service.ts";

export type {
  AnyDocument,
  AuditEntry,
  CompanyMasters,
  CompanyRecord,
  Device,
  DocumentInput,
  DocumentSummary,
  DocumentType,
  Member,
  OrganisationAccess,
  Person,
  PostingResult,
  ReportRequest,
  ReportResults,
  TallyImportResult,
};

/** The API said no. `details` lists the reasons when there are several. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, details?: unknown) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface Session {
  readonly user: Person;
  readonly organisations: readonly OrganisationAccess[];
}

export interface DocumentSearch {
  readonly types?: readonly DocumentType[];
  readonly from?: DateOnly;
  readonly to?: DateOnly;
  readonly partyLedgerId?: string;
  readonly ledgerId?: string;
  readonly itemId?: string;
  readonly search?: string;
  readonly after?: { readonly date: DateOnly; readonly id: string };
  readonly limit?: number;
}

export type Fetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{
  readonly status: number;
  json(): Promise<unknown>;
}>;

const queryOf = (values: object): string => {
  const pairs = Object.entries(values).flatMap(([k, v]) =>
    v === undefined ? [] : [[k, String(v)] as [string, string]],
  );
  return pairs.length === 0 ? "" : `?${new URLSearchParams(pairs)}`;
};

export function createClient(fetch: Fetch, base = "") {
  async function call<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
    let response: Awaited<ReturnType<Fetch>>;
    try {
      response = await fetch(`${base}/api${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(key === undefined ? {} : { "idempotency-key": key }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiFailure(0, "NO_CONNECTION");
    }
    const result = (await response.json().catch(() => undefined)) as
      | { error?: { code: string; details?: unknown } }
      | undefined;
    if (response.status >= 200 && response.status < 300) return result as T;
    throw new ApiFailure(
      response.status,
      result?.error?.code ?? "SERVER_ERROR",
      result?.error?.details,
    );
  }
  const get = <T>(path: string) => call<T>("GET", path);

  return {
    me: () => get<Session>("/me"),
    signUp: (v: { email: string; name: string; password: string; organisation: string }) =>
      call<Session>("POST", "/auth/sign-up", v),
    signIn: (v: { email: string; password: string }) => call<Session>("POST", "/auth/sign-in", v),
    signOut: () => call<unknown>("POST", "/auth/sign-out", {}),
    changePassword: (v: { current: string; next: string }) =>
      call<unknown>("POST", "/auth/password", v),
    findInvite: (token: string) =>
      call<{ email: string; organisation: string; registered: boolean }>("POST", "/auth/invite", {
        token,
      }),
    acceptInvite: (v: { token: string; name?: string; password: string }) =>
      call<Session>("POST", "/auth/accept-invite", v),

    organisation(org: string) {
      const path = `/orgs/${org}`;
      return {
        members: () => get<Member[]>(`${path}/members`),
        updateMember: (id: string, v: { role: Role; active: boolean }) =>
          call<unknown>("PUT", `${path}/members/${id}`, v),
        invites: () => get<OpenInvite[]>(`${path}/invites`),
        withdrawInvite: (id: string) => call<unknown>("DELETE", `${path}/invites/${id}`),
        audit: (v: { before?: number }) => get<AuditEntry[]>(`${path}/audit${queryOf(v)}`),
        invite: (v: { email: string; role: Role }) =>
          call<{ token: string; days: number }>("POST", `${path}/invites`, v),
        devices: () => get<Device[]>(`${path}/devices`),
        revokeDevice: (id: string) => call<unknown>("DELETE", `${path}/devices/${id}`),
        companies: () => get<CompanyRecord[]>(`${path}/companies`),
        createCompany: (v: Omit<Company, "id">) =>
          call<CompanyRecord>("POST", `${path}/companies`, v),
      };
    },

    company(org: string, id: string) {
      const path = `/orgs/${org}/companies/${id}`;
      return {
        update: (company: Omit<Company, "id">, version: number) =>
          call<CompanyRecord>("PUT", path, { company, version }),
        masters: () =>
          get<{ company: Company; revision: number; records: MasterRecord[] }>(`${path}/masters`),
        saveMaster: (change: MasterChange, version: number | undefined, key: string) =>
          call<{ id: string; version: number }>(
            "POST",
            `${path}/masters`,
            { change, ...(version === undefined ? {} : { version }) },
            key,
          ),
        documents: ({ types, after, ...rest }: DocumentSearch) =>
          get<DocumentSummary[]>(
            `${path}/documents${queryOf({ ...rest, types: types?.join(","), afterDate: after?.date, afterId: after?.id })}`,
          ),
        document: (documentId: string) => get<AnyDocument[]>(`${path}/documents/${documentId}`),
        post: (documentId: string, input: DocumentInput, key: string) =>
          call<PostingResult>("POST", `${path}/documents`, { id: documentId, input }, key),
        alter: (
          documentId: string,
          v: { version: number; reason?: string; input: DocumentInput },
          key: string,
        ) => call<PostingResult>("PUT", `${path}/documents/${documentId}`, v, key),
        cancel: (documentId: string, v: { version: number; reason: string }, key: string) =>
          call<PostingResult>("POST", `${path}/documents/${documentId}/cancel`, v, key),
        report: <K extends ReportName>(name: K, request: ReportRequest) =>
          get<ReportResults[K]>(`${path}/reports/${name}${queryOf(request)}`),
        audit: (v: { entityId?: string; before?: number }) =>
          get<AuditEntry[]>(`${path}/audit${queryOf(v)}`),
        importTally: (files: readonly string[], dryRun: boolean, key: string) =>
          call<TallyImportResult>("POST", `${path}/tally/import`, { files, dryRun }, key),
        exportTally: (v: { what: "masters" | "vouchers"; from: DateOnly; to: DateOnly }) =>
          get<{ xml: string }>(`${path}/tally/export${queryOf(v)}`),
      };
    },
  };
}
export type Client = ReturnType<typeof createClient>;
export type CompanyClient = ReturnType<Client["company"]>;
