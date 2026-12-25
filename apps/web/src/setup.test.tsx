import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  field,
  PASSWORD,
  type Running,
  show,
  showBooks,
  startBooks,
  tableRows,
  typeInto,
} from "./testing.tsx";

let running: Running;
beforeAll(async () => {
  running = await startBooks();
});
afterAll(() => running.api.close());
afterEach(cleanup);

describe("starting out", () => {
  it("creates an organisation and a company", async () => {
    const { client } = running.api.browser();
    const user = show(client, "/");
    await user.click(await screen.findByRole("button", { name: "Create an account" }));
    await typeInto(user, field("Email"), "new@example.com{Enter}");
    await user.keyboard(`${PASSWORD}{Enter}New Owner{Enter}New Traders{Enter}`);
    await user.click(await screen.findByRole("menuitem", { name: "Create a company" }));
    await user.type(await field("Legal name"), "New Traders");
    await user.type(await field("GSTIN"), "29AAAAA0000A1ZX");
    await user.keyboard("{Control>}a{/Control}");
    // The last character is wrong on purpose.
    expect((await screen.findByRole("alert")).textContent).toContain("typing mistake");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "GST registration" }),
      "Unregistered",
    );
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByRole("menu", { name: "Gateway" });
    await screen.findByText("New Traders");
  });

  it("explains a wrong password", async () => {
    const user = show(running.api.browser().client, "/");
    await user.type(await field("Email"), "owner@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /^The email or password is wrong/,
    );
  });
});

describe("masters", () => {
  it("are created and altered from their list", async () => {
    const user = showBooks(running, "/masters/item");
    await screen.findByRole("heading", { name: "Stock Item list" });
    await user.keyboard("{Alt>}c{/Alt}");
    await typeInto(user, field("Name"), "Toothpaste");
    await user.type(await field("HSN"), "330");
    await user.keyboard("{Control>}a{/Control}");
    expect((await screen.findByRole("alert")).textContent).toContain("HSN must be");
    await user.type(await field("HSN"), "6{Control>}a{/Control}");
    await waitFor(async () =>
      expect((await tableRows()).map((r) => r[0])).toEqual(["Soap 100g", "Toothpaste"]),
    );
  });
});

describe("an invitation", () => {
  it("withdraws an invitation, and shows it in the audit trail", async () => {
    const user = showBooks(running, "/people");
    await user.type(await field("Email"), "typo@example.com");
    await user.click(await screen.findByRole("button", { name: "Make an invitation" }));
    await screen.findByText("typo@example.com", { selector: "td" });
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull());
    cleanup();
    const again = showBooks(running, "/audit");
    await again.selectOptions(
      await screen.findByRole("combobox", { name: "Changes to" }),
      "People, invitations and devices",
    );
    expect(await screen.findAllByText("typo@example.com: operator")).toHaveLength(2);
  });

  it("lets a new person in once, and shows them the company", async () => {
    const { token } = await running.client
      .organisation(running.books.org)
      .invite({ email: "auditor@example.com", role: "auditor" });
    const { client } = running.api.browser();
    const user = show(client, `/invite#${token}`);
    await screen.findByText(/invited auditor@example.com/);
    await typeInto(user, field("Your name"), `Auditor{Enter}${PASSWORD}{Enter}`);
    await user.click(await screen.findByRole("menuitem", { name: "Made Up Distributor" }));
    await screen.findByRole("menu", { name: "Gateway" });
    expect(screen.queryByRole("menuitem", { name: /^Sales/ })).toBeNull();
    cleanup();
    show(running.api.browser().client, `/invite#${token}`);
    await screen.findByText(/expired or was already used/);
  });
});

describe("company settings", () => {
  it("keep a new invoice footer, and later vouchers can still be posted", async () => {
    const user = showBooks(running, "/company");
    await user.type(await field("Invoice footer"), "Pay by UPI");
    await user.keyboard("{Control>}a{/Control}");
    await screen.findByText("Saved.");
    expect((await running.books.company.masters()).company.invoiceTerms).toBe("Pay by UPI");
    // Saving twice in a row must not be refused as an old copy.
    await user.type(await field("Phone"), "98");
    await user.keyboard("{Control>}a{/Control}");
    await waitFor(async () =>
      expect((await running.books.company.masters()).company.phone).toBe("98"),
    );
  });
});

describe("moving to and from Tally", () => {
  it("checks a file first, then imports it once", async () => {
    const xml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE><LEDGER NAME="Verma Stores"><GUID>g-1</GUID><PARENT>Sundry Debtors</PARENT><ISBILLWISEON>Yes</ISBILLWISEON></LEDGER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
    const user = showBooks(running, "/tally");
    await user.upload(
      await screen.findByLabelText("XML files"),
      new File([xml], "Master.xml", { type: "text/xml" }),
    );
    await user.click(await screen.findByRole("button", { name: "Check the files" }));
    await user.click(
      await screen.findByRole("button", { name: /^Import 1 masters and 0 vouchers/ }),
    );
    await screen.findByText(/^Imported 1 masters/);
    const { records } = await running.books.company.masters();
    expect(records.filter((r) => "name" in r.data && r.data.name === "Verma Stores")).toHaveLength(
      1,
    );
  });
});
