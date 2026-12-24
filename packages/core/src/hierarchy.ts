/** Masters that form a simple tree: stock groups, stock categories and godowns. */
import { checkName, type Named, type NameError } from "./names.ts";
import { err, ok, type Result } from "./result.ts";

export interface TreeNode extends Named {
  /** null at the top level. */
  readonly parentId: string | null;
}

/** A way to classify items, usually by brand or product line. Reports subtotal by group. */
export interface StockGroup extends TreeNode {}

/** A second, independent classification, usually by product type. */
export interface StockCategory extends TreeNode {}

export type HierarchyError =
  | NameError
  | { readonly code: "PARENT_NOT_FOUND"; readonly parentId: string }
  | { readonly code: "PARENT_CYCLE" };

/** The IDs from a node up to its top-level ancestor, nearest first. Safe against cycles. */
export function ancestorIds(nodes: ReadonlyMap<string, TreeNode>, id: string): string[] {
  const path: string[] = [];
  let current = nodes.get(id);
  while (current && !path.includes(current.id)) {
    path.push(current.id);
    current = current.parentId === null ? undefined : nodes.get(current.parentId);
  }
  return path;
}

/** The node and everything below it. */
export function descendantIds(nodes: ReadonlyMap<string, TreeNode>, id: string): Set<string> {
  const found = new Set<string>();
  for (const node of nodes.values()) {
    if (ancestorIds(nodes, node.id).includes(id)) found.add(node.id);
  }
  return found;
}

/** Validates a node's name and place in its tree. */
export function validateTreeNode<N extends TreeNode>(
  node: N,
  existing: ReadonlyMap<string, TreeNode>,
): Result<N, readonly HierarchyError[]> {
  const errors: HierarchyError[] = checkName(node, existing.values());
  if (node.parentId !== null) {
    const nodes = new Map(existing).set(node.id, node);
    if (!nodes.has(node.parentId)) {
      errors.push({ code: "PARENT_NOT_FOUND", parentId: node.parentId });
    } else if (ancestorIds(nodes, node.parentId).includes(node.id)) {
      errors.push({ code: "PARENT_CYCLE" });
    }
  }
  return errors.length > 0 ? err(errors) : ok(node);
}
