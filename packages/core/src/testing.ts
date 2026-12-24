/** Helpers for tests only. Not exported from the package. */
import { createDefaultGroups, type Group, type PredefinedGroupKey } from "./groups.ts";
import type { IdGenerator } from "./ids.ts";

/** Predictable IDs: prefix-1, prefix-2 and so on. */
export function sequentialIds(prefix = "id"): IdGenerator {
  let n = 0;
  return { next: () => `${prefix}-${++n}` };
}

/** The default groups, plus a lookup from predefined key to ID. */
export function testGroups(): { groups: Group[]; idOf: (key: PredefinedGroupKey) => string } {
  const groups = createDefaultGroups(sequentialIds("g"));
  return {
    groups,
    idOf: (key) => {
      const found = groups.find((g) => g.predefined === key);
      if (!found) throw new Error(`No group ${key}`);
      return found.id;
    },
  };
}
