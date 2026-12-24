/** Name handling shared by all masters. */

/** Collapses spaces and case so "Sharma  Traders" and "sharma traders" count as one name. */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export interface Named {
  readonly id: string;
  readonly name: string;
  readonly alias?: string;
}

export type NameError =
  | { readonly code: "NAME_REQUIRED" }
  | { readonly code: "NAME_IN_USE"; readonly name: string; readonly byId: string };

/** Checks that a master's name and alias are present and not used by another record. */
export function checkName(record: Named, others: Iterable<Named>): NameError[] {
  const errors: NameError[] = [];
  if (nameKey(record.name) === "") errors.push({ code: "NAME_REQUIRED" });
  const wanted = [record.name, record.alias ?? ""].filter((n) => nameKey(n) !== "");
  for (const other of others) {
    if (other.id === record.id) continue;
    const taken = new Set([nameKey(other.name), nameKey(other.alias ?? "")]);
    for (const name of wanted) {
      if (taken.has(nameKey(name))) errors.push({ code: "NAME_IN_USE", name, byId: other.id });
    }
  }
  return errors;
}
