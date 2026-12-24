import { describe, expect, it } from "vitest";
import { defaultGodown, type Godown, validateGodown } from "./godowns.ts";
import { testGodowns } from "./testing.ts";

const rack: Godown = {
  id: "rack",
  name: "Rack 1",
  parentId: "main",
  isDefault: false,
  thirdParty: false,
};
const codes = (godown: Godown, existing = testGodowns, replacesDefault = false) => {
  const result = validateGodown(godown, existing, { replacesDefault });
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("godowns", () => {
  it("can contain sub-godowns", () => {
    expect(codes(rack)).toEqual([]);
    expect(codes({ ...rack, parentId: "gone" })).toEqual(["PARENT_NOT_FOUND"]);
  });

  it("have exactly one default, which holds our own stock", () => {
    expect(defaultGodown(testGodowns)?.id).toBe("main");
    expect(codes({ ...rack, isDefault: true })).toEqual(["DEFAULT_ALREADY_SET"]);
    expect(codes({ ...rack, isDefault: true }, testGodowns, true)).toEqual([]);
    expect(codes({ ...rack, parentId: null }, new Map())).toEqual(["DEFAULT_REQUIRED"]);
    expect(codes({ ...rack, isDefault: true, thirdParty: true }, testGodowns, true)).toEqual([
      "DEFAULT_IS_THIRD_PARTY",
    ]);
  });
});
