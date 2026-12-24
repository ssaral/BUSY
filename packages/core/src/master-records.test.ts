import { describe, expect, it } from "vitest";
import { newCompanyMasters } from "./company-setup.ts";
import { dateOnly } from "./dates.ts";
import { buildInvoice } from "./invoice.ts";
import {
  assembleMasters,
  type CompanyMasters,
  checkMasterChange,
  MASTER_KINDS,
  type MasterChange,
  mastersOfKind,
  mastersToSave,
} from "./master-records.ts";
import type { StockItem } from "./stock-items.ts";
import { itemLine, sequentialIds, testCompany, testItems, testLedgers } from "./testing.ts";

const stored = (changes: readonly MasterChange[], company = testCompany): CompanyMasters =>
  assembleMasters(
    company,
    changes.map((c) => ({ ...c, version: 1 })),
  );
const start = newCompanyMasters(testCompany, sequentialIds("n"));
const masters = stored(start);
const named = (kind: "ledger" | "unit" | "godown", name: string) => {
  const found = [...mastersOfKind(masters, kind).values()].find((m) => m.name === name);
  if (!found) throw new Error(`No ${name}`);
  return found;
};
const codes = (change: MasterChange, among = masters) =>
  checkMasterChange(change, among).map((e) => e.code);

describe("a new company", () => {
  it("starts with masters that are all valid", () => {
    const wrong = start
      .filter((c) => c.kind !== "group")
      .flatMap((c) => checkMasterChange(c, masters));
    expect(wrong).toEqual([]);
    expect(masters.tree.byId.size).toBe(28);
    expect(masters.versions.size).toBe(start.length);
  });

  it("can make a GST invoice as soon as it has a customer and an item", () => {
    const debtors = [...masters.tree.byId.values()].find((g) => g.predefined === "sundryDebtors");
    const customer = {
      ...(testLedgers.get("customer") as never as object),
      groupId: debtors?.id ?? "",
    };
    const soap = { ...(testItems.get("soap") as StockItem), baseUnitId: named("unit", "Pcs").id };
    const { alternateUnit: _, ...item } = soap;
    const ready = stored([
      ...start,
      { kind: "ledger", data: customer as never },
      { kind: "item", data: item },
    ]);
    const line = itemLine("soap", 1, 10_050, {
      godownId: named("godown", "Main Location").id,
      unitId: item.baseUnitId,
    });
    const input = {
      type: "sales" as const,
      date: dateOnly("2026-05-01"),
      partyLedgerId: "customer",
      tradingLedgerId: named("ledger", "Sales").id,
      items: [line],
      billRef: "1",
    };
    const built = buildInvoice(input, ready);
    // 100.50 + 9.05 + 9.05 = 118.60, rounded to 119.
    expect(built.ok && built.value.invoice.total).toBe(11_900);
  });

  it("has no tax ledgers when it is not registered for GST", () => {
    const { gstin: _, ...plain } = testCompany;
    const small = newCompanyMasters(
      { ...plain, registrationType: "unregistered" },
      sequentialIds(),
    );
    expect(small.some((c) => c.kind === "ledger" && c.data.purpose?.kind === "tax")).toBe(false);
  });
});

describe("checking a changed master", () => {
  it("uses the rules of its kind", () => {
    const cash = named("ledger", "Cash");
    expect(codes({ kind: "ledger", data: { ...cash, id: "x", billWise: false } as never })).toEqual(
      ["NAME_IN_USE"],
    );
    expect(codes({ kind: "ledger", data: { ...cash, priceLevelId: "none" } as never })).toEqual([
      "PRICE_LEVEL_NOT_FOUND",
    ]);
    expect(codes({ kind: "priceLevel", data: { id: "p", name: " " } })).toEqual(["NAME_REQUIRED"]);
    expect(codes({ kind: "batch", data: { id: "b", itemId: "none", number: "1" } })).toEqual([
      "ITEM_NOT_FOUND",
    ]);
    expect(codes({ kind: "stockGroup", data: { id: "g", name: "G", parentId: "g" } })).toEqual([
      "PARENT_CYCLE",
    ]);
  });

  it("protects fields that recorded vouchers depend on", () => {
    const soap = { ...(testItems.get("soap") as StockItem), baseUnitId: named("unit", "Pcs").id };
    const { alternateUnit: _, ...item } = soap;
    const withItem = stored([...start, { kind: "item", data: item }]);
    const changed = { ...item, baseUnitId: named("unit", "Kg").id, tracksBatches: true };
    expect(checkMasterChange({ kind: "item", data: changed }, withItem)).toEqual([
      { code: "FIELD_CANNOT_CHANGE", field: "baseUnitId" },
      { code: "FIELD_CANNOT_CHANGE", field: "tracksBatches" },
    ]);
    expect(codes({ kind: "item", data: { ...item, name: "New soap" } }, withItem)).toEqual([]);
  });

  it("does not let a user add another predefined group", () => {
    const [group] = masters.tree.byId.values();
    if (!group) throw new Error("No group");
    expect(codes({ kind: "group", data: { ...group, id: "x", name: "Mine" } })).toContain(
      "PREDEFINED_GROUP_CHANGED",
    );
  });

  it("moves the default mark when another godown becomes the default", () => {
    const north = {
      id: "north",
      name: "North",
      parentId: null,
      isDefault: true,
      thirdParty: false,
    };
    const change: MasterChange = { kind: "godown", data: north };
    expect(codes(change)).toEqual([]);
    expect(mastersToSave(change, masters).map((c) => c.data)).toEqual([
      north,
      { ...named("godown", "Main Location"), isDefault: false },
    ]);
    const quiet: MasterChange = { kind: "godown", data: { ...north, isDefault: false } };
    expect(mastersToSave(quiet, masters)).toEqual([quiet]);
  });

  it("lists kinds so that each only refers to earlier ones", () => {
    expect(MASTER_KINDS.indexOf("item")).toBeGreaterThan(MASTER_KINDS.indexOf("unit"));
    expect(MASTER_KINDS.indexOf("batch")).toBeGreaterThan(MASTER_KINDS.indexOf("item"));
  });
});
