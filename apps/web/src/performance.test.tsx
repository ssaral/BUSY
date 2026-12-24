import { ShortcutProvider } from "@distro/ui";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DataTable, type Table } from "./table.tsx";
import { field, lookup, showBooks, startBooks, typeInto } from "./testing.tsx";

afterEach(cleanup);
const median = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0;

describe("speed", () => {
  it("shows a 100,000 row report by drawing only what is on screen", () => {
    const table: Table = {
      title: "Many",
      columns: [
        { title: "Name", kind: "text" },
        { title: "Amount", kind: "amount" },
      ],
      rows: Array.from({ length: 100_000 }, (_, i) => ({
        key: String(i),
        cells: [`Party ${i}`, i as never],
      })),
    };
    const start = performance.now();
    render(
      <ShortcutProvider>
        <DataTable table={table} />
      </ShortcutProvider>,
    );
    expect(performance.now() - start).toBeLessThan(1000);
    expect(document.querySelectorAll("tbody tr").length).toBeLessThan(200);
    const box = document.querySelector(".table-box") as HTMLElement;
    const times = Array.from({ length: 21 }, () => {
      const before = performance.now();
      fireEvent.keyDown(box, { key: "ArrowDown" });
      return performance.now() - before;
    });
    expect(median(times)).toBeLessThan(100);
  });

  // The stage asks for under 100 ms from key to screen. A browser also paints, so half is allowed here.
  it("keeps up with typing in a 40 line invoice", async () => {
    const running = await startBooks();
    const user = showBooks(running, "/new/sales");
    await typeInto(user, field("Date"), "11-6-26{Enter}");
    await typeInto(user, lookup("Customer"), "sharma{Enter}");
    for (let i = 1; i <= 40; i++) {
      const item = screen.getByRole("combobox", { name: `Item, line ${i}` });
      act(() => item.focus());
      fireEvent.change(item, { target: { value: "soap" } });
      fireEvent.keyDown(item, { key: "Enter" });
    }
    const quantity = screen.getByRole("textbox", { name: "Quantity, line 20" });
    act(() => quantity.focus());
    const times = Array.from({ length: 21 }, (_, i) => {
      const before = performance.now();
      fireEvent.change(quantity, { target: { value: String(100 + i) } });
      return performance.now() - before;
    });
    expect(median(times)).toBeLessThan(50);
    cleanup();
    await running.api.close();
  }, 30_000);
});
