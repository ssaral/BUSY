/** A form's contents, with a question before unsaved work is thrown away. */
import { useBlocker } from "@tanstack/react-router";
import { useCallback, useRef, useState } from "react";

export interface DraftState<T> {
  readonly draft: T;
  readonly change: (update: (draft: T) => T) => void;
  /** Starts again with something that needs no saving. */
  readonly reset: (draft: T) => void;
}

export function useDraft<T>(make: () => T): DraftState<T> {
  const [draft, setDraft] = useState(make);
  const unsaved = useRef(false);
  useBlocker({
    shouldBlockFn: () => unsaved.current && !window.confirm("Leave without saving?"),
    enableBeforeUnload: () => unsaved.current,
  });
  const change = useCallback((update: (draft: T) => T) => {
    unsaved.current = true;
    setDraft(update);
  }, []);
  const reset = useCallback((next: T) => {
    unsaved.current = false;
    setDraft(next);
  }, []);
  return { draft, change, reset };
}
