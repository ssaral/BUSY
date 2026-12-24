import { describe, expect, it } from "vitest";
import type { Books } from "./books.ts";
import { bankBook, cashBook, totalClosing } from "./cash-book.ts";
import { dateOnly, financialYearPeriod } from "./dates.ts";
import { paise } from "./money.ts";
import { postedVoucher, testCompany, testLedgers, testTree } from "./testing.ts";

const move = (date: string, debit: string, credit: string, amount: number) =>
  postedVoucher("contra", dateOnly(date), [
    { ledgerId: debit, side: "Dr", amount: paise(amount) },
    { ledgerId: credit, side: "Cr", amount: paise(amount) },
  ]);

describe("cash and bank books", () => {
  const books: Books = {
    company: testCompany,
    tree: testTree,
    ledgers: testLedgers,
    vouchers: [
      move("2026-04-02", "cash", "capital", 900),
      move("2026-04-02", "bank", "cash", 600),
      move("2026-04-05", "rent", "cash", 50),
    ],
  };
  const year = financialYearPeriod(2026);

  it("totals receipts and payments by day", () => {
    const [book] = cashBook(books, year);
    expect(book?.days).toEqual([
      { date: "2026-04-02", receipts: 900, payments: 600, closing: 300 },
      { date: "2026-04-05", receipts: 0, payments: 50, closing: 250 },
    ]);
  });

  it("keeps bank accounts separate from cash", () => {
    expect(bankBook(books, year).map((b) => b.statement.ledgerId)).toEqual(["bank"]);
    expect(totalClosing([...cashBook(books, year), ...bankBook(books, year)])).toBe(850);
  });
});
