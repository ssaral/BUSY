/** One table for every list and report: on screen, in Excel and on paper. */
import {
  type DateOnly,
  formatDate,
  formatQuantity,
  formatRupees,
  type Paise,
  type Quantity,
} from "@distro/core";
import { observeElementRect, useVirtualizer } from "@tanstack/react-virtual";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

export type ColumnKind =
  | "text"
  | "date"
  | "quantity"
  /** Blank when zero. */
  | "amount"
  /** Written with Dr or Cr: positive is a debit. */
  | "balance"
  | "percent";
export interface Column {
  readonly title: string;
  readonly kind: ColumnKind;
}
/** Where Enter or a click on a row goes. */
export type Target =
  | { readonly document: string }
  | { readonly ledger: string }
  | { readonly item: string }
  | { readonly master: { readonly kind: string; readonly id: string } };
/** Money is in paise and quantities in thousandths, as everywhere else. */
export type Value = string | number | undefined;
export interface Row {
  readonly key: string;
  readonly cells: readonly Value[];
  /** How far the first cell is indented. */
  readonly level?: number;
  readonly strong?: boolean;
  readonly target?: Target;
}
export interface Table {
  readonly title: string;
  readonly columns: readonly Column[];
  readonly rows: readonly Row[];
  /** Totals kept in view at the bottom. */
  readonly totals?: readonly Row[];
}

/** A cell as people read it. */
export function display(kind: ColumnKind, value: Value): string {
  if (value === undefined || value === "") return "";
  if (kind === "text") return String(value);
  if (kind === "date") return formatDate(value as DateOnly);
  const amount = Number(value);
  if (kind === "quantity") return formatQuantity(amount as Quantity);
  if (kind === "percent") return `${(amount / 100).toFixed(2)}%`;
  if (amount === 0) return "";
  if (kind === "amount") return formatRupees(amount as Paise, { symbol: false });
  return `${formatRupees(Math.abs(amount) as Paise, { symbol: false })} ${amount > 0 ? "Dr" : "Cr"}`;
}

const isNumber = (kind: ColumnKind) => kind !== "text" && kind !== "date";
const ROW_HEIGHT = 28;

function Cells({ table, row }: { readonly table: Table; readonly row: Row }) {
  return table.columns.map((column, i) => (
    <td
      key={column.title}
      className={
        `${isNumber(column.kind) ? "amount" : ""} ${i === 0 ? `level-${row.level ?? 0}` : ""}`.trim() ||
        undefined
      }
    >
      {display(column.kind, row.cells[i])}
    </td>
  ));
}

/** Draws only the rows in view, so 100,000 of them scroll as smoothly as ten. */
export function DataTable(props: {
  readonly table: Table;
  readonly onOpen?: (target: Target) => void;
  /** Called when the last rows come into view. */
  readonly onEnd?: (() => void) | undefined;
  readonly empty?: string;
}) {
  const { table, onOpen, onEnd, empty = "Nothing to show" } = props;
  const box = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const rows = useVirtualizer({
    count: table.rows.length,
    getScrollElement: () => box.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    // Without a layout, as in tests, pretend there is a normal window.
    observeElementRect: (instance, report) =>
      observeElementRect(instance, (rect) =>
        report(rect.height > 0 ? rect : { width: 1000, height: 600 }),
      ),
    initialRect: { width: 1000, height: 600 },
  });
  const shown = rows.getVirtualItems();
  const first = shown[0];
  const last = shown.at(-1);
  const atEnd = last !== undefined && last.index >= table.rows.length - 1;
  useEffect(() => {
    if (atEnd) onEnd?.();
  }, [atEnd, onEnd]);
  // Keyboard first: a new report can be moved through at once.
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus();
  }, []);

  const open = (row: Row | undefined) => {
    if (row?.target) onOpen?.(row.target);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const size = table.rows.length;
    const moves: Record<string, number> = {
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      PageDown: active + 15,
      PageUp: active - 15,
      Home: 0,
      End: size - 1,
    };
    const move = moves[event.key];
    if (event.ctrlKey || event.altKey || size === 0) return;
    if (move !== undefined) {
      event.preventDefault();
      const next = Math.max(0, Math.min(size - 1, move));
      setActive(next);
      rows.scrollToIndex(next);
    } else if (event.key === "Enter") {
      event.preventDefault();
      open(table.rows[active]);
    }
  };

  if (table.rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <section
      ref={box}
      className="table-box"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys move through the rows
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={`${table.title}, use the arrow keys`}
    >
      <table aria-rowcount={table.rows.length}>
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c.title} scope="col" className={isNumber(c.kind) ? "amount" : undefined}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {first && first.start > 0 ? <tr style={{ height: first.start }} /> : null}
          {shown.map((v) => {
            const row = table.rows[v.index];
            if (!row) return null;
            const classes = [
              row.strong ? "strong" : "",
              v.index === active ? "active" : "",
              row.target ? "link" : "",
            ];
            return (
              <tr
                key={row.key}
                aria-rowindex={v.index + 1}
                aria-current={v.index === active ? "true" : undefined}
                className={classes.join(" ").trim() || undefined}
                onClick={() => {
                  setActive(v.index);
                  open(row);
                }}
              >
                <Cells table={table} row={row} />
              </tr>
            );
          })}
          {last && last.end < rows.getTotalSize() ? (
            <tr style={{ height: rows.getTotalSize() - last.end }} />
          ) : null}
        </tbody>
        {table.totals ? (
          <tfoot>
            {table.totals.map((row) => (
              <tr key={row.key} className="strong">
                <Cells table={table} row={row} />
              </tr>
            ))}
          </tfoot>
        ) : null}
      </table>
    </section>
  );
}
