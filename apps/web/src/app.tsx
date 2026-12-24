/** The app: who is signed in, which company is open, and which screen shows. */
import {
  ApiFailure,
  type Client,
  DOCUMENT_TYPES,
  type DocumentType,
  PERMISSIONS,
  type Session,
} from "@distro/api";
import {
  assembleMasters,
  dateParts,
  financialYearLabel,
  financialYearPeriod,
  financialYearStart,
  financialYearsOf,
  formatDate,
  MASTER_KINDS,
  type MasterKind,
  type Period,
} from "@distro/core";
import {
  ActionButton,
  DateField,
  Dialog,
  EntryForm,
  Lookup,
  Menu,
  Notice,
  ShortcutProvider,
  useShortcuts,
} from "@distro/ui";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  type RouterHistory,
  RouterProvider,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { DOCUMENT_NAMES, DOCUMENTS } from "./documents.ts";
import { menuFor } from "./menu.ts";
import { explain } from "./messages.ts";
import { Loaded, Problems, Screen, useGo } from "./parts.tsx";
import { REPORTS, type ReportKey } from "./report-tables.ts";
import { People, Tally } from "./screens/administration.tsx";
import { CompanyForm, CompanySettings } from "./screens/company.tsx";
import { DocumentScreen } from "./screens/document.tsx";
import { AlterDocument, NewDocument } from "./screens/entry-screen.tsx";
import { AuditTrail, DayBook, MasterList, ReportScreen } from "./screens/lists.tsx";
import { AcceptInvite, ChangePassword, SignIn } from "./screens/sign-in.tsx";
import {
  ClientContext,
  choicesFrom,
  todayInIndia,
  useClient,
  useWorkspace,
  type Workspace,
  WorkspaceContext,
} from "./workspace.tsx";

const SESSION = ["session"];
const isSignedOut = (error: unknown) =>
  error instanceof ApiFailure && error.status === 401 && error.code === "NOT_SIGNED_IN";

/** Who is signed in; null when nobody is. */
function useSessionQuery() {
  const client = useClient();
  return useQuery({
    queryKey: SESSION,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: () =>
      client.me().catch((error) => {
        if (isSignedOut(error)) return null;
        throw error;
      }),
  });
}

function Root() {
  const queries = useQueryClient();
  const navigate = useNavigate();
  const inviting = useLocation({ select: (l) => l.pathname === "/invite" });
  const before = useRef<Session>(undefined);
  const session = useSessionQuery();
  const enter = (next: Session) => {
    if (before.current && before.current.user.id !== next.user.id) queries.clear();
    before.current = next;
    queries.setQueryData(SESSION, next);
    if (inviting) navigate({ to: "/" });
    else queries.invalidateQueries({ predicate: (q) => q.queryKey[0] !== SESSION[0] });
  };
  if (inviting) return <AcceptInvite onDone={enter} />;
  if (session.data === undefined)
    return session.error ? (
      <Problems list={explain(session.error)} />
    ) : (
      <p className="empty">Loading…</p>
    );
  if (session.data) before.current = session.data;
  else if (!before.current) return <SignIn onDone={enter} />;
  // When a session runs out, the screen stays behind the sign-in, so nothing typed is lost.
  return (
    <>
      {session.data ? null : (
        <Dialog title="Sign in again" onClose={() => {}}>
          <SignIn onDone={enter} email={before.current?.user.email ?? ""} />
        </Dialog>
      )}
      <Outlet />
    </>
  );
}

const useSession = (): Session | undefined => {
  const latest = useRef<Session>(undefined);
  const { data } = useSessionQuery();
  if (data) latest.current = data;
  return latest.current;
};

function useSignOut() {
  const client = useClient();
  // Loading the page again is the surest way to forget everything about the last user.
  return () => client.signOut().finally(() => window.location.assign("/"));
}

function Companies() {
  const client = useClient();
  const session = useSession();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const [creatingIn, setCreatingIn] = useState<string>();
  const organisations = session?.organisations ?? [];
  const companies = useQuery({
    queryKey: ["companies", organisations.map((o) => o.id)],
    enabled: organisations.length > 0,
    queryFn: async () =>
      (
        await Promise.all(
          organisations.map(async (o) =>
            (await client.organisation(o.id).companies()).map((c) => ({ ...c, organisation: o })),
          ),
        )
      ).flat(),
  });
  const open = (org: string, company: string) =>
    navigate({ to: "/$org/$company", params: { org, company } });
  const mayCreate = organisations.filter((o) => PERMISSIONS[o.role].manageCompany);
  if (creatingIn !== undefined) {
    return (
      <Screen
        title="New company"
        actions={<ActionButton onClick={() => setCreatingIn(undefined)}>Back</ActionButton>}
      >
        <CompanyForm
          save={async (settings) =>
            open(
              creatingIn,
              (await client.organisation(creatingIn).createCompany(settings)).company.id,
            )
          }
        />
      </Screen>
    );
  }
  return (
    <Screen
      title="Choose a company"
      actions={<ActionButton onClick={signOut}>Sign out</ActionButton>}
    >
      {organisations.length === 0 ? (
        <Notice kind="warning">
          You are not in any organisation. Ask its owner for an invitation.
        </Notice>
      ) : null}
      {organisations.length === 0 ? null : (
        <Loaded query={companies}>
          {(list) => (
            <Menu
              label="Companies"
              items={[
                ...list.map((c) => ({
                  id: `${c.organisation.id}/${c.company.id}`,
                  label: c.company.tradeName ?? c.company.legalName,
                  section: c.organisation.name,
                })),
                ...mayCreate.map((o) => ({
                  id: `new/${o.id}`,
                  label:
                    mayCreate.length > 1 ? `Create a company in ${o.name}` : "Create a company",
                  section: "New",
                })),
              ]}
              onChoose={(id) => {
                const [first = "", second = ""] = id.split("/");
                if (first === "new") setCreatingIn(second);
                else open(first, second);
              }}
            />
          )}
        </Loaded>
      )}
    </Screen>
  );
}

function PeriodDialog({ onClose }: { readonly onClose: () => void }) {
  const w = useWorkspace();
  const { company } = w.masters;
  const [from, setFrom] = useState<Period["from"] | undefined>(w.period.from);
  const [to, setTo] = useState<Period["to"] | undefined>(w.period.to);
  const [problem, setProblem] = useState<string>();
  const accept = (period: Partial<Period>) => {
    if (!period.from || !period.to) return setProblem("Enter both dates.");
    if (period.from > period.to) return setProblem("The period ends before it starts.");
    if (period.from < company.booksBeginOn)
      return setProblem(`Books begin on ${formatDate(company.booksBeginOn)}.`);
    w.setPeriod({ from: period.from, to: period.to });
    onClose();
  };
  return (
    <Dialog title="Period" onClose={onClose}>
      <EntryForm
        label="Period"
        onAccept={() => accept({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}
      >
        <DateField label="From" value={from} onChange={setFrom} today={w.today} />
        <DateField label="To" value={to} onChange={setTo} today={w.today} />
        <Problems list={problem ? [problem] : []} />
      </EntryForm>
      <div className="actions">
        {financialYearsOf(company, w.today)
          .slice(-6)
          .map((year) => (
            <ActionButton key={year} onClick={() => accept(yearPeriod(year, company.booksBeginOn))}>
              {financialYearLabel(year)}
            </ActionButton>
          ))}
      </div>
    </Dialog>
  );
}

const later = <T extends string>(a: T, b: T): T => (a > b ? a : b);
const yearPeriod = (year: number, booksBeginOn: Period["from"]): Period => {
  const whole = financialYearPeriod(year);
  return { from: later(whole.from, booksBeginOn), to: whole.to };
};

function GoTo({ onClose }: { readonly onClose: () => void }) {
  const w = useWorkspace();
  const go = useGo();
  const options = useMemo(
    () => menuFor(w).map((m) => ({ id: m.id, label: m.label, hint: m.section })),
    [w],
  );
  return (
    <Dialog title="Go to" onClose={onClose}>
      <EntryForm label="Go to" onAccept={() => {}}>
        <Lookup
          label="Screen"
          options={options}
          value={undefined}
          onChange={(path) => {
            if (!path) return;
            onClose();
            go.to(path);
          }}
        />
      </EntryForm>
    </Dialog>
  );
}

function TopBar() {
  const w = useWorkspace();
  const go = useGo();
  const router = useRouter();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const [dialog, setDialog] = useState<"period" | "go" | "password">();
  const close = () => setDialog(undefined);
  const { company } = w.masters;
  const entries = Object.fromEntries(
    DOCUMENT_NAMES.filter((t) => w.may.create.includes(t)).map((t) => [
      DOCUMENTS[t].keys,
      () => go.to(`/new/${t}`),
    ]),
  );
  useShortcuts({
    ...entries,
    "Alt+B": w.may.view.length > 0 ? () => go.to("/day-book") : undefined,
    Escape: () => {
      const { pathname } = router.state.location;
      if (pathname.split("/").filter(Boolean).length > 2) router.history.back();
    },
  });
  const { from, to } = w.period;
  const label =
    dateParts(from).month === 4 &&
    dateParts(to).month === 3 &&
    financialYearStart(from) === financialYearStart(to)
      ? financialYearLabel(financialYearStart(from))
      : `${formatDate(from)} to ${formatDate(to)}`;
  return (
    <header className="top">
      <strong>{company.tradeName ?? company.legalName}</strong>
      <ActionButton keys="F2" onClick={() => setDialog("period")}>
        {label}
      </ActionButton>
      <ActionButton keys="Alt+G" onClick={() => setDialog("go")}>
        Go to
      </ActionButton>
      <ActionButton onClick={() => go.to("")}>Gateway</ActionButton>
      <span className="spacer" />
      <span>{w.user.name}</span>
      <ActionButton onClick={() => setDialog("password")}>Password</ActionButton>
      <ActionButton onClick={() => navigate({ to: "/" })}>Companies</ActionButton>
      <ActionButton onClick={signOut}>Sign out</ActionButton>
      {dialog === "period" ? <PeriodDialog onClose={close} /> : null}
      {dialog === "go" ? <GoTo onClose={close} /> : null}
      {dialog === "password" ? <ChangePassword onClose={close} /> : null}
    </header>
  );
}

function CompanyLayout() {
  const { org, company: companyId } = companyRoute.useParams();
  const client = useClient();
  const queries = useQueryClient();
  const session = useSession();
  const organisation = session?.organisations.find((o) => o.id === org);
  const api = useMemo(() => client.company(org, companyId), [client, org, companyId]);
  const people = useMemo(() => client.organisation(org), [client, org]);
  const [chosen, setPeriod] = useState<Period>();
  const key = useMemo(() => ["masters", org, companyId], [org, companyId]);
  const query = useQuery({
    queryKey: key,
    enabled: organisation !== undefined,
    queryFn: async () => {
      const [{ company, records }, companies] = await Promise.all([
        api.masters(),
        people.companies(),
      ]);
      const masters = assembleMasters(company, records);
      return {
        masters,
        choices: choicesFrom(masters),
        companyVersion: companies.find((c) => c.company.id === companyId)?.version ?? 0,
      };
    },
  });
  const reload = useCallback(() => queries.refetchQueries({ queryKey: key }), [queries, key]);
  const today = todayInIndia();
  const { data } = query;
  const workspace = useMemo((): Workspace | undefined => {
    if (!data || !session || !organisation) return undefined;
    const { booksBeginOn } = data.masters.company;
    const current = yearPeriod(financialYearStart(later(today, booksBeginOn)), booksBeginOn);
    return {
      ...data,
      user: session.user,
      organisation,
      companyId,
      api,
      people,
      may: PERMISSIONS[organisation.role],
      period: chosen ?? current,
      setPeriod,
      today,
      reload,
    };
  }, [data, session, organisation, companyId, api, people, chosen, today, reload]);
  if (!organisation)
    return (
      <Screen title="Not found">
        <Notice kind="problem">You do not have access to this company.</Notice>
      </Screen>
    );
  if (!workspace) return <Loaded query={query}>{() => null}</Loaded>;
  return (
    <WorkspaceContext value={workspace}>
      <TopBar />
      <Outlet />
    </WorkspaceContext>
  );
}

function Gateway() {
  const w = useWorkspace();
  const go = useGo();
  return (
    <main className="screen gateway">
      <Menu label="Gateway" items={menuFor(w)} onChoose={(path) => go.to(path)} />
    </main>
  );
}

const Missing = () => (
  <Screen title="Not found">
    <Notice kind="problem">There is no such screen.</Notice>
  </Screen>
);
const Failed = () => (
  <Screen title="Something went wrong">
    <Notice kind="problem">
      This screen stopped working. Reload the page; saved work is safe.
    </Notice>
  </Screen>
);

const rootRoute = createRootRoute({
  component: Root,
  notFoundComponent: Missing,
  errorComponent: Failed,
});
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Companies });
const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite",
  component: () => null,
});
const companyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$org/$company",
  component: CompanyLayout,
  errorComponent: Failed,
});
const text = (value: unknown) => (typeof value === "string" ? value : undefined);
interface Subject {
  readonly ledger?: string | undefined;
  readonly item?: string | undefined;
}
const subject = (search: Record<string, unknown>): Subject => ({
  ledger: text(search.ledger),
  item: text(search.item),
});

const gatewayRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/",
  component: Gateway,
});
const newRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/new/$type",
  component: function New() {
    const { type } = newRoute.useParams();
    return (DOCUMENT_TYPES as readonly string[]).includes(type) ? (
      <NewDocument key={type} type={type as DocumentType} />
    ) : (
      <Missing />
    );
  },
});
const documentRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/document/$id",
  component: function Show() {
    const { id } = documentRoute.useParams();
    return <DocumentScreen key={id} id={id} />;
  },
});
const alterRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/document/$id/alter",
  component: function Alter() {
    const { id } = alterRoute.useParams();
    return <AlterDocument key={id} id={id} />;
  },
});
const dayBookRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/day-book",
  validateSearch: subject,
  component: function Days() {
    const search = dayBookRoute.useSearch();
    return <DayBook key={`${search.item}|${search.ledger}`} {...search} />;
  },
});
const reportRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/report/$name",
  validateSearch: subject,
  component: function Report() {
    const { name } = reportRoute.useParams();
    const search = reportRoute.useSearch();
    return Object.hasOwn(REPORTS, name) ? (
      <ReportScreen key={name} name={name as ReportKey} {...search} />
    ) : (
      <Missing />
    );
  },
});
const mastersRoute = createRoute({
  getParentRoute: () => companyRoute,
  path: "/masters/$kind",
  validateSearch: (search: Record<string, unknown>): { readonly open?: string | undefined } => ({
    open: text(search.open),
  }),
  component: function Masters() {
    const { kind } = mastersRoute.useParams();
    const { open } = mastersRoute.useSearch();
    return (MASTER_KINDS as readonly string[]).includes(kind) ? (
      <MasterList key={kind} kind={kind as MasterKind} open={open} />
    ) : (
      <Missing />
    );
  },
});

/** Hides a screen from roles that may not use it. The API refuses them anyway. */
const only = (allowed: (w: Workspace) => boolean, Shown: () => React.ReactNode) =>
  function Guarded() {
    const w = useWorkspace();
    return allowed(w) ? (
      <Shown />
    ) : (
      <Screen title="Not allowed">
        <Notice kind="problem">Your role does not allow this.</Notice>
      </Screen>
    );
  };
const page = (path: string, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => companyRoute, path, component });

const routeTree = rootRoute.addChildren([
  homeRoute,
  inviteRoute,
  companyRoute.addChildren([
    gatewayRoute,
    newRoute,
    documentRoute,
    alterRoute,
    dayBookRoute,
    reportRoute,
    mastersRoute,
    page(
      "/company",
      only((w) => w.may.manageCompany, CompanySettings),
    ),
    page(
      "/people",
      only((w) => w.may.managePeople, People),
    ),
    page(
      "/tally",
      only((w) => w.may.exchangeWithTally, Tally),
    ),
    page(
      "/audit",
      only((w) => w.may.seeAudit, AuditTrail),
    ),
  ]),
]);

export function App({
  client,
  history,
}: {
  readonly client: Client;
  readonly history?: RouterHistory;
}) {
  const [queries] = useState(() => {
    // Any request can find that the session has ended; the sign-in then appears over the screen.
    const onError = (error: unknown) => {
      if (isSignedOut(error)) made.setQueryData(SESSION, null);
    };
    const made: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        queries: {
          staleTime: 30_000,
          retry: (count, error) =>
            count < 2 && error instanceof ApiFailure && (error.status === 0 || error.status >= 500),
        },
      },
    });
    return made;
  });
  const [router] = useState(() => createRouter({ routeTree, ...(history ? { history } : {}) }));
  return (
    <ClientContext value={client}>
      <QueryClientProvider client={queries}>
        <ShortcutProvider>
          <RouterProvider router={router} />
        </ShortcutProvider>
      </QueryClientProvider>
    </ClientContext>
  );
}
