/** The whole app in a test: real screens, real client, real API and a real database, no network. */
import type { Client } from "@distro/api";
import {
  openBooks,
  PASSWORD,
  type SampleBooks,
  startTestApi,
  type TestApi,
} from "@distro/api/testing";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { App } from "./app.tsx";

export { PASSWORD, startTestApi, type TestApi };

export interface Running {
  readonly api: TestApi;
  readonly client: Client;
  readonly books: SampleBooks;
}

/** A company with a customer, a supplier and one item, and its owner signed in. */
export async function startBooks(email = "owner@example.com"): Promise<Running> {
  const api = await startTestApi();
  const { client } = api.browser();
  return { api, client, books: await openBooks(client, email) };
}

export function show(client: Client, path: string): UserEvent {
  render(<App client={client} history={createMemoryHistory({ initialEntries: [path] })} />);
  return userEvent.setup();
}
export const showBooks = ({ client, books }: Running, path = ""): UserEvent =>
  show(client, `/${books.org}/${books.companyId}${path}`);

export const field = (name: string | RegExp) =>
  screen.findByRole<HTMLInputElement>("textbox", { name });
export const lookup = (name: string | RegExp) =>
  screen.findByRole<HTMLInputElement>("combobox", { name });
export const totals = async () =>
  within(await screen.findByLabelText("Totals")).getByText("Total").nextSibling?.textContent;
/** Presses keys once the field has the focus, as a person would. */
export async function typeInto(
  user: UserEvent,
  target: Promise<HTMLElement>,
  keys: string,
): Promise<void> {
  const element = await target;
  await waitFor(() => {
    if (document.activeElement !== element)
      throw new Error(
        `The focus is on ${document.activeElement?.outerHTML.slice(0, 200)}, not ${element.outerHTML.slice(0, 200)}`,
      );
  });
  await user.keyboard(keys);
}
/** The texts in each row of the first table. */
export const tableRows = async (): Promise<string[][]> => {
  const table = await screen.findByRole("table");
  return [...table.querySelectorAll("tbody tr, tfoot tr")].map((row) =>
    [...row.querySelectorAll("td")].map((c) => c.textContent ?? ""),
  );
};
