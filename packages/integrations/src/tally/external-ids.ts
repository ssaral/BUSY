/** Links between Tally's identifiers and ours, so importing the same data again updates it. */
import { type IdGenerator, nameKey } from "@distro/core";

export const EXTERNAL_KINDS = [
  "group",
  "ledger",
  "unit",
  "stockGroup",
  "stockCategory",
  "item",
  "godown",
  "batch",
  "voucher",
] as const;
export type ExternalKind = (typeof EXTERNAL_KINDS)[number];

export interface ExternalId {
  readonly kind: ExternalKind;
  /** Tally's GUID, or a name-based key for things that have none. */
  readonly externalId: string;
  readonly id: string;
}

/** Finds our id for a Tally object, creating one the first time it is seen. */
export interface IdLinker {
  /** `name` finds a record we already have under the same name the first time an object is seen. */
  idFor(kind: ExternalKind, externalId: string, name?: string): string;
  /** Links a Tally object to a record we already have. */
  link(kind: ExternalKind, externalId: string, id: string): void;
  /** Every link, old and new, to be saved for the next import. */
  all(): ExternalId[];
}

/** The key for something known only by its name. */
export const nameLink = (name: string): string => `name:${nameKey(name)}`;

export function createIdLinker(known: Iterable<ExternalId>, ids: IdGenerator): IdLinker {
  const links = new Map<string, ExternalId>();
  const key = (kind: ExternalKind, externalId: string) => `${kind}|${externalId}`;
  for (const link of known) links.set(key(link.kind, link.externalId), link);
  return {
    idFor(kind, externalId, name) {
      const found = links.get(key(kind, externalId));
      if (found) return found.id;
      const same = name === undefined ? undefined : links.get(key(kind, nameLink(name)));
      const id = same?.id ?? ids.next();
      links.set(key(kind, externalId), { kind, externalId, id });
      return id;
    },
    link(kind, externalId, id) {
      links.set(key(kind, externalId), { kind, externalId, id });
    },
    all: () => [...links.values()],
  };
}
