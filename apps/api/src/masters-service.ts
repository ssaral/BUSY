/** Creating and altering masters, and reading them from a cache that notices every change. */
import {
  checkMasterChange,
  isUnder,
  MASTER_KINDS,
  type MasterChange,
  type MasterRecord,
  mastersOfKind,
  mastersToSave,
  type StockItem,
} from "@distro/core";
import {
  insertMasters,
  loadMasters,
  mastersRevision,
  type Scope,
  type StoredMasters,
  unitUsed,
  updateMaster,
} from "@distro/db";
import { conflict, notFound, refused } from "./errors.ts";
import type { Permissions } from "./permissions.ts";

const MOST_COMPANIES = 50;

/** Keeps recently used companies' masters in memory, checked against the database every time. */
export class MasterCache {
  readonly #companies = new Map<string, StoredMasters>();

  /** Reads through the open transaction, so a company of another organisation is never found. */
  async get(scope: Scope): Promise<StoredMasters> {
    const revision = await mastersRevision(scope);
    if (revision === undefined) throw notFound();
    const key = `${scope.tenantId}|${scope.companyId}`;
    const known = this.#companies.get(key);
    this.#companies.delete(key);
    const masters = known?.revision === revision ? known : await loadMasters(scope);
    if (!masters) throw notFound();
    this.#companies.set(key, masters);
    const oldest = this.#companies.keys().next().value;
    if (this.#companies.size > MOST_COMPANIES && oldest !== undefined)
      this.#companies.delete(oldest);
    return masters;
  }
}

export async function saveMaster(
  scope: Scope,
  masters: StoredMasters,
  change: MasterChange,
  version?: number,
): Promise<{ id: string; version: number }> {
  const errors = checkMasterChange(change, masters);
  if (errors.length > 0) throw refused(errors);
  const current = masters.versions.get(change.data.id);
  if (current !== version) throw current === undefined ? notFound() : conflict();
  const before =
    change.kind === "item" ? masters.items.get(change.data.id)?.alternateUnit : undefined;
  const after = change.kind === "item" ? change.data.alternateUnit : undefined;
  const converts = (["unitId", "alternate", "base"] as const).some(
    (f) => before?.[f] !== after?.[f],
  );
  // Past quantities were converted with this, so changing it would change past stock.
  if (before && converts && (await unitUsed(scope, change.data.id, before.unitId)))
    throw refused([{ code: "FIELD_CANNOT_CHANGE", field: "alternateUnit" }]);
  const [main, ...others] = mastersToSave(change, masters);
  if (!main) throw notFound();
  if (version === undefined) await insertMasters(scope, [main]);
  else if (!(await updateMaster(scope, main, version))) throw conflict();
  for (const other of others) {
    if (!(await updateMaster(scope, other, masters.versions.get(other.data.id) ?? 0)))
      throw conflict();
  }
  return { id: change.data.id, version: (version ?? 0) + 1 };
}

/** The masters a role may see. Without the right to see costs, cost figures are removed. */
export function visibleMasters(masters: StoredMasters, may: Permissions): MasterRecord[] {
  const records = MASTER_KINDS.flatMap((kind) =>
    [...mastersOfKind(masters, kind).values()].map(
      (data) => ({ kind, version: masters.versions.get(data.id) ?? 1, data }) as MasterRecord,
    ),
  );
  if (may.seeCosts) return records;
  return records.flatMap((record): MasterRecord[] => {
    if (record.kind === "item") {
      const { standardCost: _cost, opening: _opening, ...data }: StockItem = record.data;
      return [{ ...record, data }];
    }
    if (record.kind === "ledger") {
      // Field staff need customers and where money goes, not every account and its balance.
      const { opening: _balance, openingBills: _bills, ...data } = record.data;
      const useful = isUnder(
        masters.tree,
        data.groupId,
        "sundryDebtors",
        "cashInHand",
        "bankAccounts",
      );
      return useful ? [{ ...record, data }] : [];
    }
    return [record];
  });
}
