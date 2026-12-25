/** Bringing Tally files in, and sending our data out as Tally files. */
import {
  checkMasterChange,
  type DateOnly,
  type IdGenerator,
  type MadeBy,
  type MasterChange,
  mastersOfKind,
  nameKey,
  type Order,
  type StockVoucher,
  type Voucher,
} from "@distro/core";
import {
  type AnyDocument,
  existingDocuments,
  insertMasters,
  loadExternalIds,
  loadMasters,
  postedDocuments,
  type Scope,
  type StoredMasters,
  saveExternalIds,
  saveVersions,
  updateMaster,
} from "@distro/db";
import {
  type ExternalId,
  exportMasters,
  exportVouchers,
  type ImportIssue,
  importTally,
  nameLink,
} from "@distro/integrations";
import { conflict, notFound, refused } from "./errors.ts";
import { DOCUMENT_TYPES } from "./permissions.ts";
import { isTooLarge } from "./posting.ts";

/** What we already have, by name, so Tally's "Cash" becomes our "Cash". */
function linksByName(masters: StoredMasters): ExternalId[] {
  const kinds = [
    "group",
    "ledger",
    "unit",
    "stockGroup",
    "stockCategory",
    "godown",
    "item",
  ] as const;
  return [
    ...kinds.flatMap((kind) =>
      [...mastersOfKind(masters, kind).values()].map(({ id, name }) => ({
        kind,
        externalId: nameLink(name),
        id,
      })),
    ),
    ...[...masters.batches.values()].map((b) => ({
      kind: "batch" as const,
      externalId: `${b.itemId}|${nameKey(b.number)}`,
      id: b.id,
    })),
  ];
}

/** A company always has a default godown already. */
const notDefault = (change: MasterChange): MasterChange =>
  change.kind === "godown" ? { ...change, data: { ...change.data, isDefault: false } } : change;

/** Adds Tally's details, such as opening balances, to a ledger or item we had under the same name. */
function mergeWithOurs(change: MasterChange, masters: StoredMasters): MasterChange[] {
  if (change.kind === "ledger") {
    return [{ kind: "ledger", data: { ...masters.ledgers.get(change.data.id), ...change.data } }];
  }
  if (change.kind === "item") {
    return [{ kind: "item", data: { ...masters.items.get(change.data.id), ...change.data } }];
  }
  return [];
}

export interface TallyImportResult {
  readonly masters: number;
  readonly documents: number;
  /** Already here from an earlier import, and left as they are. */
  readonly skipped: number;
  readonly issues: readonly ImportIssue[];
}

const CHUNK = 500;
/** Enough to act on without sending a huge answer. */
const MOST_ISSUES = 1000;

/**
 * Imports Tally files. Things imported earlier are recognised by Tally's own ids and skipped, so
 * the same file can be sent twice, and a later file only adds what is new.
 */
export async function importFromTally(
  scope: Scope,
  masters: StoredMasters,
  files: readonly string[],
  options: { readonly ids: IdGenerator; readonly made: MadeBy; readonly dryRun: boolean },
): Promise<TallyImportResult> {
  const saved = (await loadExternalIds(scope)) as ExternalId[];
  const byName = linksByName(masters);
  const known = [...byName, ...saved];
  const result = importTally(files, {
    company: masters.company,
    ids: options.ids,
    made: options.made,
    known,
  });
  if (!result.ok) throw refused([result.error]);
  const { imported, vouchers, issues, externalIds } = result.value;
  const all: readonly MasterChange[] = [
    ...imported.groups.map((data) => ({ kind: "group" as const, data })),
    ...[...imported.ledgers.values()].map((data) => ({ kind: "ledger" as const, data })),
    ...[...imported.units.values()].map((data) => ({ kind: "unit" as const, data })),
    ...[...imported.stockGroups.values()].map((data) => ({ kind: "stockGroup" as const, data })),
    ...[...imported.stockCategories.values()].map((data) => ({
      kind: "stockCategory" as const,
      data,
    })),
    ...[...imported.godowns.values()].map((data) => ({ kind: "godown" as const, data })),
    ...[...imported.items.values()].map((data) => ({ kind: "item" as const, data })),
    ...[...imported.batches.values()].map((data) => ({ kind: "batch" as const, data })),
  ];
  const fresh = all.filter((c) => !masters.versions.has(c.data.id)).map(notDefault);
  const seen = new Set(saved.map((link) => link.id));
  const matched = all.filter((c) => masters.versions.has(c.data.id) && !seen.has(c.data.id));
  const merged = matched.flatMap((change) => mergeWithOurs(change, masters));
  const documents: AnyDocument[] = [
    ...vouchers.vouchers,
    ...vouchers.stockVouchers,
    ...vouchers.orders,
  ];
  const clashes = merged.flatMap((c) =>
    checkMasterChange(c, masters)
      .filter((e) => e.code === "FIELD_CANNOT_CHANGE")
      .map((e) => ({ ...e, name: "name" in c.data ? c.data.name : c.data.id })),
  );
  if (clashes.length > 0) throw refused(clashes);
  const everything = { ...masters, ...imported };
  const absurd = documents.filter((d) => isTooLarge(d, everything));
  if (absurd.length > 0)
    throw refused(absurd.map((d) => ({ code: "NUMBER_TOO_LARGE", name: d.number ?? d.date })));
  const there = await existingDocuments(
    scope,
    documents.map((d) => d.id),
  );
  const added = documents.filter((d) => !there.has(d.id));
  if (!options.dryRun) {
    await insertMasters(scope, fresh);
    for (const change of merged) {
      const version = masters.versions.get(change.data.id) ?? 0;
      if (!(await updateMaster(scope, change, version))) throw conflict();
    }
    // Links made only from names are not kept: names can change.
    const temporary = new Set(byName);
    await saveExternalIds(
      scope,
      externalIds.filter((link) => !temporary.has(link)),
    );
    const complete = await loadMasters(scope);
    if (!complete) throw notFound();
    for (let i = 0; i < added.length; i += CHUNK) {
      await saveVersions(scope, added.slice(i, i + CHUNK), complete, { ownNumbers: false });
    }
  }
  return {
    masters: fresh.length + merged.length,
    documents: added.length,
    skipped: all.length - fresh.length - merged.length + documents.length - added.length,
    issues: issues.slice(0, MOST_ISSUES),
  };
}

export async function exportToTally(
  scope: Scope,
  masters: StoredMasters,
  request: {
    readonly what: "masters" | "vouchers";
    readonly from: DateOnly;
    readonly to: DateOnly;
  },
): Promise<string> {
  if (request.what === "masters") return exportMasters(masters);
  const documents = await postedDocuments(scope, DOCUMENT_TYPES, request);
  return exportVouchers(documents as (Voucher | StockVoucher | Order)[], masters);
}
