/** Entering receipts, payments, contras and journals. */
import type { PostingResult } from "@distro/api";
import {
  formatDate,
  formatRupees,
  type OutstandingBill,
  type Paise,
  type VoucherType,
} from "@distro/core";
import { DateField, EntryForm, Lookup, MoneyField, SelectField, TextField } from "@distro/ui";
import { useQueries } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { DOCUMENTS } from "../documents.ts";
import { MasterDialog, type MasterRequest } from "../masters/master-dialog.tsx";
import { explain } from "../messages.ts";
import { Problems, SaveButtons } from "../parts.tsx";
import { entryDate, ledgersUnder, nameOf, useWorkspace } from "../workspace.tsx";
import {
  billsFor,
  changeMoneyRow,
  emptyMoneyDraft,
  type MoneyDraft,
  type MoneyRow,
  prepareMoney,
  type Settling,
  settlesBills,
} from "./money-draft.ts";
import { useDraft } from "./use-draft.ts";
import { type Altering, useSaving } from "./use-saving.tsx";

/** How one line settles the party's bills. */
function Bills(props: {
  readonly row: MoneyRow;
  readonly number: number;
  readonly open: readonly OutstandingBill[];
  readonly onChange: (settling: Settling) => void;
}) {
  const { row, number, open, onChange } = props;
  const { settling } = row;
  const settles = open.filter((b) => (row.side === "Cr" ? b.pending > 0 : b.pending < 0));
  const starts: Record<Settling["how"], Settling> = {
    oldest: { how: "oldest" },
    onAccount: { how: "onAccount" },
    newBill: { how: "newBill", ref: "" },
    chosen: { how: "chosen", amounts: {} },
    kept: { how: "kept", bills: settling.how === "kept" ? settling.bills : [] },
  };
  return (
    <tr className="bills">
      <td colSpan={3}>
        <SelectField
          label={`Settles, line ${number}`}
          value={settling.how}
          onChange={(how) => onChange(starts[how])}
          options={[
            ...(settling.how === "kept"
              ? [{ value: "kept" as const, label: "The same bills as before" }]
              : []),
            { value: "oldest", label: "Oldest bills first" },
            { value: "chosen", label: "Bills I choose" },
            { value: "onAccount", label: "On account" },
            { value: "newBill", label: "A new bill" },
          ]}
        />
        {settling.how === "newBill" ? (
          <TextField
            label="Bill name"
            value={settling.ref}
            onChange={(ref) => onChange({ how: "newBill", ref })}
            maxLength={60}
          />
        ) : null}
        {settling.how === "chosen" ? (
          settles.map((b) => (
            <MoneyField
              key={b.ref}
              label={b.ref}
              hint={`${formatDate(b.date)}, ${formatRupees(Math.abs(b.pending) as Paise)} pending`}
              value={settling.amounts[b.ref]}
              onChange={(amount) =>
                onChange({ how: "chosen", amounts: { ...settling.amounts, [b.ref]: amount } })
              }
            />
          ))
        ) : (
          <p className="hint">
            {billsFor(row, open)
              .map(
                (b) => `${b.kind === "onAccount" ? "On account" : b.ref} ${formatRupees(b.amount)}`,
              )
              .join(", ")}
          </p>
        )}
      </td>
    </tr>
  );
}

const ACCOUNT_LABELS: Partial<Record<VoucherType, string>> = {
  receipt: "Received in",
  payment: "Paid from",
  contra: "From",
};

export function MoneyEntry(props: {
  readonly type: VoucherType;
  readonly initial?: MoneyDraft | undefined;
  readonly altering?: Altering | undefined;
  readonly onSaved: (result: PostingResult) => void;
}) {
  const { type, initial, altering, onSaved } = props;
  const w = useWorkspace();
  const money = useMemo(() => ledgersUnder(w, "cashInHand", "bankAccounts", "bankOd"), [w]);
  const start = entryDate(w);
  const { draft, change, reset } = useDraft(
    () => initial ?? emptyMoneyDraft(type, start, money[0]?.id),
  );
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [creating, setCreating] = useState<MasterRequest>();
  const [round, setRound] = useState(0);
  const set = (next: Partial<MoneyDraft>) => change((d) => ({ ...d, ...next }));
  const setRow = (key: string, next: Partial<MoneyRow>) =>
    change((d) => changeMoneyRow(d, key, next));

  const billWise = [
    ...new Set(
      draft.rows.flatMap((r) => (settlesBills(w.masters, r.ledgerId) ? [r.ledgerId ?? ""] : [])),
    ),
  ];
  // While altering, the bills are shown as they were before this voucher settled them.
  const except = altering ? { exceptId: altering.document.id } : {};
  const lists = useQueries({
    queries: billWise.map((ledgerId) => ({
      queryKey: ["figures", "bills", ledgerId, draft.date, except],
      enabled: draft.date !== undefined,
      queryFn: async () =>
        (
          await w.api.report("outstanding", {
            from: draft.date ?? start,
            to: draft.date ?? start,
            ledgerId,
            ...except,
          })
        )[0]?.bills ?? [],
    })),
  });
  const loading = lists.some((l) => l.isPending && draft.date !== undefined);
  const openBills = new Map(billWise.map((id, i) => [id, lists[i]?.data ?? []]));
  const prepared = prepareMoney(draft, w.masters, openBills);

  const saving = useSaving(altering, (result) => {
    reset(emptyMoneyDraft(type, result.document.date, draft.accountId));
    setRound((n) => n + 1);
    onSaved(result);
  });
  const accept = () => {
    if (loading) {
      setProblems(["The party's bills are still loading. Try again in a moment."]);
      return;
    }
    setProblems(prepared.problems);
    if (prepared.input)
      saving.mutate(prepared.input, { onError: (error) => setProblems(explain(error)) });
  };
  const others = useMemo(() => {
    if (type === "contra") return money;
    const cash = new Set(money.map((m) => m.id));
    return draft.doubleEntry && type !== "journal"
      ? w.choices.ledgers
      : w.choices.ledgers.filter((l) => !cash.has(l.id));
  }, [type, money, w, draft.doubleEntry]);

  return (
    <>
      <EntryForm key={round} label={DOCUMENTS[type].name} onAccept={accept} busy={saving.isPending}>
        <DateField
          label="Date"
          value={draft.date}
          onChange={(date) => set({ date })}
          today={w.today}
        />
        {draft.doubleEntry ? null : (
          <Lookup
            label={ACCOUNT_LABELS[type] ?? "Account"}
            options={money}
            value={draft.accountId}
            onChange={(accountId) => set({ accountId })}
          />
        )}
        <table className="lines">
          <thead>
            <tr>
              {draft.doubleEntry ? <th>Side</th> : null}
              <th>{type === "contra" ? "To" : "Ledger"}</th>
              <th className="amount">Amount</th>
            </tr>
          </thead>
          {draft.rows.map((row, i) => (
            <tbody key={row.key}>
              <tr>
                {draft.doubleEntry ? (
                  <td>
                    <SelectField
                      bare
                      label={`Side, line ${i + 1}`}
                      value={row.side}
                      onChange={(side) => setRow(row.key, { side })}
                      options={[
                        { value: "Dr", label: "Dr" },
                        { value: "Cr", label: "Cr" },
                      ]}
                    />
                  </td>
                ) : null}
                <td className="wide">
                  <Lookup
                    bare
                    label={`Ledger, line ${i + 1}`}
                    options={others}
                    value={row.ledgerId}
                    onChange={(ledgerId) => setRow(row.key, { ledgerId })}
                    onCreate={
                      w.may.editMasters.includes("ledger")
                        ? (name) =>
                            setCreating({
                              kind: "ledger",
                              name,
                              onSaved: (ledgerId) => setRow(row.key, { ledgerId }),
                            })
                        : undefined
                    }
                  />
                </td>
                <td>
                  {row.ledgerId === undefined && !draft.doubleEntry ? null : (
                    <MoneyField
                      bare
                      label={`Amount, line ${i + 1}`}
                      value={row.amount}
                      onChange={(amount) => setRow(row.key, { amount })}
                    />
                  )}
                </td>
              </tr>
              {billWise.includes(row.ledgerId ?? "") && row.amount ? (
                <Bills
                  row={row}
                  number={i + 1}
                  open={openBills.get(row.ledgerId ?? "") ?? []}
                  onChange={(settling) => setRow(row.key, { settling })}
                />
              ) : null}
            </tbody>
          ))}
        </table>
        <TextField
          label="Reference"
          value={draft.reference}
          onChange={(reference) => set({ reference })}
          maxLength={60}
          hint={type === "journal" ? undefined : "Such as a cheque or UPI number"}
        />
        <TextField
          label="Narration"
          value={draft.narration}
          onChange={(narration) => set({ narration })}
          maxLength={2000}
        />
        <dl className="totals" aria-live="polite" aria-label="Totals">
          {draft.doubleEntry ? (
            <>
              <div>
                <dt>Debit</dt>
                <dd>{formatRupees(prepared.debit)}</dd>
              </div>
              <div>
                <dt>Credit</dt>
                <dd>{formatRupees(prepared.credit)}</dd>
              </div>
            </>
          ) : (
            <div className="strong">
              <dt>{nameOf(w.masters.ledgers, draft.accountId) || "Total"}</dt>
              <dd>{formatRupees(prepared.debit)}</dd>
            </div>
          )}
        </dl>
        <Problems list={problems} />
        <SaveButtons onSave={accept} busy={saving.isPending} />
      </EntryForm>
      {creating ? <MasterDialog request={creating} onClose={() => setCreating(undefined)} /> : null}
    </>
  );
}
