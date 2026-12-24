/** Small pieces used on many screens. */
import { ActionButton, Notice } from "@distro/ui";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { explain } from "./messages.ts";
import type { Target } from "./table.tsx";

export function Problems({ list }: { readonly list: readonly string[] }) {
  if (list.length === 0) return null;
  return (
    <Notice kind="problem">
      <ul>
        {list.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </Notice>
  );
}

/** Shows a request that is loading or failed, or its result. */
export function Loaded<T>(props: {
  readonly query: {
    readonly data: T | undefined;
    readonly error: unknown;
    readonly isPending: boolean;
  };
  readonly children: (data: T) => ReactNode;
}) {
  const { data, error } = props.query;
  if (error) return <Problems list={explain(error)} />;
  if (data === undefined) return <p className="empty">Loading…</p>;
  return props.children(data);
}

export function Screen(props: {
  readonly title: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  const { title, actions, children } = props;
  return (
    <main className="screen">
      <h1>{title}</h1>
      {actions === undefined ? null : <div className="actions">{actions}</div>}
      {children}
    </main>
  );
}

/** Moving between the screens of the open company. */
export function useGo() {
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { org?: string; company?: string };
  const base = `/${params.org}/${params.company}`;
  const to = (path: string, search: Readonly<Record<string, string>> = {}) =>
    navigate({ to: `${base}${path}`, search } as never);
  return {
    to,
    document: (id: string) => to(`/document/${id}`),
    open(target: Target) {
      if ("document" in target) return to(`/document/${target.document}`);
      if ("ledger" in target) return to("/report/ledger", { ledger: target.ledger });
      if ("item" in target) return to("/day-book", { item: target.item });
      return to(`/masters/${target.master.kind}`, { open: target.master.id });
    },
  };
}

export function SaveButtons(props: { readonly onSave: () => void; readonly busy: boolean }) {
  return (
    <div className="actions">
      <ActionButton primary onClick={props.onSave} disabled={props.busy}>
        {props.busy ? "Saving…" : "Save"} <kbd>Ctrl+A</kbd>
      </ActionButton>
    </div>
  );
}
