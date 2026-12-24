import { describe, expect, it } from "vitest";
import { type Company, financialYearsOf, validateCompany } from "./company.ts";
import { dateOnly } from "./dates.ts";
import { testCompany } from "./testing.ts";

const codes = (over: Partial<Company>) => {
  const result = validateCompany({ ...testCompany, ...over });
  return result.ok ? [] : result.error.map((e) => e.code);
};

describe("company settings", () => {
  it("accepts a regular GST company", () => {
    expect(codes({})).toEqual([]);
  });

  it("needs a name and a GSTIN that matches its state", () => {
    expect(codes({ legalName: " ", stateCode: "29" })).toEqual([
      "GSTIN_STATE_MISMATCH",
      "NAME_REQUIRED",
    ]);
    const { gstin: _, ...withoutGstin } = testCompany;
    expect(validateCompany(withoutGstin).ok).toBe(false);
    expect(validateCompany({ ...withoutGstin, registrationType: "unregistered" }).ok).toBe(true);
  });

  it("takes only a small picture as the logo", () => {
    const logo = (kind: string, size = 8) =>
      codes({ logo: `data:${kind};base64,${"A".repeat(size)}` });
    expect([logo("image/png"), logo("image/jpeg")]).toEqual([[], []]);
    expect(logo("image/svg+xml")).toEqual(["LOGO_INVALID"]);
    expect(logo("image/png", 200_001)).toEqual(["LOGO_INVALID"]);
  });

  it("lists financial years from the first set of books to today", () => {
    const company = { ...testCompany, booksBeginOn: dateOnly("2025-10-01") };
    expect(financialYearsOf(company, dateOnly("2027-04-02"))).toEqual([2025, 2026, 2027]);
    expect(financialYearsOf(company, dateOnly("2025-01-01"))).toEqual([2025]);
  });
});
