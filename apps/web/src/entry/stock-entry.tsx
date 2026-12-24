/** Entering stock journals (transfers and adjustments) and stock counts. */
import type { AnyDocument, DocumentInput, PostingResult } from "@distro/api";
import {
  type DateOnly,
  defaultGodown,
  type Quantity,
  type Rate,
  validateStockVoucher,
} from "@distro/core";
import {
  DateField,
  EntryForm,
  Lookup,
  QuantityField,
  RateField,
  SelectField,
  TextField,
} from "@distro/ui";
import { useState } from "react";
import { DOCUMENTS } from "../documents.ts";
import { explain, explainReason } from "../messages.ts";
import { Problems, SaveButtons } from "../parts.tsx";
import { entryDate, ids, useWorkspace, type Workspace } from "../workspace.tsx";
import { useDraft } from "./use-draft.ts";
import { type Altering, useSaving } from "./use-saving.tsx";

type StockType = "stockJournal" | "physicalStock";
type Action = "transfer" | "in" | "out" | "count";
interface StockRow {
  readonly lineId: string;
  readonly action: Action;
  readonly itemId?: string | undefined;
  readonly batchId?: string | undefined;
  readonly godownId?: string | undefined;
  readonly toGodownId?: string | undefined;
  readonly quantity?: Quantity | undefined;
  readonly rate?: Rate | undefined;
}
export interface StockDraft {
  readonly type: StockType;
  readonly date: DateOnly | undefined;
  readonly narration: string;
  readonly rows: readonly StockRow[];
}

const emptyRow = (type: StockType, w: Workspace, action?: Action): StockRow => ({
  lineId: ids.next(),
  action:
    action ??
    (type === "physicalStock" ? "count" : w.masters.godowns.size > 1 ? "transfer" : "out"),
  godownId: defaultGodown(w.masters.godowns)?.id,
});

export function stockDraftFrom(document: AnyDocument, w: Workspace): StockDraft | undefined {
  const base = { date: document.date, narration: document.narration ?? "" };
  if (document.type === "physicalStock") {
    const rows = document.counts.map(
      ({ lineId, itemId, batchId, godownId, counted }): StockRow => ({
        lineId,
        action: "count",
        itemId,
        batchId,
        godownId,
        quantity: counted,
      }),
    );
    return { ...base, type: document.type, rows: [...rows, emptyRow(document.type, w)] };
  }
  if (document.type !== "stockJournal") return undefined;
  const rows: StockRow[] = [
    ...document.transfers.map((t) => ({
      lineId: t.lineId,
      action: "transfer" as const,
      itemId: t.itemId,
      batchId: t.batchId,
      godownId: t.fromGodownId,
      toGodownId: t.toGodownId,
      quantity: t.quantity,
    })),
    ...document.adjustments.map((a) => ({
      lineId: a.lineId,
      action: a.direction,
      itemId: a.itemId,
      batchId: a.batchId,
      godownId: a.godownId,
      quantity: a.quantity,
      rate: a.rate,
    })),
  ];
  return { ...base, type: document.type, rows: [...rows, emptyRow(document.type, w)] };
}

export function prepareStock(
  draft: StockDraft,
  w: Workspace,
): { input?: DocumentInput; problems: string[] } {
  const rows = draft.rows.filter((r) => r.itemId !== undefined);
  const problems = rows.flatMap((r, i) =>
    r.quantity === undefined ? [`Line ${i + 1}: Enter a quantity.`] : [],
  );
  if (draft.date === undefined) problems.push("Enter the date.");
  if (rows.length === 0) problems.push("Enter at least one line.");
  if (problems.length > 0 || draft.date === undefined) return { problems };
  const header = {
    date: draft.date,
    ...(draft.narration.trim() === "" ? {} : { narration: draft.narration.trim() }),
  };
  const place = (r: StockRow) => ({
    lineId: r.lineId,
    itemId: r.itemId ?? "",
    ...(r.batchId === undefined ? {} : { batchId: r.batchId }),
  });
  const quantity = (r: StockRow) => r.quantity ?? (0 as Quantity);
  if (draft.type === "physicalStock") {
    const counts = rows.map((r) => ({
      ...place(r),
      godownId: r.godownId ?? "",
      counted: quantity(r),
    }));
    const checked = validateStockVoucher(
      { type: draft.type, ...header, counts: counts.map((c) => ({ ...c, booked: 0 as Quantity })) },
      w.masters,
    );
    if (!checked.ok) return { problems: checked.error.map(explainReason) };
    return { problems, input: { form: "stock", content: { type: draft.type, ...header, counts } } };
  }
  const content = {
    type: draft.type,
    ...header,
    transfers: rows
      .filter((r) => r.action === "transfer")
      .map((r) => ({
        ...place(r),
        fromGodownId: r.godownId ?? "",
        toGodownId: r.toGodownId ?? "",
        quantity: quantity(r),
      })),
    adjustments: rows
      .filter((r) => r.action !== "transfer")
      .map((r) => ({
        ...place(r),
        godownId: r.godownId ?? "",
        direction: r.action === "in" ? ("in" as const) : ("out" as const),
        quantity: quantity(r),
        ...(r.rate === undefined || r.action === "out" ? {} : { rate: r.rate }),
      })),
  };
  const checked = validateStockVoucher(content, w.masters);
  if (!checked.ok) return { problems: checked.error.map(explainReason) };
  return { problems, input: { form: "stock", content } };
}

export function StockEntry(props: {
  readonly type: StockType;
  readonly initial?: StockDraft | undefined;
  readonly altering?: Altering | undefined;
  readonly onSaved: (result: PostingResult) => void;
}) {
  const { type, initial, altering, onSaved } = props;
  const w = useWorkspace();
  const fresh = (date: DateOnly): StockDraft => ({
    type,
    date,
    narration: "",
    rows: [emptyRow(type, w)],
  });
  const { draft, change, reset } = useDraft(() => initial ?? fresh(entryDate(w)));
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [round, setRound] = useState(0);
  const counting = type === "physicalStock";
  const setRow = (lineId: string, next: Partial<StockRow>) =>
    change((d) => {
      const rows = d.rows.map((r) =>
        r.lineId === lineId
          ? { ...r, ...next, ...("itemId" in next ? { batchId: undefined } : {}) }
          : r,
      );
      const last = rows.at(-1);
      return {
        ...d,
        rows:
          last?.itemId === undefined
            ? rows
            : [
                ...rows,
                {
                  ...emptyRow(type, w, last.action),
                  godownId: last.godownId,
                  toGodownId: last.toGodownId,
                },
              ],
      };
    });
  const saving = useSaving(altering, (result) => {
    reset(fresh(result.document.date));
    setRound((n) => n + 1);
    onSaved(result);
  });
  const accept = () => {
    const prepared = prepareStock(draft, w);
    setProblems(prepared.problems);
    if (prepared.input)
      saving.mutate(prepared.input, { onError: (error) => setProblems(explain(error)) });
  };
  const receiving = draft.rows.some((r) => r.action === "in");
  return (
    <EntryForm key={round} label={DOCUMENTS[type].name} onAccept={accept} busy={saving.isPending}>
      <DateField
        label="Date"
        value={draft.date}
        onChange={(date) => change((d) => ({ ...d, date }))}
        today={w.today}
      />
      <table className="lines">
        <thead>
          <tr>
            {counting ? null : <th>What</th>}
            <th>Item</th>
            <th>Batch</th>
            <th>{counting ? "Godown" : "Godown (from)"}</th>
            {counting ? null : <th>To godown</th>}
            <th>{counting ? "Counted" : "Quantity"}</th>
            {receiving ? <th>Rate</th> : null}
          </tr>
        </thead>
        <tbody>
          {draft.rows.map((row, i) => {
            const item = w.masters.items.get(row.itemId ?? "");
            const at = (label: string) => `${label}, line ${i + 1}`;
            const batches = [...w.masters.batches.values()]
              .filter((b) => b.itemId === row.itemId)
              .map((b) => ({ id: b.id, label: b.number }));
            return (
              <tr key={row.lineId}>
                {counting ? null : (
                  <td>
                    <SelectField<Action>
                      bare
                      label={at("What")}
                      value={row.action}
                      onChange={(action) => setRow(row.lineId, { action })}
                      options={[
                        { value: "transfer", label: "Move" },
                        { value: "in", label: "Add" },
                        { value: "out", label: "Remove" },
                      ]}
                    />
                  </td>
                )}
                <td className="wide">
                  <Lookup
                    bare
                    label={at("Item")}
                    options={w.choices.items}
                    value={row.itemId}
                    onChange={(itemId) => setRow(row.lineId, { itemId })}
                  />
                </td>
                <td>
                  {item?.tracksBatches ? (
                    <Lookup
                      bare
                      label={at("Batch")}
                      options={batches}
                      value={row.batchId}
                      onChange={(batchId) => setRow(row.lineId, { batchId })}
                    />
                  ) : null}
                </td>
                <td>
                  {item ? (
                    <Lookup
                      bare
                      label={at("Godown")}
                      options={w.choices.godowns}
                      value={row.godownId}
                      onChange={(godownId) => setRow(row.lineId, { godownId })}
                    />
                  ) : null}
                </td>
                {counting ? null : (
                  <td>
                    {item && row.action === "transfer" ? (
                      <Lookup
                        bare
                        label={at("To godown")}
                        options={w.choices.godowns}
                        value={row.toGodownId}
                        onChange={(toGodownId) => setRow(row.lineId, { toGodownId })}
                      />
                    ) : null}
                  </td>
                )}
                <td>
                  {item ? (
                    <QuantityField
                      bare
                      label={at("Quantity")}
                      value={row.quantity}
                      onChange={(quantity) => setRow(row.lineId, { quantity })}
                    />
                  ) : null}
                </td>
                {receiving ? (
                  <td>
                    {item && row.action === "in" ? (
                      <RateField
                        bare
                        label={at("Rate")}
                        value={row.rate}
                        onChange={(rate) => setRow(row.lineId, { rate })}
                      />
                    ) : null}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      <TextField
        label="Narration"
        value={draft.narration}
        onChange={(narration) => change((d) => ({ ...d, narration }))}
        maxLength={2000}
      />
      {counting ? (
        <p className="hint">
          The difference from the books is worked out and corrected when you save.
        </p>
      ) : null}
      <Problems list={problems} />
      <SaveButtons onSave={accept} busy={saving.isPending} />
    </EntryForm>
  );
}
