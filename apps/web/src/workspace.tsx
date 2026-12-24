/** Everything the screens of one open company share. */
import type { Client, CompanyClient, OrganisationAccess, Permissions, Person } from "@distro/api";
import {
  type CompanyMasters,
  createUuidV7Generator,
  type DateOnly,
  dateInIndia,
  groupPath,
  gstState,
  type IdGenerator,
  isUnder,
  type Ledger,
  type Period,
  type PredefinedGroupKey,
} from "@distro/core";
import type { LookupOption } from "@distro/ui";
import { createContext, useContext } from "react";

export const systemClock = { now: () => Date.now() };
export const ids: IdGenerator = createUuidV7Generator(systemClock, (length) =>
  crypto.getRandomValues(new Uint8Array(length)),
);
export const todayInIndia = (): DateOnly => dateInIndia(systemClock.now());

export const ClientContext = createContext<Client | null>(null);
export function useClient(): Client {
  const client = useContext(ClientContext);
  if (!client) throw new Error("No client");
  return client;
}

export interface Choices {
  readonly ledgers: readonly LookupOption[];
  readonly items: readonly LookupOption[];
  readonly godowns: readonly LookupOption[];
  readonly groups: readonly LookupOption[];
}

export interface Workspace {
  readonly user: Person;
  readonly organisation: OrganisationAccess;
  readonly companyId: string;
  readonly companyVersion: number;
  readonly api: CompanyClient;
  /** People, devices and companies of the organisation. */
  readonly people: ReturnType<Client["organisation"]>;
  readonly may: Permissions;
  readonly masters: CompanyMasters;
  readonly choices: Choices;
  readonly period: Period;
  readonly setPeriod: (period: Period) => void;
  readonly today: DateOnly;
  /** Fetches masters again after one changed. */
  readonly reload: () => Promise<void>;
}

export const WorkspaceContext = createContext<Workspace | null>(null);
export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("No company is open");
  return workspace;
}

const byLabel = (a: LookupOption, b: LookupOption) => a.label.localeCompare(b.label, "en-IN");

/** The lists that lookups search. Built once each time masters change, not while typing. */
export function choicesFrom(masters: CompanyMasters): Choices {
  const named = (
    values: Iterable<{ id: string; name: string; alias?: string }>,
    hint?: (id: string) => string | undefined,
  ) =>
    [...values]
      .map((v): LookupOption => ({ id: v.id, label: v.name, alias: v.alias, hint: hint?.(v.id) }))
      .sort(byLabel);
  return {
    ledgers: named(masters.ledgers.values(), (id) => {
      const ledger = masters.ledgers.get(id);
      const place = ledger?.party && gstState(ledger.party.stateCode)?.name;
      return [ledger && masters.tree.byId.get(ledger.groupId)?.name, place]
        .filter(Boolean)
        .join(", ");
    }),
    items: named(masters.items.values(), (id) => masters.items.get(id)?.partNumber),
    godowns: named(masters.godowns.values()),
    groups: named(masters.tree.byId.values(), (id) => groupPath(masters.tree, id).at(-1)?.name),
  };
}

/** Ledger choices under any of the given built-in groups. */
export function ledgersUnder(
  w: Pick<Workspace, "masters" | "choices">,
  ...groups: PredefinedGroupKey[]
): LookupOption[] {
  return w.choices.ledgers.filter((o) => {
    const ledger = w.masters.ledgers.get(o.id);
    return ledger !== undefined && isUnder(w.masters.tree, ledger.groupId, ...groups);
  });
}

/** The date a new document starts with: today, kept inside the open period and the books. */
export function entryDate({ today, period, masters }: Workspace): DateOnly {
  if (today > period.to) return period.to;
  return today < masters.company.booksBeginOn ? masters.company.booksBeginOn : today;
}

export const nameOf = (
  records: ReadonlyMap<string, { name: string }>,
  id: string | null | undefined,
): string => (id && records.get(id)?.name) || "";

export const firstLedgerUnder = (
  w: Workspace,
  ...groups: PredefinedGroupKey[]
): Ledger | undefined => w.masters.ledgers.get(ledgersUnder(w, ...groups)[0]?.id ?? "");
