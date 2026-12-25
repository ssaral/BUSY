import { type AnyDocument, DOCUMENT_TYPES, PERMISSIONS } from "@distro/api";
import { dateOnly, formatDate } from "@distro/core";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { menuFor } from "./menu.ts";
import {
  field,
  lookup,
  PASSWORD,
  type Running,
  show,
  showBooks,
  startBooks,
  tableRows,
  totals,
  typeInto,
} from "./testing.tsx";

let running: Running;
beforeAll(async () => {
  running = await startBooks();
});
afterAll(() => running.api.close());
afterEach(cleanup);
const latest = async (type: AnyDocument["type"]) => {
  const { company } = running.books;
  const [summary] = await company.documents({ types: [type], limit: 1 });
  const [document] = await company.document(summary?.id ?? "");
  if (!document) throw new Error(`No ${type}`);
  return document;
};

describe("a day's work, by keyboard only", () => {
  it("buys goods from the Gateway", async () => {
    const user = showBooks(running);
    await screen.findByRole("menu", { name: "Gateway" });
    await user.keyboard("{F9}");
    await typeInto(user, field("Date"), "10-6-26{Enter}");
    await typeInto(user, lookup("Supplier"), "soap{Enter}");
    await typeInto(user, field("Supplier's bill number"), "SF/77{Enter}");
    await typeInto(user, field("Supplier's bill date"), "9-6-26{Enter}");
    await typeInto(user, lookup("Item, line 1"), "soap{Enter}");
    await typeInto(user, field("Quantity, line 1"), "100{Enter}");
    // The usual cost is filled in: 100 at 50 + 18% = 5,900.
    expect((await field("Rate, line 1")).value).toBe("50.00");
    expect(await totals()).toBe("₹5,900.00");
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByText(/^Purchase P\/\d\d-\d\d\/0001 of 10-06-2026 saved/);
    expect(await latest("purchase")).toMatchObject({
      reference: "SF/77",
      invoice: { total: 590_000 },
    });
  });

  it("sells, making a new customer without leaving the invoice", async () => {
    const user = showBooks(running, "/new/sales");
    await typeInto(user, field("Date"), "11-6-26{Enter}");
    await typeInto(user, lookup("Customer"), "Gupta Kirana{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Create Ledger" });
    expect(within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe(
      "Gupta Kirana",
    );
    const registration = within(dialog).getByRole("combobox", { name: "GST registration" });
    await user.selectOptions(registration, "Consumer");
    await user.keyboard("{Control>}a{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await lookup("Customer")).value).toBe("Gupta Kirana");

    await user.click(await lookup("Item, line 1"));
    await user.keyboard("soap{Enter}");
    await typeInto(user, field("Quantity, line 1"), "10{Enter}");
    await typeInto(user, field("Rate, line 1"), "80{Enter}");
    await typeInto(user, field("Discount %, line 1"), "5{Enter}");
    // 800 - 5% = 760, + 18% = 896.80, rounded to 897.
    expect(await totals()).toBe("₹897.00");
    // The next line is ready, and an empty one is ignored.
    await typeInto(user, lookup("Item, line 2"), "{Enter}");
    await typeInto(user, field("Narration"), "Counter sale{Enter}");
    await screen.findByText(/^Sales S\/26-27\/0001 of 11-06-2026 saved/);
    expect(await latest("sales")).toMatchObject({
      narration: "Counter sale",
      invoice: { total: 89_700, roundOff: 20 },
    });
  });

  it("receives money against the oldest bill", async () => {
    const user = showBooks(running, "/new/receipt");
    await typeInto(user, field("Date"), "12-6-26{Enter}");
    await typeInto(user, lookup("Received in"), "cash{Enter}");
    await typeInto(user, lookup("Ledger, line 1"), "gupta{Enter}");
    await typeInto(user, field("Amount, line 1"), "1000");
    await screen.findByText("S/26-27/0001 ₹897.00, On account ₹103.00");
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByText(/^Receipt R\/26-27\/0001/);
    expect(await latest("receipt")).toMatchObject({
      lines: [
        { side: "Dr", amount: 100_000 },
        {
          side: "Cr",
          amount: 100_000,
          bills: [
            { kind: "against", ref: "S/26-27/0001", amount: 89_700 },
            { kind: "onAccount", amount: 10_300 },
          ],
        },
      ],
    });
  });

  it("offers the balancing line of a journal, and refuses an unbalanced one", async () => {
    const user = showBooks(running, "/new/journal");
    await typeInto(user, field("Date"), "12-6-26{Enter}");
    await user.keyboard("{Enter}");
    await typeInto(user, lookup("Ledger, line 1"), "round{Enter}");
    await typeInto(user, field("Amount, line 1"), "50{Enter}");
    await waitFor(async () => expect((await field("Amount, line 2")).value).toBe("50.00"));
    await user.clear(await field("Amount, line 2"));
    await user.keyboard("40{Control>}a{/Control}");
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toContain("Line 2: Choose a ledger.");
  });

  it("counts stock and corrects the books", async () => {
    const user = showBooks(running, "/new/physicalStock");
    await typeInto(user, field("Date"), "30-6-26{Enter}");
    await typeInto(user, lookup("Item, line 1"), "soap{Enter}");
    await typeInto(user, lookup("Godown, line 1"), "{Enter}");
    await typeInto(user, field("Quantity, line 1"), "88{Control>}a{/Control}");
    await screen.findByText(/^Physical Stock PS\/26-27\/0001/);
    expect(await latest("physicalStock")).toMatchObject({
      counts: [{ booked: 90_000, counted: 88_000 }],
    });
  });
});

describe("mistakes", () => {
  it("are explained by line, and nothing is saved", async () => {
    const user = showBooks(running, "/new/sales");
    await field("Date");
    await user.keyboard("{Control>}a{/Control}");
    expect((await screen.findByRole("alert")).textContent).toContain("Choose the party.");
    await user.click(await lookup("Item, line 1"));
    await user.keyboard("soap{Enter}{Control>}a{/Control}");
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Line 1: Enter a quantity."),
    );
  });

  it("ask before unsaved work is left", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = showBooks(running, "/new/sales");
    await typeInto(user, field("Date"), "10-6-26{F6}");
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Sales" })).toBeTruthy();
    confirm.mockReturnValue(true);
    await user.keyboard("{F6}");
    await screen.findByRole("heading", { name: "Receipt" });
    confirm.mockRestore();
  });

  it("do not lose what was typed when the session ends", async () => {
    const browser = running.api.browser();
    await browser.client.signIn({ email: "owner@example.com", password: PASSWORD });
    const user = show(
      browser.client,
      `/${running.books.org}/${running.books.companyId}/new/payment`,
    );
    await typeInto(user, field("Date"), "13-6-26{Enter}");
    await typeInto(user, lookup("Paid from"), "cash{Enter}");
    await typeInto(user, lookup("Ledger, line 1"), "round{Enter}");
    await typeInto(user, field("Amount, line 1"), "12");
    // Signed out elsewhere.
    await browser.client.signOut();
    await user.keyboard("{Control>}a{/Control}");
    await user.type(await screen.findByLabelText("Password"), `${PASSWORD}{Enter}`);
    await waitFor(() => expect(screen.queryByText("Sign in again")).toBeNull());
    expect((await field("Amount, line 1")).value).toBe("12.00");
    await user.click(screen.getByRole("button", { name: /^Save/ }));
    await screen.findByText(/^Payment PY\/26-27\/0001/);
  });
});

describe("reports", () => {
  it("lead from the trial balance to a ledger to a voucher", async () => {
    const user = showBooks(running, "/report/trialBalance");
    const rows = await tableRows();
    const total = rows.at(-1);
    expect(total?.[0]).toBe("Total");
    expect(total?.[4]).toBe(total?.[5]);
    const index = rows.findIndex((r) => r[0] === "Gupta Kirana");
    await user.click(
      (await screen.findByRole("table")).querySelectorAll("tbody tr")[index] as HTMLElement,
    );
    await screen.findByRole("heading", { name: /^Ledger: Gupta Kirana/ });
    expect((await tableRows()).map((r) => r.at(-1))).toEqual([
      "",
      "897.00 Dr",
      "103.00 Cr",
      "103.00 Cr",
    ]);
    await user.click(document.querySelector(".table-box") as HTMLElement);
    (document.querySelector(".table-box") as HTMLElement).focus();
    await user.keyboard("{ArrowDown}{Enter}");
    await screen.findByRole("heading", { name: "Sales S/26-27/0001" });
    // Escape goes back the way it came.
    await user.keyboard("{Escape}");
    await screen.findByRole("heading", { name: /^Ledger: Gupta Kirana/ });
  });

  it("count days overdue up to today, not to the end of a year that is still running", async () => {
    showBooks(running, "/report/receivables");
    const heading = await screen.findByRole("heading", { name: /^Receivables, as on/ });
    expect(heading.textContent).toBe(`Receivables, as on ${formatDate(dateOnly("2026-12-24"))}`);
  });

  it("have columns that add up to the totals shown", async () => {
    const { REPORTS, reportTable } = await import("./report-tables.ts");
    const { assembleMasters } = await import("@distro/core");
    const { company, records } = await running.books.company.masters();
    const masters = assembleMasters(company, records);
    const request = { from: "2026-04-01", to: "2027-03-31" } as never;
    const table = async (name: "balanceSheet" | "trialBalance") =>
      reportTable(
        name,
        await running.books.company.report(REPORTS[name].report, request),
        masters,
        request,
      );
    const sheet = await table("balanceSheet");
    const outer = sheet.rows.filter((r) => (r.level ?? 0) === 0);
    for (const column of [1, 2]) {
      const added = outer.reduce((sum, r) => sum + Number(r.cells[column] ?? 0), 0);
      expect(added).toBe(sheet.totals?.[0]?.cells[column]);
    }
    expect(sheet.totals?.[0]?.cells[1]).toBe(sheet.totals?.[0]?.cells[2]);
    const trial = await table("trialBalance");
    const leaves = trial.rows.filter(
      (r) =>
        r.target ||
        (!trial.rows.some((o) => o.level === 1 && r.key === o.key) && r.level === undefined),
    );
    const added = leaves.reduce((sum, r) => sum + Number(r.cells[4] ?? 0), 0);
    expect(added).toBe(trial.totals?.[0]?.cells[4]);
  });

  it("all open, from the Go to list, without a mouse", async () => {
    const { REPORT_KEYS, REPORTS } = await import("./report-tables.ts");
    const user = showBooks(running);
    await screen.findByRole("menu", { name: "Gateway" });
    for (const name of REPORT_KEYS) {
      await user.keyboard("{Alt>}g{/Alt}");
      await typeInto(user, lookup("Screen"), `${REPORTS[name].name}{Enter}`);
      await screen.findByRole("heading", { level: 1, name: new RegExp(`^${REPORTS[name].name}`) });
      await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
      expect(screen.queryByRole("alert")).toBeNull();
    }
  });

  it("list vouchers in the day book and find one by number", async () => {
    const user = showBooks(running, "/day-book");
    await waitFor(async () => expect((await tableRows()).length).toBeGreaterThanOrEqual(5));
    await user.type(await field("Find"), "SF/77");
    await waitFor(async () => expect((await tableRows()).map((r) => r[2])).toEqual(["Purchase"]));
  });
});

describe("one document", () => {
  it("is altered with a reason, then cancelled, and shows its history", async () => {
    const sale = await latest("sales");
    const user = showBooks(running, `/document/${sale.id}`);
    await screen.findByRole("heading", { name: "Sales S/26-27/0001" });
    await user.keyboard("{Alt>}a{/Alt}");
    await screen.findByRole("heading", { name: "Alter Sales S/26-27/0001" });
    const quantity = await field("Quantity, line 1");
    expect(quantity.value).toBe("10");
    await user.type(await field("Why it changed"), "One more given");
    await user.clear(quantity);
    await user.type(quantity, "11{Control>}a{/Control}");
    await screen.findByText(/Version 2.*One more given/);
    await user.keyboard("{Alt>}x{/Alt}");
    await typeInto(user, field("Reason"), "Returned at once{Enter}");
    await screen.findByText("Cancelled: Returned at once");
    expect(screen.getAllByText(/^Version/)).toHaveLength(3);
  });

  it("settles the same bills again when a receipt's amount is corrected", async () => {
    const paid = await latest("receipt");
    const { customer } = running.books.ids;
    const owed = async () =>
      (
        await running.books.company.report("outstanding", {
          from: paid.date,
          to: paid.date,
          ledgerId: customer,
          exceptId: paid.id,
        })
      )[0]?.bills ?? [];
    const user = showBooks(running, `/document/${paid.id}/alter`);
    const amount = await field("Amount, line 1");
    await user.clear(amount);
    await user.type(amount, "50");
    await user.type(await field("Why it changed"), "Miscounted");
    const [oldest] = await owed();
    if (oldest) await screen.findByText(new RegExp(`^${oldest.ref} `));
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByText(/Version 2.*Miscounted/);
    const [after] = await running.books.company.document(paid.id);
    const lines =
      "lines" in (after ?? {}) ? (after as unknown as { lines: { bills?: object[] }[] }).lines : [];
    expect(lines.flatMap((l) => l.bills ?? [])).toEqual([
      oldest
        ? { kind: "against", ref: oldest.ref, amount: 5_000 }
        : { kind: "onAccount", amount: 5_000 },
    ]);
  });
});

describe("who sees what", () => {
  it("shows a salesperson orders and receipts, and nothing about costs or accounts", () => {
    const labels = menuFor({ may: PERMISSIONS.salesperson }).map((m) => m.label);
    expect(labels).toEqual([
      "Receipt",
      "Sales Order",
      "Day Book",
      "Receivables",
      "Payables",
      "Ageing",
    ]);
    expect(menuFor({ may: PERMISSIONS.owner }).length).toBeGreaterThan(DOCUMENT_TYPES.length + 25);
  });

  it("invites a salesperson, who books an order", async () => {
    const user = showBooks(running, "/people");
    await user.type(await field("Email"), "field@example.com");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Role" }),
      "Salesperson: own orders and receipts",
    );
    await user.click(screen.getByRole("button", { name: "Make an invitation" }));
    const link = await screen.findByText(/\/invite#/);
    cleanup();

    const browser = running.api.browser();
    await browser.client.acceptInvite({
      token: link.textContent?.split("#")[1] ?? "",
      name: "Field",
      password: PASSWORD,
    });
    const seller = show(
      browser.client,
      `/${running.books.org}/${running.books.companyId}/new/salesOrder`,
    );
    await typeInto(seller, field("Date"), "14-6-26{Enter}");
    await typeInto(seller, lookup("Customer"), "sharma{Enter}");
    expect(screen.queryByText(/Soap Factory/)).toBeNull();
    await seller.click(await lookup("Item, line 1"));
    await seller.keyboard("soap{Enter}");
    await typeInto(seller, field("Quantity, line 1"), "24{Enter}");
    await typeInto(seller, field("Rate, line 1"), "80{Control>}a{/Control}");
    await screen.findByText(/^Sales Order SO\/26-27\/0001/);
    cleanup();
    show(browser.client, `/${running.books.org}/${running.books.companyId}/report/trialBalance`);
    await screen.findByText("Your role does not allow this.");
  });

  it("brings the pending order into an invoice", async () => {
    const user = showBooks(running, "/new/sales");
    await typeInto(user, field("Date"), "15-6-26{Enter}");
    await typeInto(user, lookup("Customer"), "sharma{Enter}");
    await screen.findByRole("button", { name: /SO\/26-27\/0001/ });
    await user.keyboard("{Alt>}o{/Alt}");
    expect((await field("Quantity, line 1")).value).toBe("24");
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByText(/^Sales S\/26-27\/0002/);
    const period = { from: "2026-06-01", to: "2026-06-30" } as never;
    expect(await running.books.company.report("pendingOrders", period)).toEqual([]);
  });
});
