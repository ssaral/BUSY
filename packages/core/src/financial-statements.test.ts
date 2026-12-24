import { describe, expect, it } from "vitest";
import { activityFromVouchers } from "./activity.ts";
import type { Books } from "./books.ts";
import { dateOnly, financialYearPeriod, type Period } from "./dates.ts";
import { balanceSheet, profitAndLoss } from "./financial-statements.ts";
import type { Ledger, OpeningBalance } from "./ledgers.ts";
import { paise } from "./money.ts";
import { postedVoucher, testCompany, testLedgers, testTree } from "./testing.ts";
import type { StockValues } from "./trial-balance.ts";

const openings: Record<string, OpeningBalance> = {
  bank: { side: "Dr", amount: paise(90_000) },
  capital: { side: "Cr", amount: paise(100_000) },
};
const entry = (date: string, debit: string, credit: string, amount: number) =>
  postedVoucher("journal", dateOnly(date), [
    { ledgerId: debit, side: "Dr", amount: paise(amount) },
    { ledgerId: credit, side: "Cr", amount: paise(amount) },
  ]);
const books: Books = {
  company: testCompany,
  tree: testTree,
  ledgers: new Map(
    [...testLedgers].map(([id, l]): [string, Ledger] => {
      const opening = openings[id];
      return [id, opening ? { ...l, opening } : l];
    }),
  ),
  vouchers: [
    entry("2026-05-01", "purchase", "bank", 40_000),
    entry("2026-05-02", "freight", "bank", 1_000),
    entry("2026-06-01", "cash", "sales", 70_000),
    entry("2026-06-05", "rent", "cash", 5_000),
    entry("2026-06-06", "cash", "discount-received", 500),
    entry("2027-05-01", "cash", "sales", 3_000),
  ],
};
const values = (
  booksBegin: number,
  yearStart: number,
  periodStart: number,
  periodEnd: number,
): StockValues => ({
  booksBegin: paise(booksBegin),
  yearStart: paise(yearStart),
  periodStart: paise(periodStart),
  periodEnd: paise(periodEnd),
});
const activity = (period: Period) => activityFromVouchers(books, period);

describe("profitAndLoss", () => {
  it("separates gross profit from net profit", () => {
    const year = financialYearPeriod(2026);
    const report = profitAndLoss(
      books,
      activity(year),
      year,
      values(10_000, 10_000, 10_000, 15_000),
    );
    // 70,000 + 15,000 - 10,000 - 40,000 - 1,000
    expect(report.grossProfit).toBe(34_000);
    // less rent 5,000, plus discount received 500
    expect(report.netProfit).toBe(29_500);
  });

  it("counts only the chosen month", () => {
    const june = { from: dateOnly("2026-06-01"), to: dateOnly("2026-06-30") };
    const report = profitAndLoss(
      books,
      activity(june),
      june,
      values(10_000, 10_000, 51_000, 15_000),
    );
    expect(report.grossProfit).toBe(34_000);
    expect(report.netProfit).toBe(29_500);
  });
});

describe("balanceSheet", () => {
  it("balances in the first year", () => {
    const year = financialYearPeriod(2026);
    const sheet = balanceSheet(books, activity(year), year, values(10_000, 10_000, 10_000, 15_000));
    expect(sheet).toMatchObject({
      currentProfit: 29_500,
      profitBroughtForward: 0,
      openingDifference: 0,
      totalAssets: 129_500,
      totalLiabilities: 129_500,
    });
  });

  it("moves last year's profit into profit brought forward", () => {
    const year = financialYearPeriod(2027);
    const sheet = balanceSheet(books, activity(year), year, values(10_000, 15_000, 15_000, 14_000));
    expect(sheet).toMatchObject({
      profitBroughtForward: 29_500,
      currentProfit: 2_000,
      totalAssets: 131_500,
      totalLiabilities: 131_500,
    });
  });

  it("still balances, and says why, when opening balances were entered wrongly", () => {
    const year = financialYearPeriod(2026);
    const sheet = balanceSheet(books, activity(year), year, values(0, 0, 0, 0));
    expect(sheet.openingDifference).toBe(10_000);
    expect(sheet.totalAssets).toBe(sheet.totalLiabilities);
  });
});
