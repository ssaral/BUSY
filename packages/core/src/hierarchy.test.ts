import { describe, expect, it } from "vitest";
import { ancestorIds, descendantIds, type StockGroup, validateTreeNode } from "./hierarchy.ts";

const node = (id: string, parentId: string | null): StockGroup => ({ id, name: id, parentId });
const groups = new Map(
  [node("fmcg", null), node("soap", "fmcg"), node("bath-soap", "soap"), node("pharma", null)].map(
    (n) => [n.id, n],
  ),
);
const codes = (n: StockGroup) => {
  const result = validateTreeNode(n, groups);
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("stock groups and categories", () => {
  it("finds what is above and below a group", () => {
    expect(ancestorIds(groups, "bath-soap")).toEqual(["bath-soap", "soap", "fmcg"]);
    expect([...descendantIds(groups, "fmcg")].sort()).toEqual(["bath-soap", "fmcg", "soap"]);
  });

  it("rejects missing parents, cycles and repeated names", () => {
    expect(codes(node("tea", "fmcg"))).toEqual([]);
    expect(codes(node("tea", "gone"))).toEqual(["PARENT_NOT_FOUND"]);
    expect(codes(node("fmcg", "bath-soap"))).toEqual(["PARENT_CYCLE"]);
    expect(codes(node("fmcg", "fmcg"))).toEqual(["PARENT_CYCLE"]);
    expect(codes({ ...node("tea", null), name: "SOAP" })).toEqual(["NAME_IN_USE"]);
  });
});
