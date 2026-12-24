/** Tally-style entry: Enter moves to the next field, and Ctrl+A or Ctrl+Enter accepts. */
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useShortcuts } from "./shortcuts.tsx";

const FIELDS =
  "input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), button[data-stop]:not([disabled])";

/** Fields the user can move through, in order. */
export const fieldsIn = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FIELDS)].filter((el) => el.tabIndex >= 0);

export function focusField(field: HTMLElement | undefined): void {
  field?.focus();
  if (field instanceof HTMLInputElement && field.type !== "checkbox") field.select();
}

export function EntryForm(props: {
  readonly label: string;
  readonly onAccept: () => void;
  readonly children: ReactNode;
  readonly autoFocus?: boolean;
  readonly busy?: boolean;
}) {
  const { label, onAccept, children, autoFocus = true, busy = false } = props;
  const form = useRef<HTMLFormElement>(null);
  // Accepting waits for the field being left to report its value, so it needs the newest handler.
  const latest = useRef({ onAccept, busy });
  useEffect(() => {
    latest.current = { onAccept, busy };
  });
  const accept = () => {
    // Leaving a field makes it check what was typed.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setTimeout(() => {
      if (!latest.current.busy) latest.current.onAccept();
    });
  };
  useShortcuts({ "Ctrl+A": accept, "Ctrl+Enter": accept });

  useEffect(() => {
    if (autoFocus && form.current && !form.current.contains(document.activeElement))
      focusField(fieldsIn(form.current)[0]);
  }, [autoFocus]);

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (
      event.key !== "Enter" ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.defaultPrevented
    )
      return;
    const from = event.target;
    if (!(from instanceof HTMLElement) || !from.matches(FIELDS)) return;
    if (from instanceof HTMLTextAreaElement && event.shiftKey) return;
    if (from instanceof HTMLButtonElement) return;
    event.preventDefault();
    const step = event.shiftKey ? -1 : 1;
    // Wait for React to draw what this field just changed, such as a new line.
    setTimeout(() => {
      if (!form.current) return;
      const fields = fieldsIn(form.current);
      const next = fields[fields.indexOf(from) + step];
      if (next) focusField(next);
      else if (step === 1) accept();
    });
  };

  return (
    <form
      ref={form}
      aria-label={label}
      className="entry-form"
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        accept();
      }}
      noValidate
      autoComplete="off"
    >
      {children}
    </form>
  );
}
