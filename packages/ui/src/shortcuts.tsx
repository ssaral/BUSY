/** Keyboard shortcuts. The full map is in docs/ux/shortcuts.md. */
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

/** Such as `F8`, `Ctrl+F8`, `Alt+C` or `Escape`. */
export type Shortcut = string;
export type ShortcutMap = Readonly<Record<Shortcut, (() => void) | undefined>>;

/** The name of the keys held down, written the same way as in a shortcut map. */
export function shortcutOf(
  event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): Shortcut {
  // On some keyboards Alt changes the letter, so letters and digits are read from the key itself.
  const letter = /^(?:Key|Digit)(.)$/.exec(event.code)?.[1];
  const key = letter ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  const named = event.key.length > 1;
  return [
    event.ctrlKey || event.metaKey ? "Ctrl+" : "",
    event.altKey ? "Alt+" : "",
    event.shiftKey && (named || event.ctrlKey || event.altKey) ? "Shift+" : "",
    key,
  ].join("");
}

interface Layer {
  readonly depth: number;
  readonly map: () => ShortcutMap;
}
interface Layers {
  add(layer: Layer): () => void;
}
const ShortcutContext = createContext<Layers | null>(null);
/** How many dialogs deep a component is. */
const DepthContext = createContext(0);

/**
 * Listens for keys once for the whole app. The innermost dialog wins, then the newest layer, so a
 * dialog's Escape closes the dialog and not the screen behind it.
 */
export function ShortcutProvider({ children }: { readonly children: ReactNode }) {
  const layers = useRef<Layer[]>([]);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const pressed = shortcutOf(event);
      for (const layer of [...layers.current].reverse().sort((a, b) => b.depth - a.depth)) {
        const map = layer.map();
        const action = map[pressed];
        if (action) {
          event.preventDefault();
          action();
          return;
        }
        if (map["*"]) return;
      }
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
  const value = useMemo<Layers>(
    () => ({
      add(layer) {
        layers.current.push(layer);
        return () => {
          layers.current = layers.current.filter((l) => l !== layer);
        };
      },
    }),
    [],
  );
  return <ShortcutContext value={value}>{children}</ShortcutContext>;
}

/**
 * Turns shortcuts on while the component is shown. A `"*"` entry hides those of layers below.
 * `above` lifts them over the dialog the component is in.
 */
export function useShortcuts(map: ShortcutMap, above = 0): void {
  const depth = useContext(DepthContext) + above;
  const latest = useRef(map);
  useEffect(() => {
    latest.current = map;
  });
  const layers = useContext(ShortcutContext);
  useEffect(() => layers?.add({ depth, map: () => latest.current }), [layers, depth]);
}

/** Marks what is inside a dialog. The dialog's own layer is one above the screen, its contents two. */
export function ShortcutDepth({ children }: { readonly children: ReactNode }) {
  return <DepthContext value={useContext(DepthContext) + 2}>{children}</DepthContext>;
}

/** A button that also shows, and answers to, its shortcut. */
export function ActionButton(props: {
  readonly keys?: Shortcut;
  readonly onClick: () => void;
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly primary?: boolean;
}) {
  const { keys, onClick, children, disabled = false, primary = false } = props;
  useShortcuts(keys === undefined || disabled ? {} : { [keys]: onClick });
  return (
    <button
      type="button"
      className={primary ? "button primary" : "button"}
      onClick={onClick}
      disabled={disabled}
      aria-keyshortcuts={keys?.replace("Ctrl", "Control")}
    >
      {children}
      {keys === undefined ? null : <kbd>{keys}</kbd>}
    </button>
  );
}
