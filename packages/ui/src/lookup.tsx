/** Choosing a master by typing part of its name or alias. */
import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { FieldFrame, type FieldProps } from "./fields.tsx";
import { useShortcuts } from "./shortcuts.tsx";

export interface LookupOption {
  readonly id: string;
  readonly label: string;
  readonly alias?: string | undefined;
  /** Shown beside the name, such as the group or the balance. */
  readonly hint?: string | undefined;
}

const MOST_SHOWN = 50;

/**
 * Options that match every word typed, best first: names that start with the text, then names with
 * a word that starts with it, then the rest.
 */
export function searchOptions(
  options: readonly { readonly option: LookupOption; readonly text: string }[],
  typed: string,
): LookupOption[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return options.slice(0, MOST_SHOWN).map((o) => o.option);
  const whole = words.join(" ");
  const ranked: LookupOption[][] = [[], [], []];
  for (const { option, text } of options) {
    if (!words.every((w) => text.includes(w))) continue;
    const rank = text.startsWith(whole) ? 0 : text.includes(` ${words[0]}`) ? 1 : 2;
    ranked[rank]?.push(option);
    if ((ranked[0]?.length ?? 0) >= MOST_SHOWN) break;
  }
  return ranked.flat().slice(0, MOST_SHOWN);
}

export function Lookup(
  props: FieldProps & {
    readonly options: readonly LookupOption[];
    readonly value: string | undefined;
    readonly onChange: (id: string | undefined) => void;
    /** Alt+C, or Enter on "Create": make a missing master without leaving the form. */
    readonly onCreate?: ((typed: string) => void) | undefined;
  },
) {
  const { options, value, onChange, onCreate, disabled } = props;
  const [typed, setTyped] = useState<string>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const indexed = useMemo(
    () =>
      options.map((option) => ({
        option,
        text: ` ${option.label} ${option.alias ?? ""}`.toLowerCase().slice(1),
      })),
    [options],
  );
  const chosen = useMemo(() => options.find((o) => o.id === value), [options, value]);
  const found = useMemo(
    () => (open ? searchOptions(indexed, typed ?? "") : []),
    [open, indexed, typed],
  );
  const canCreate = onCreate !== undefined && typed !== undefined && typed.trim() !== "";
  const count = found.length + (canCreate ? 1 : 0);
  const unmatched = typed !== undefined && typed.trim() !== "" && !open;

  const close = () => {
    setOpen(false);
    setTyped(undefined);
    setActive(0);
  };
  const create = () => {
    onCreate?.((typed ?? "").trim());
    close();
  };
  const pick = (option: LookupOption) => {
    onChange(option.id);
    close();
  };
  useShortcuts(open && onCreate ? { "Alt+C": create } : {});

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (count > 0) setActive((active + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Enter" && open && !event.ctrlKey) {
      const option = found[active];
      // Enter without typing keeps the present choice and moves on.
      if (typed === undefined && active === 0) close();
      else if (typed?.trim() === "" && active === 0) {
        onChange(undefined);
        close();
      } else if (option) pick(option);
      else {
        event.preventDefault();
        if (canCreate) create();
      }
    }
  };

  return (
    <FieldFrame {...props} error={unmatched ? "Choose from the list" : props.error}>
      {(attributes) => (
        <div className="lookup">
          <input
            {...attributes}
            ref={input}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={`${attributes.id}-list`}
            aria-activedescendant={open && count > 0 ? `${attributes.id}-${active}` : undefined}
            value={typed ?? chosen?.label ?? ""}
            disabled={disabled}
            autoComplete="off"
            maxLength={200}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setTyped(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onBlur={() => {
              if (typed?.trim() === "") onChange(undefined);
              close();
            }}
            onKeyDown={onKeyDown}
          />
          {open && count > 0 ? (
            <div
              role="listbox"
              id={`${attributes.id}-list`}
              aria-label={props.label}
              className="lookup-list"
            >
              {found.map((option, i) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the input handles the keyboard
                <div
                  key={option.id}
                  id={`${attributes.id}-${i}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === active}
                  ref={
                    i === active ? (el) => el?.scrollIntoView?.({ block: "nearest" }) : undefined
                  }
                  // Keeps the focus in the input, so choosing with the mouse does not count as leaving.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(option)}
                >
                  <span>{option.label}</span>
                  {option.hint === undefined ? null : <small>{option.hint}</small>}
                </div>
              ))}
              {canCreate ? (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the input handles the keyboard
                <div
                  id={`${attributes.id}-${found.length}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={active === found.length}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={create}
                >
                  <span>Create "{typed?.trim()}"</span>
                  <kbd>Alt+C</kbd>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </FieldFrame>
  );
}
