/**
 * Account groups: a tree that mirrors TallyPrime's 28 predefined groups one to one.
 * Names and parents checked 2026-12-24 against the "Ledgers and Groups in TallyPrime" help page.
 */
import type { IdGenerator } from "./ids.ts";
import { checkName, type NameError } from "./names.ts";
import { err, ok, type Result } from "./result.ts";

export type Nature = "Assets" | "Liabilities" | "Income" | "Expenses";

interface PredefinedGroup {
  readonly name: string;
  readonly parent: string | null;
  readonly nature: Nature;
  readonly affectsGrossProfit: boolean;
}

const primary = (name: string, nature: Nature, affectsGrossProfit = false): PredefinedGroup => ({
  name,
  parent: null,
  nature,
  affectsGrossProfit,
});
const under = (parent: string, name: string, nature: Nature): PredefinedGroup => ({
  name,
  parent,
  nature,
  affectsGrossProfit: false,
});

/** Parents come before their children. Keys are ours; names are Tally's exact names. */
export const PREDEFINED_GROUPS = {
  capitalAccount: primary("Capital Account", "Liabilities"),
  loansLiability: primary("Loans (Liability)", "Liabilities"),
  currentLiabilities: primary("Current Liabilities", "Liabilities"),
  fixedAssets: primary("Fixed Assets", "Assets"),
  investments: primary("Investments", "Assets"),
  currentAssets: primary("Current Assets", "Assets"),
  branchDivisions: primary("Branch/Divisions", "Liabilities"),
  miscExpenses: primary("Misc. Expenses (ASSET)", "Assets"),
  suspense: primary("Suspense A/c", "Liabilities"),
  salesAccounts: primary("Sales Accounts", "Income", true),
  purchaseAccounts: primary("Purchase Accounts", "Expenses", true),
  directIncomes: primary("Direct Incomes", "Income", true),
  directExpenses: primary("Direct Expenses", "Expenses", true),
  indirectIncomes: primary("Indirect Incomes", "Income"),
  indirectExpenses: primary("Indirect Expenses", "Expenses"),
  reservesSurplus: under("capitalAccount", "Reserves & Surplus", "Liabilities"),
  bankOd: under("loansLiability", "Bank OD A/c", "Liabilities"),
  securedLoans: under("loansLiability", "Secured Loans", "Liabilities"),
  unsecuredLoans: under("loansLiability", "Unsecured Loans", "Liabilities"),
  dutiesTaxes: under("currentLiabilities", "Duties & Taxes", "Liabilities"),
  provisions: under("currentLiabilities", "Provisions", "Liabilities"),
  sundryCreditors: under("currentLiabilities", "Sundry Creditors", "Liabilities"),
  stockInHand: under("currentAssets", "Stock-in-hand", "Assets"),
  depositsAsset: under("currentAssets", "Deposits (Asset)", "Assets"),
  loansAdvancesAsset: under("currentAssets", "Loans & Advances (Asset)", "Assets"),
  sundryDebtors: under("currentAssets", "Sundry Debtors", "Assets"),
  cashInHand: under("currentAssets", "Cash-in-hand", "Assets"),
  bankAccounts: under("currentAssets", "Bank Accounts", "Assets"),
} as const satisfies Record<string, PredefinedGroup>;

export type PredefinedGroupKey = keyof typeof PREDEFINED_GROUPS;

export const PREDEFINED_GROUP_KEYS = Object.keys(PREDEFINED_GROUPS) as PredefinedGroupKey[];

export interface Group {
  readonly id: string;
  readonly name: string;
  readonly alias?: string;
  /** null for a primary group. */
  readonly parentId: string | null;
  readonly nature: Nature;
  /** True for trading-account groups, which appear above the gross profit line. */
  readonly affectsGrossProfit: boolean;
  /** Set on Tally's 28 groups, which cannot be deleted or moved. */
  readonly predefined?: PredefinedGroupKey;
}

export type GroupError =
  | NameError
  | { readonly code: "PARENT_NOT_FOUND"; readonly parentId: string }
  | { readonly code: "GROUP_CYCLE" }
  | { readonly code: "NATURE_DIFFERS_FROM_PARENT"; readonly parentNature: Nature }
  | { readonly code: "PREDEFINED_GROUP_CHANGED"; readonly key: PredefinedGroupKey };

/** Creates the 28 predefined groups for a new company. */
export function createDefaultGroups(ids: IdGenerator): Group[] {
  const idByKey = new Map<string, string>();
  return PREDEFINED_GROUP_KEYS.map((key) => {
    const { name, parent, nature, affectsGrossProfit }: PredefinedGroup = PREDEFINED_GROUPS[key];
    const id = ids.next();
    idByKey.set(key, id);
    const parentId = parent === null ? null : (idByKey.get(parent) ?? null);
    return { id, name, parentId, nature, affectsGrossProfit, predefined: key };
  });
}

/** Fast lookups over a set of groups. Build once per report or validation run. */
export interface GroupTree {
  readonly byId: ReadonlyMap<string, Group>;
  readonly childrenOf: ReadonlyMap<string | null, readonly Group[]>;
}

export function buildGroupTree(groups: Iterable<Group>): GroupTree {
  const byId = new Map<string, Group>();
  const childrenOf = new Map<string | null, Group[]>();
  for (const group of groups) {
    byId.set(group.id, group);
    const siblings = childrenOf.get(group.parentId);
    if (siblings) siblings.push(group);
    else childrenOf.set(group.parentId, [group]);
  }
  return { byId, childrenOf };
}

/** The group and its ancestors, nearest first. Stops safely if the data contains a cycle. */
export function groupPath(tree: GroupTree, groupId: string): Group[] {
  const path: Group[] = [];
  const seen = new Set<string>();
  let current = tree.byId.get(groupId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current);
    current = current.parentId === null ? undefined : tree.byId.get(current.parentId);
  }
  return path;
}

/** True when the group is, or sits anywhere below, one of the given predefined groups. */
export function isUnder(
  tree: GroupTree,
  groupId: string,
  ...keys: readonly PredefinedGroupKey[]
): boolean {
  return groupPath(tree, groupId).some(
    (g) => g.predefined !== undefined && keys.includes(g.predefined),
  );
}

/** Validates a new or altered group against the company's existing groups. */
export function validateGroup(
  group: Group,
  existing: Iterable<Group>,
): Result<Group, readonly GroupError[]> {
  const others = [...existing].filter((g) => g.id !== group.id);
  const errors: GroupError[] = checkName(group, others);
  const tree = buildGroupTree([...others, group]);
  if (group.parentId !== null) {
    const parent = tree.byId.get(group.parentId);
    if (!parent) {
      errors.push({ code: "PARENT_NOT_FOUND", parentId: group.parentId });
    } else {
      const ancestors = groupPath(tree, group.parentId);
      if (ancestors.some((g) => g.id === group.id)) errors.push({ code: "GROUP_CYCLE" });
      else if (parent.nature !== group.nature) {
        errors.push({ code: "NATURE_DIFFERS_FROM_PARENT", parentNature: parent.nature });
      }
    }
  }
  if (group.predefined !== undefined) {
    const standard: PredefinedGroup = PREDEFINED_GROUPS[group.predefined];
    const parentKey =
      group.parentId === null ? null : (tree.byId.get(group.parentId)?.predefined ?? "");
    if (
      group.name !== standard.name ||
      group.nature !== standard.nature ||
      group.affectsGrossProfit !== standard.affectsGrossProfit ||
      parentKey !== standard.parent
    ) {
      errors.push({ code: "PREDEFINED_GROUP_CHANGED", key: group.predefined });
    }
  }
  return errors.length > 0 ? err(errors) : ok(group);
}
