import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildGroupTree } from "./groups.ts";
import { gstinCheckCharacter, validateGstin } from "./gstin.ts";
import { type Ledger, type PartyDetails, validateLedger, validateParty } from "./ledgers.ts";
import { paise } from "./money.ts";
import { testGroups } from "./testing.ts";

const { groups, idOf } = testGroups();
const tree = buildGroupTree(groups);
// Made-up PAN with a computed check character; not a real registration.
const GSTIN = "27AAAAA0000A1Z2";

describe("GSTIN", () => {
  it("accepts a well-formed number and tidies it", () => {
    expect(gstinCheckCharacter("27AAAAA0000A1Z")).toBe("2");
    expect(validateGstin(" 27aaaaa0000a1z2 ")).toEqual({ ok: true, value: GSTIN });
  });

  it("explains what is wrong", () => {
    expect(validateGstin("27AAAAA0000A1Z")).toMatchObject({ error: { code: "GSTIN_FORMAT" } });
    expect(validateGstin("99AAAAA0000A1Z5")).toMatchObject({ error: { code: "GSTIN_STATE" } });
    expect(validateGstin("27AAAAA0000A1Z6")).toEqual({
      ok: false,
      error: { code: "GSTIN_CHECKSUM", expected: "2" },
    });
  });

  it("catches any single mistyped character", () => {
    const chars = [..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    fc.assert(
      fc.property(fc.nat(13), fc.constantFrom(...chars), (position, replacement) => {
        fc.pre(GSTIN[position] !== replacement);
        const typed = GSTIN.slice(0, position) + replacement + GSTIN.slice(position + 1);
        expect(validateGstin(typed).ok).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("validateParty", () => {
  const party: PartyDetails = { registrationType: "regular", stateCode: "27", gstin: GSTIN };
  const codes = (over: Partial<PartyDetails>) =>
    validateParty({ ...party, ...over }).map((e) => e.code);

  it("accepts consistent details", () => {
    expect(codes({ pan: "AAAAA0000A" })).toEqual([]);
    expect(validateParty({ registrationType: "consumer", stateCode: "27" })).toEqual([]);
  });

  it("requires a GSTIN exactly when the party is registered", () => {
    expect(validateParty({ registrationType: "composition", stateCode: "27" })).toEqual([
      { code: "GSTIN_REQUIRED", registrationType: "composition" },
    ]);
    expect(codes({ registrationType: "unregistered" })).toEqual(["GSTIN_NOT_ALLOWED"]);
  });

  it("reports every disagreement at once", () => {
    expect(codes({ stateCode: "29", pan: "BBBBB0000B" })).toEqual([
      "GSTIN_STATE_MISMATCH",
      "PAN_MISMATCH",
    ]);
    expect(codes({ stateCode: "00", pan: "bad" })).toContain("UNKNOWN_STATE");
  });
});

describe("validateLedger", () => {
  const ledger: Ledger = {
    id: "l1",
    name: "Party 0042",
    groupId: idOf("sundryDebtors"),
    billWise: true,
    creditDays: 30,
    creditLimit: paise(5_000_000),
  };
  const codes = (over: Partial<Ledger>, others: Ledger[] = []) => {
    const result = validateLedger({ ...ledger, ...over }, tree, others);
    return result.ok ? [] : result.error.map((e) => e.code);
  };

  it("accepts a customer with credit terms", () => {
    expect(codes({})).toEqual([]);
  });

  it("does not let an alias repeat another ledger's name", () => {
    expect(codes({ id: "l2", name: "New", alias: "PARTY 0042" }, [ledger])).toEqual([
      "NAME_IN_USE",
    ]);
  });

  it("allows bill-wise tracking for parties only and tax ledgers under Duties & Taxes only", () => {
    expect(codes({ groupId: idOf("indirectExpenses") })).toEqual(["BILL_WISE_NEEDS_PARTY_GROUP"]);
    expect(codes({ purpose: { kind: "tax", component: "CGST", direction: "output" } })).toEqual([
      "TAX_LEDGER_GROUP",
    ]);
  });

  it("rejects negative terms and unknown groups", () => {
    expect(codes({ creditDays: -1, opening: { side: "Dr", amount: paise(0) } })).toEqual([
      "NEGATIVE_VALUE",
      "NEGATIVE_VALUE",
    ]);
    expect(codes({ groupId: "x", billWise: false })).toEqual(["GROUP_NOT_FOUND"]);
  });
});
