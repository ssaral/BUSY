import { describe, expect, it } from "vitest";
import { activityFromVouchers } from "./activity.ts";
import type { Books } from "./books.ts";
import { dateOnly, financialYearPeriod, type Period } from "./dates.ts";
import type { Ledger, OpeningBalance } from "./ledgers.ts";
import { paise } from "./money.ts";
import { postedVoucher, testCompany, testLedgers, testTree } from "./testing.ts";
import { allLedgerRows, NO_STOCK, type StockValues, trialBalance } from "./trial-balance.ts";
import type { VoucherType } from "./voucher.ts";

const withOpenings = (openings: Record<string, OpeningBalance>) =>
  new Map(
    [...testLedgers].map(([id, l]): [string, Ledger] => {
      const opening = openings[id];
      return [id, opening ? { ...l, opening } : l];
    }),
  );
const entry = (type: VoucherType, date: string, debit: string, credit: string, amount: number) =>
  postedVoucher(type, dateOnly(date), [
    { ledgerId: debit, side: "Dr", amount: paise(amount) },
    { ledgerId: credit, side: "Cr", amount: paise(amount) },
  ]);
const books: Books = {
  company: testCompany,
  tree: testTree,
  ledgers: withOpenings({
    bank: { side: "Dr", amount: paise(50_000) },
    capital: { side: "Cr", amount: paise(60_000) },
  }),
  vouchers: [
    entry("sales", "2026-06-01", "cash", "sales", 9_000),
    entry("payment", "2026-07-01", "rent", "bank", 2_000),
    entry("sales", "2027-04-10", "cash", "sales", 1_000),
  ],
};
// Rs 100 of stock when the books began, growing to Rs 150 by the end of the first year.
const stock: StockValues = {
  booksBegin: paise(10_000),
  yearStart: paise(15_000),
  periodStart: paise(15_000),
  periodEnd: paise(12_000),
};
const run = (period: Period, values: StockValues) =>
  trialBalance(books, activityFromVouchers(books, period), period, values);
const closing = (report: ReturnType<typeof run>, id: string) =>
  allLedgerRows(report.groups).find((r) => r.ledgerId === id)?.balances.closing;

describe("trialBalance", () => {
  it("rolls ledgers up into their groups", () => {
    const report = run(financialYearPeriod(2026), { ...stock, yearStart: paise(10_000) });
    const assets = report.groups.find((g) => g.group.predefined === "currentAssets");
    expect(assets?.balances).toEqual({
      opening: 50_000,
      debit: 9_000,
      credit: 2_000,
      closing: 57_000,
    });
    expect(report).toMatchObject({ openingDifference: 0, totalDebit: 69_000, totalCredit: 69_000 });
  });

  it("restarts income and expenses in the next year and brings the profit forward", () => {
    const report = run(financialYearPeriod(2027), stock);
    // First-year profit: sales 9,000 - rent 2,000 + stock growth 5,000 = 12,000 credit.
    expect(report.profitBroughtForward).toBe(-12_000);
    expect(closing(report, "sales")).toBe(-1_000);
    expect(closing(report, "rent")).toBe(0);
    expect(report.totalDebit).toBe(report.totalCredit);
  });

  it("shows a difference in opening balances instead of hiding it", () => {
    const report = run(financialYearPeriod(2026), NO_STOCK);
    expect(report.openingDifference).toBe(10_000);
    expect(report.totalDebit).toBe(report.totalCredit);
  });

  it("splits a mid-year period into opening and movement", () => {
    const july = { from: dateOnly("2026-07-01"), to: dateOnly("2026-07-31") };
    const report = run(july, { ...stock, yearStart: paise(10_000) });
    const sales = allLedgerRows(report.groups).find((r) => r.ledgerId === "sales");
    expect(sales?.balances).toEqual({ opening: -9_000, debit: 0, credit: 0, closing: -9_000 });
  });

  it("uses the stock the books began with when a company starts mid-year", () => {
    // Found by a property test: stock on 1 April reads as zero because there were no books yet.
    const company = { ...testCompany, booksBeginOn: dateOnly("2026-10-01") };
    const year = financialYearPeriod(2026);
    const startedLate: Books = { ...books, company, vouchers: [] };
    const report = trialBalance(startedLate, activityFromVouchers(startedLate, year), year, {
      ...stock,
      yearStart: paise(0),
    });
    expect(report.openingStock).toBe(10_000);
    expect(report.totalDebit).toBe(report.totalCredit);
  });
});
