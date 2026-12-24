import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addDays,
  dateInIndia,
  dateOnly,
  daysBetween,
  financialYearLabel,
  financialYearPeriod,
  financialYearShortLabel,
  financialYearStart,
  formatDate,
  fromDayNumber,
  isWithin,
  monthPeriod,
  parseDateOnly,
  parseTypedDate,
  quarterPeriod,
  toDayNumber,
} from "./dates.ts";

const d = dateOnly;

describe("calendar dates", () => {
  it("accepts real dates only", () => {
    expect(parseDateOnly("2028-02-29").ok).toBe(true);
    for (const bad of ["2026-02-29", "2100-02-29", "2026-13-01", "2026-4-1", "26-04-01", ""]) {
      expect(parseDateOnly(bad)).toEqual({
        ok: false,
        error: { code: "INVALID_DATE", input: bad },
      });
    }
  });

  it("counts days across months and leap years", () => {
    expect(addDays(d("2026-12-24"), 30)).toBe("2027-01-23");
    expect(addDays(d("2028-02-28"), 1)).toBe("2028-02-29");
    expect(daysBetween(d("2026-04-01"), d("2027-04-01"))).toBe(365);
    expect(toDayNumber(d("1970-01-01"))).toBe(0);
  });

  it("agrees with the platform calendar for any day", () => {
    fc.assert(
      fc.property(fc.integer({ min: -200_000, max: 200_000 }), (n) => {
        const date = fromDayNumber(n);
        expect(date).toBe(new Date(n * 86_400_000).toISOString().slice(0, 10));
        expect(toDayNumber(date)).toBe(n);
      }),
      { numRuns: 1000 },
    );
  });

  it("uses the Indian date late in the UTC day", () => {
    expect(dateInIndia(Date.UTC(2026, 11, 24, 18, 29, 59))).toBe("2026-12-24");
    expect(dateInIndia(Date.UTC(2026, 11, 24, 18, 30))).toBe("2026-12-25");
  });
});

describe("financial year", () => {
  it("runs from 1 April to 31 March", () => {
    expect(financialYearStart(d("2026-03-31"))).toBe(2025);
    expect(financialYearStart(d("2026-04-01"))).toBe(2026);
    expect(financialYearPeriod(2026)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });

  it("has long and short labels", () => {
    expect(financialYearLabel(2026)).toBe("2026-27");
    expect(financialYearShortLabel(2026)).toBe("26-27");
    expect(financialYearLabel(2099)).toBe("2099-00");
  });

  it("contains every date in its own month, quarter and year", () => {
    fc.assert(
      fc.property(fc.integer({ min: 10_000, max: 40_000 }), (n) => {
        const date = fromDayNumber(n);
        const year = financialYearPeriod(financialYearStart(date));
        const quarter = quarterPeriod(date);
        const month = monthPeriod(date);
        expect(isWithin(date, month)).toBe(true);
        expect(isWithin(month.from, quarter) && isWithin(month.to, quarter)).toBe(true);
        expect(isWithin(quarter.from, year) && isWithin(quarter.to, year)).toBe(true);
      }),
    );
  });

  it("gives January to March as the last quarter", () => {
    expect(quarterPeriod(d("2027-02-10"))).toEqual({ from: "2027-01-01", to: "2027-03-31" });
  });
});

describe("typed and displayed dates", () => {
  const today = d("2026-12-24");
  it("fills in missing parts from the current financial year", () => {
    const typed = (text: string) => {
      const parsed = parseTypedDate(text, today);
      return parsed.ok ? parsed.value : parsed.error.code;
    };
    expect(typed("11-12")).toBe("2026-12-11");
    expect(typed("11/12/26")).toBe("2026-12-11");
    expect(typed("1.4.2027")).toBe("2027-04-01");
    expect(typed("5-1")).toBe("2027-01-05");
    expect(typed("7")).toBe("2026-12-07");
    expect(typed("2026-12-01")).toBe("2026-12-01");
    expect(typed("31-2")).toBe("INVALID_DATE");
    expect(typed("soon")).toBe("INVALID_DATE");
  });

  it("displays as DD-MM-YYYY", () => {
    expect(formatDate(today)).toBe("24-12-2026");
  });
});
