/** Dialogs, messages and menus. */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { fieldsIn, focusField } from "./entry-form.tsx";
import { ShortcutDepth, useShortcuts } from "./shortcuts.tsx";

/** A window over the screen. Escape closes it, and the focus returns to where it was. */
export function Dialog(props: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { title, onClose, children } = props;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // Hides the screen's own shortcuts, so F8 in a dialog does not leave it.
  useShortcuts({ Escape: onClose, "*": () => {} }, 1);
  useEffect(() => {
    const before = document.activeElement;
    const { current } = box;
    if (current && !current.contains(document.activeElement))
      focusField(fieldsIn(current)[0] ?? current);
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  return (
    <div className="overlay">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className="dialog"
        onKeyDown={(event) => {
          if (event.key !== "Tab" || !box.current) return;
          const stops = [
            ...box.current.querySelectorAll<HTMLElement>(
              "input, select, textarea, button, a[href]",
            ),
          ].filter((el) => !el.hasAttribute("disabled") && el.tabIndex >= 0);
          const edge = event.shiftKey ? stops[0] : stops.at(-1);
          if (document.activeElement !== edge) return;
          event.preventDefault();
          (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        }}
      >
        <h2 id={id}>{title}</h2>
        <ShortcutDepth>{children}</ShortcutDepth>
      </div>
    </div>
  );
}

/** Tells the user what happened. Problems interrupt screen readers; news waits. */
export function Notice(props: {
  readonly kind: "problem" | "warning" | "done";
  readonly children: ReactNode;
}) {
  return (
    <div role={props.kind === "problem" ? "alert" : "status"} className={`notice ${props.kind}`}>
      {props.children}
    </div>
  );
}

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly section?: string;
  readonly keys?: string;
}

/** A list to move through with the arrow keys, or by typing the first letters. */
export function Menu(props: {
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly onChoose: (id: string) => void;
}) {
  const { label, items, onChoose } = props;
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const go = (index: number) => {
    setActive(index);
    list.current?.querySelectorAll<HTMLElement>("[role=menuitem]")[index]?.focus();
  };
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, []);
  return (
    <div
      ref={list}
      role="menu"
      aria-label={label}
      className="menu"
      onKeyDown={(event) => {
        if (event.ctrlKey || event.altKey || event.metaKey || items.length === 0) return;
        const moves: Record<string, number> = {
          ArrowDown: (active + 1) % items.length,
          ArrowUp: (active + items.length - 1) % items.length,
          Home: 0,
          End: items.length - 1,
        };
        const move = moves[event.key];
        if (move !== undefined) {
          event.preventDefault();
          go(move);
        } else if (event.key.length === 1 && event.key !== " ") {
          const now = event.timeStamp;
          const text =
            (now - typed.current.at < 800 ? typed.current.text : "") + event.key.toLowerCase();
          typed.current = { text, at: now };
          const start = text.length === 1 ? active + 1 : active;
          const order = items.map((_, i) => (start + i) % items.length);
          const match = order.find((i) => items[i]?.label.toLowerCase().startsWith(text));
          if (match !== undefined) go(match);
        }
      }}
    >
      {items.map((item, i) => (
        <div key={item.id} role="none">
          {item.section !== undefined && item.section !== items[i - 1]?.section ? (
            <h3 role="presentation">{item.section}</h3>
          ) : null}
          <button
            type="button"
            role="menuitem"
            tabIndex={i === active ? 0 : -1}
            onFocus={() => setActive(i)}
            onClick={() => onChoose(item.id)}
          >
            <span>{item.label}</span>
            {item.keys === undefined ? null : <kbd>{item.keys}</kbd>}
          </button>
        </div>
      ))}
    </div>
  );
}
