import { describe, expect, it } from "vitest";
import type { Books } from "./books.ts";
import { dateOnly, financialYearPeriod } from "./dates.ts";
import { dayBook, ledgerStatement } from "./ledger-statement.ts";
import type { Ledger } from "./ledgers.ts";
import { paise } from "./money.ts";
import { postedVoucher, testCompany, testLedgers, testTree } from "./testing.ts";
import type { Side } from "./voucher-balance.ts";
import { cancel, type Voucher } from "./voucher-lifecycle.ts";

const line = (ledgerId: string, side: Side, amount: number) => ({
  ledgerId,
  side,
  amount: paise(amount),
});
const pair = (type: "receipt" | "payment", date: string, amount: number, other: string) =>
  postedVoucher(type, dateOnly(date), [
    line(type === "receipt" ? "cash" : other, "Dr", amount),
    line(type === "receipt" ? other : "cash", "Cr", amount),
  ]);
const cash: Ledger = {
  ...(testLedgers.get("cash") as Ledger),
  opening: { side: "Dr", amount: paise(1000) },
};
const rent = testLedgers.get("rent") as Ledger;
const booksOf = (vouchers: Voucher[]): Books => ({
  company: testCompany,
  tree: testTree,
  ledgers: new Map([...testLedgers, ["cash", cash]]),
  vouchers,
});

describe("ledgerStatement", () => {
  const books = booksOf([
    pair("payment", "2026-05-10", 300, "rent"),
    pair("receipt", "2026-04-15", 500, "capital"),
    pair("payment", "2026-05-02", 100, "rent"),
  ]);
  const may = { from: dateOnly("2026-05-01"), to: dateOnly("2026-05-31") };

  it("carries the opening balance and runs in date order", () => {
    const statement = ledgerStatement(books, cash, may);
    expect(statement).toMatchObject({ opening: 1500, debit: 0, credit: 400, closing: 1100 });
    expect(statement.entries.map((e) => [e.date, e.balance, e.otherLedgerIds])).toEqual([
      ["2026-05-02", 1400, ["rent"]],
      ["2026-05-10", 1100, ["rent"]],
    ]);
  });

  it("restarts expenses each financial year but carries cash forward", () => {
    const nextYear = financialYearPeriod(2027);
    expect(ledgerStatement(books, rent, nextYear).opening).toBe(0);
    expect(ledgerStatement(books, cash, nextYear).opening).toBe(1100);
  });
});

describe("dayBook", () => {
  it("keeps a cancelled voucher in the list with no amount", () => {
    const voucher = pair("payment", "2026-05-02", 100, "rent");
    const cancelled = cancel(voucher, voucher.made, 1);
    if (!cancelled.ok) throw new Error("cancel failed");
    const book = dayBook(
      booksOf([voucher, cancelled.value, pair("receipt", "2026-05-01", 70, "capital")]),
      financialYearPeriod(2026),
    );
    expect(book.map((e) => [e.voucher.type, e.voucher.status, e.amount])).toEqual([
      ["receipt", "posted", 70],
      ["payment", "cancelled", 0],
    ]);
  });
});
