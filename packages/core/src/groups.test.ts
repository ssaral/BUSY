import { describe, expect, it } from "vitest";
import { buildGroupTree, type Group, groupPath, isUnder, validateGroup } from "./groups.ts";
import { testGroups } from "./testing.ts";

const { groups, idOf } = testGroups();

const custom = (over: Partial<Group> = {}): Group => ({
  id: "custom",
  name: "Mumbai Debtors",
  parentId: idOf("sundryDebtors"),
  nature: "Assets",
  affectsGrossProfit: false,
  ...over,
});
const codes = (group: Group, existing: Group[] = groups) => {
  const result = validateGroup(group, existing);
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("default groups", () => {
  it("match Tally: 15 primary groups, 13 sub-groups, 6 of them in profit and loss", () => {
    expect(groups).toHaveLength(28);
    const primary = groups.filter((g) => g.parentId === null);
    expect(primary).toHaveLength(15);
    expect(primary.filter((g) => g.nature === "Income" || g.nature === "Expenses")).toHaveLength(6);
  });

  it("are themselves valid", () => {
    for (const group of groups) expect(codes(group)).toEqual([]);
  });
});

describe("group tree", () => {
  it("walks from a group up to its primary group", () => {
    const tree = buildGroupTree([...groups, custom()]);
    expect(groupPath(tree, "custom").map((g) => g.name)).toEqual([
      "Mumbai Debtors",
      "Sundry Debtors",
      "Current Assets",
    ]);
    expect(isUnder(tree, "custom", "sundryDebtors")).toBe(true);
    expect(isUnder(tree, "custom", "bankAccounts", "cashInHand")).toBe(false);
  });
});

describe("validateGroup", () => {
  it("accepts a sub-group of the same nature", () => {
    expect(codes(custom())).toEqual([]);
  });

  it("rejects a duplicate name whatever the case or spacing", () => {
    expect(codes(custom({ name: " sundry   DEBTORS" }))).toEqual(["NAME_IN_USE"]);
    expect(codes(custom({ name: "  " }))).toEqual(["NAME_REQUIRED"]);
  });

  it("rejects a missing parent, a different nature and a cycle", () => {
    expect(codes(custom({ parentId: "nowhere" }))).toEqual(["PARENT_NOT_FOUND"]);
    expect(codes(custom({ nature: "Income" }))).toEqual(["NATURE_DIFFERS_FROM_PARENT"]);
    const child = custom({ id: "child", name: "Andheri Debtors", parentId: "custom" });
    expect(codes(custom({ parentId: "child" }), [...groups, custom(), child])).toEqual([
      "GROUP_CYCLE",
    ]);
  });

  it("protects predefined groups", () => {
    const debtors = groups.find((g) => g.predefined === "sundryDebtors");
    if (!debtors) throw new Error("missing");
    expect(codes({ ...debtors, name: "Customers" })).toEqual(["PREDEFINED_GROUP_CHANGED"]);
    expect(codes({ ...debtors, parentId: idOf("fixedAssets") })).toEqual([
      "PREDEFINED_GROUP_CHANGED",
    ]);
  });
});
