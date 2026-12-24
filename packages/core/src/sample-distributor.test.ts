import { describe, expect, it } from "vitest";
import { activityFromVouchers } from "./activity.ts";
import { dateOnly } from "./dates.ts";
import { balanceSheet, profitAndLoss } from "./financial-statements.ts";
import { ZERO } from "./money.ts";
import { partyOutstanding } from "./outstanding.ts";
import { rs, sampleBooks, sampleVouchers } from "./sample-distributor.fixture.ts";
import { allLedgerRows, NO_STOCK, trialBalance } from "./trial-balance.ts";
import { validateVoucher } from "./voucher.ts";

// Every expected figure below comes from fixtures/sample-distributor/README.md.
const april = { from: dateOnly("2026-04-01"), to: dateOnly("2026-04-30") };
const activity = activityFromVouchers(sampleBooks, april);
const stock = { ...NO_STOCK, periodEnd: rs("1,25,000") };

describe("sample distributor, April 2026", () => {
  it("contains only valid vouchers", () => {
    for (const voucher of sampleVouchers) {
      expect(validateVoucher(voucher, sampleBooks)).toMatchObject({ ok: true });
    }
  });

  it("matches the hand-worked trial balance", () => {
    const report = trialBalance(sampleBooks, activity, april);
    const actual = allLedgerRows(report.groups)
      .filter((r) => r.balances.closing !== 0)
      .map((r) => [r.ledgerId, r.balances.closing]);
    expect(Object.fromEntries(actual)).toEqual({
      bank: rs("4,30,000"),
      cash: rs("7,220"),
      customer: rs("32,600"),
      "customer-ka": rs("12,963"),
      "input-cgst": rs("17,550"),
      "input-sgst": rs("17,550"),
      purchase: rs("1,95,000"),
      freight: rs("2,500"),
      rent: rs("15,000"),
      capital: rs("-5,00,000"),
      supplier: rs("-1,29,100"),
      "output-cgst": rs("-6,660"),
      "output-sgst": rs("-6,660"),
      "output-igst": rs("-617.28"),
      sales: rs("-86,345.60"),
      "discount-received": rs("-1,000"),
      "round-off": rs("-0.12"),
    });
    expect(report.totalDebit).toBe(rs("7,30,383"));
    expect(report.totalCredit).toBe(rs("7,30,383"));
    expect(report.openingDifference).toBe(ZERO);
  });

  it("matches the hand-worked profit and loss", () => {
    const report = profitAndLoss(sampleBooks, activity, april, stock);
    expect(report.grossProfit).toBe(rs("13,845.60"));
    expect(report.netProfit).toBe(rs("-154.28"));
  });

  it("matches the hand-worked balance sheet", () => {
    const sheet = balanceSheet(sampleBooks, activity, april, stock);
    expect(sheet.totalAssets).toBe(rs("6,07,783"));
    expect(sheet.totalLiabilities).toBe(rs("6,07,783"));
  });

  it("matches the hand-worked outstanding bills", () => {
    const parties = ["customer", "customer-ka", "supplier"].flatMap((id) => {
      const ledger = sampleBooks.ledgers.get(id);
      return ledger ? [ledger] : [];
    });
    const result = partyOutstanding(parties, sampleVouchers, {
      asOf: april.to,
      booksBeginOn: april.from,
    });
    expect(result.map((p) => p.bills.map((b) => [b.ref, b.pending, b.dueDate]))).toEqual([
      [["S/26-27/0001", rs("32,600"), "2026-05-05"]],
      [["S/26-27/0002", rs("12,963"), "2026-04-23"]],
      [["SUP/101", rs("-1,29,100"), "2026-05-18"]],
    ]);
  });
});
