import { describe, expect, it } from "vitest";
import { dateOnly } from "./dates.ts";
import { paise } from "./money.ts";
import type { Result } from "./result.ts";
import type { VoucherContent } from "./voucher.ts";
import {
  alter,
  cancel,
  createDraft,
  effectiveVouchers,
  latestVersions,
  type MadeBy,
  makeProvisional,
  post,
} from "./voucher-lifecycle.ts";

const made: MadeBy = { userId: "u1", deviceId: "d1", at: 1 };
const later: MadeBy = { userId: "u2", deviceId: "d2", at: 2 };
const content: VoucherContent = {
  type: "payment",
  date: dateOnly("2026-12-24"),
  lines: [
    { ledgerId: "rent", side: "Dr", amount: paise(500) },
    { ledgerId: "cash", side: "Cr", amount: paise(500) },
  ],
};
const value = <T, E>(result: Result<T, E>): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};
const draft = createDraft(content, { id: "v1", companyId: "c1" }, made);
const posted = value(post(draft, "P/26-27/0001"));

describe("voucher lifecycle", () => {
  it("goes from draft to provisional to posted, keeping its first number", () => {
    const provisional = value(makeProvisional(draft, "D1/26-27/0001"));
    expect(provisional).toMatchObject({ status: "provisional", version: 1 });
    expect(value(post(provisional, "OTHER"))).toMatchObject({
      status: "posted",
      number: "D1/26-27/0001",
    });
  });

  it("will not post without a number", () => {
    expect(post(draft)).toEqual({ ok: false, error: { code: "NUMBER_REQUIRED" } });
  });

  it("alters by making a new version and leaves the old one untouched", () => {
    const before = JSON.stringify(posted);
    const changed = value(alter(posted, { ...content, narration: "Dec rent" }, later, 1, "typo"));
    expect(changed).toMatchObject({
      id: "v1",
      version: 2,
      number: "P/26-27/0001",
      narration: "Dec rent",
      made: later,
      reason: "typo",
    });
    expect(JSON.stringify(posted)).toBe(before);
  });

  it("drops fields that the alteration removed", () => {
    const noted = value(alter(posted, { ...content, narration: "x" }, later, 1));
    expect(value(alter(noted, content, later, 2)).narration).toBeUndefined();
  });

  it("refuses to change type, financial year, or a version someone else already changed", () => {
    const code = (c: VoucherContent, version = 1) => {
      const r = alter(posted, c, later, version);
      return r.ok ? "ok" : r.error.code;
    };
    expect(code({ ...content, type: "receipt" })).toBe("TYPE_CANNOT_CHANGE");
    expect(code({ ...content, date: dateOnly("2027-04-01") })).toBe("FINANCIAL_YEAR_CANNOT_CHANGE");
    expect(code(content, 2)).toBe("VERSION_CONFLICT");
  });

  it("cancels with a new version that keeps the number, and then stops", () => {
    const cancelled = value(cancel(posted, later, 1, "duplicate"));
    expect(cancelled).toMatchObject({ status: "cancelled", version: 2, number: "P/26-27/0001" });
    expect(cancel(cancelled, later, 2).ok).toBe(false);
    expect(alter(cancelled, content, later, 2).ok).toBe(false);
    expect(post(cancelled).ok).toBe(false);
  });
});

describe("which versions count", () => {
  const cancelled = value(cancel(posted, later, 1));
  const other = value(post(createDraft(content, { id: "v2", companyId: "c1" }, made), "P/2"));
  const waiting = value(
    makeProvisional(createDraft(content, { id: "v3", companyId: "c1" }, made), "D1/1"),
  );

  it("uses the latest version, whatever order they arrive in", () => {
    expect(latestVersions([cancelled, posted])).toEqual([cancelled]);
    expect(effectiveVouchers([cancelled, posted, other, draft])).toEqual([other]);
  });

  it("counts provisional vouchers only when asked", () => {
    expect(effectiveVouchers([other, waiting])).toEqual([other]);
    expect(effectiveVouchers([other, waiting], { includeProvisional: true })).toHaveLength(2);
  });
});
