/** Godowns: the places where stock is kept. */
import { type HierarchyError, type TreeNode, validateTreeNode } from "./hierarchy.ts";
import { err, ok, type Result } from "./result.ts";

export interface Godown extends TreeNode {
  /** Preselected on vouchers. Exactly one godown is the default. */
  readonly isDefault: boolean;
  /** Holds stock belonging to others, which is counted but left out of our valuation. */
  readonly thirdParty: boolean;
  readonly address?: string;
}

export type GodownError =
  | HierarchyError
  | { readonly code: "DEFAULT_REQUIRED" }
  | { readonly code: "DEFAULT_ALREADY_SET"; readonly byId: string }
  | { readonly code: "DEFAULT_IS_THIRD_PARTY" };

/**
 * Validates a new or altered godown. To move the default, save the new default with
 * `replacesDefault` set and clear the old one in the same transaction.
 */
export function validateGodown(
  godown: Godown,
  existing: ReadonlyMap<string, Godown>,
  options: { readonly replacesDefault?: boolean } = {},
): Result<Godown, readonly GodownError[]> {
  const checked = validateTreeNode(godown, existing);
  const errors: GodownError[] = checked.ok ? [] : [...checked.error];
  const current = [...existing.values()].find((g) => g.isDefault && g.id !== godown.id);
  if (godown.isDefault && current && !options.replacesDefault) {
    errors.push({ code: "DEFAULT_ALREADY_SET", byId: current.id });
  }
  if (!godown.isDefault && !current) errors.push({ code: "DEFAULT_REQUIRED" });
  if (godown.isDefault && godown.thirdParty) errors.push({ code: "DEFAULT_IS_THIRD_PARTY" });
  return errors.length > 0 ? err(errors) : ok(godown);
}

export function defaultGodown(godowns: ReadonlyMap<string, Godown>): Godown | undefined {
  return [...godowns.values()].find((g) => g.isDefault);
}
