import { dateOnly, paise } from "@distro/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ActionButton,
  DateField,
  Dialog,
  EntryForm,
  Lookup,
  Menu,
  MoneyField,
  ShortcutProvider,
  searchOptions,
  TextField,
} from "./index.ts";

afterEach(cleanup);
const box = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });

const parties = [
  { id: "1", label: "Sharma Stores", hint: "Sundry Debtors" },
  { id: "2", label: "New Sharma Traders" },
  { id: "3", label: "Gupta Kirana", alias: "GK01" },
];

function Entry(props: { onAccept?: (v: object) => void; onCreate?: (t: string) => void }) {
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [date, setDate] = useState<string | undefined>(dateOnly("2026-12-24"));
  const [party, setParty] = useState<string>();
  const [note, setNote] = useState("");
  return (
    <ShortcutProvider>
      <EntryForm label="Test" onAccept={() => props.onAccept?.({ amount, date, party, note })}>
        <DateField
          label="Date"
          value={date as never}
          onChange={setDate}
          today={dateOnly("2026-12-24")}
        />
        <Lookup
          label="Party"
          options={parties}
          value={party}
          onChange={setParty}
          onCreate={props.onCreate}
        />
        <MoneyField label="Amount" value={amount as never} onChange={setAmount} />
        <TextField label="Note" value={note} onChange={setNote} />
      </EntryForm>
    </ShortcutProvider>
  );
}

describe("entering a form without the mouse", () => {
  it("moves with Enter, understands short dates and accepts after the last field", async () => {
    const accept = vi.fn();
    render(<Entry onAccept={accept} />);
    const user = userEvent.setup();
    expect(document.activeElement).toBe(box("Date"));
    await user.keyboard("11-12{Enter}");
    expect(box("Date").value).toBe("11-12-2026");
    await user.keyboard("gup{Enter}125000.5{Enter}");
    expect(box("Amount").value).toBe("1,25,000.50");
    await user.keyboard("done{Enter}");
    await vi.waitFor(() => expect(accept).toHaveBeenCalledOnce());
    expect(accept).toHaveBeenCalledWith({
      amount: paise(12_500_050),
      date: "2026-12-11",
      party: "3",
      note: "done",
    });
  });

  it("goes back with Shift+Enter and accepts anywhere with Ctrl+A", async () => {
    const accept = vi.fn();
    render(<Entry onAccept={accept} />);
    const user = userEvent.setup();
    await user.keyboard("{Enter}{Shift>}{Enter}{/Shift}");
    await vi.waitFor(() => expect(document.activeElement).toBe(box("Date")));
    await user.keyboard("{Control>}a{/Control}");
    await vi.waitFor(() => expect(accept).toHaveBeenCalledOnce());
  });

  it("keeps and marks text that is not an amount", async () => {
    render(<Entry />);
    const user = userEvent.setup();
    await user.type(box("Amount"), "12x{Tab}");
    expect(box("Amount").value).toBe("12x");
    expect(box("Amount").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Not an amount")).toBeTruthy();
  });
});

describe("the lookup", () => {
  const indexed = parties.map((option) => ({
    option,
    text: `${option.label} ${option.alias ?? ""}`.toLowerCase(),
  }));
  it("finds by the start of any word and by alias, best first", () => {
    const find = (typed: string) => searchOptions(indexed, typed).map((o) => o.id);
    expect(find("sharma")).toEqual(["1", "2"]);
    expect(find("tra sha")).toEqual(["2"]);
    expect(find("gk")).toEqual(["3"]);
    expect(find("zzz")).toEqual([]);
  });

  it("offers to create what is missing", async () => {
    const create = vi.fn();
    render(<Entry onCreate={create} />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("combobox"), "Mehta Agency{Enter}");
    expect(create).toHaveBeenCalledWith("Mehta Agency");
  });

  it("does not keep a name that was not chosen", async () => {
    const accept = vi.fn();
    render(<Entry onAccept={accept} />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("combobox"), "sharma");
    await user.keyboard("{Escape}{Control>}a{/Control}");
    await vi.waitFor(() =>
      expect(accept).toHaveBeenCalledWith(expect.objectContaining({ party: undefined })),
    );
  });

  it("searches ten thousand names well inside a tenth of a second", () => {
    const many = Array.from({ length: 10_000 }, (_, i) => ({
      option: { id: String(i), label: `Party ${i}` },
      text: `party ${i}`,
    }));
    const start = performance.now();
    for (let i = 0; i < 20; i++) searchOptions(many, `99${i}`);
    expect((performance.now() - start) / 20).toBeLessThan(50);
  });
});

describe("shortcuts", () => {
  it("accept with what was typed last, on the screen and inside a dialog", async () => {
    const accept = vi.fn();
    const user = userEvent.setup();
    const { unmount } = render(<Entry onAccept={accept} />);
    await user.click(box("Amount"));
    await user.keyboard("12{Control>}a{/Control}");
    await waitFor(() =>
      expect(accept).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1200 })),
    );
    unmount();
    const inside = vi.fn();
    render(
      <ShortcutProvider>
        <Dialog title="Create" onClose={() => {}}>
          <EntryForm label="Inside" onAccept={inside}>
            <TextField label="Name" value="" onChange={() => {}} />
          </EntryForm>
        </Dialog>
      </ShortcutProvider>,
    );
    await user.keyboard("{Control>}a{/Control}");
    await waitFor(() => expect(inside).toHaveBeenCalledOnce());
  });

  it("belong to the dialog while one is open", async () => {
    const [behind, close] = [vi.fn(), vi.fn()];
    const screenAndDialog = (open: boolean) => (
      <ShortcutProvider>
        <ActionButton keys="F8" onClick={behind}>
          Sales
        </ActionButton>
        {open ? (
          <Dialog title="Sure?" onClose={close}>
            <TextField label="Reason" value="" onChange={() => {}} />
          </Dialog>
        ) : null}
      </ShortcutProvider>
    );
    const { rerender } = render(screenAndDialog(true));
    const user = userEvent.setup();
    expect(document.activeElement).toBe(box("Reason"));
    await user.keyboard("{F8}{Escape}");
    expect([behind, close].map((f) => f.mock.calls.length)).toEqual([0, 1]);
    rerender(screenAndDialog(false));
    await user.keyboard("{F8}");
    expect(behind).toHaveBeenCalledOnce();
  });
});

describe("the menu", () => {
  it("is driven by arrows, first letters and Enter", async () => {
    const choose = vi.fn();
    const items = ["Sales", "Purchase", "Stock Summary"].map((label) => ({ id: label, label }));
    render(<Menu label="Gateway" items={items} onChoose={choose} />);
    const user = userEvent.setup();
    await user.keyboard("{ArrowDown}{Enter}");
    await user.keyboard("st{Enter}");
    expect(choose.mock.calls.flat()).toEqual(["Purchase", "Stock Summary"]);
  });
});
