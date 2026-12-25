/** Entering sales, purchases, returns, notes and orders. */
import type { PostingResult } from "@distro/api";
import {
  daysToExpiry,
  formatDate,
  formatRupees,
  GST_STATES,
  lineValue,
  type Quantity,
  type StockItem,
} from "@distro/core";
import {
  ActionButton,
  CheckField,
  DateField,
  EntryForm,
  Lookup,
  type LookupOption,
  MoneyField,
  PercentField,
  QuantityField,
  RateField,
  SelectField,
  TextField,
} from "@distro/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { DOCUMENTS } from "../documents.ts";
import { MasterDialog, type MasterRequest } from "../masters/master-dialog.tsx";
import { explain } from "../messages.ts";
import { Problems, SaveButtons } from "../parts.tsx";
import {
  entryDate,
  firstLedgerUnder,
  ledgersUnder,
  useWorkspace,
  type Workspace,
} from "../workspace.tsx";
import {
  changeRow,
  emptyCharge,
  emptyItemDraft,
  emptyRow,
  type ItemDocumentType,
  type ItemDraft,
  type ItemRow,
  isNoteType,
  isOrderType,
  isSelling,
  prepareItems,
  taxLabel,
  unitsOf,
} from "./item-draft.ts";
import { useDraft } from "./use-draft.ts";
import { type Altering, useSaving } from "./use-saving.tsx";

type Ask = (request: MasterRequest) => void;
type Change = (update: (draft: ItemDraft) => ItemDraft) => void;

const batchOptions = (item: StockItem | undefined, w: Workspace): LookupOption[] =>
  [...w.masters.batches.values()]
    .filter((b) => b.itemId === item?.id)
    .map((b) => {
      const left = daysToExpiry(b, w.today);
      return {
        id: b.id,
        label: b.number,
        hint:
          b.expiresOn &&
          (left !== undefined && left < 0 ? "Expired" : `Expires ${formatDate(b.expiresOn)}`),
      };
    });

function Line(props: {
  readonly draft: ItemDraft;
  readonly row: ItemRow;
  readonly number: number;
  readonly change: Change;
  readonly ask: Ask;
}) {
  const { draft, row, number, change, ask } = props;
  const w = useWorkspace();
  const item = w.masters.items.get(row.itemId ?? "");
  const set = (next: Partial<ItemRow>) => change((d) => changeRow(d, row.lineId, next, w.masters));
  const units = unitsOf(item).map((id) => ({
    value: id,
    label: w.masters.units.get(id)?.name ?? "",
  }));
  const complete = row.quantity !== undefined && row.rate !== undefined;
  const at = (label: string) => `${label}, line ${number}`;
  return (
    <tr>
      <td className="wide">
        <Lookup
          bare
          label={at("Item")}
          options={w.choices.items}
          value={row.itemId}
          onChange={(itemId) => set({ itemId })}
          onCreate={
            w.may.editMasters.includes("item")
              ? (name) => ask({ kind: "item", name, onSaved: (itemId) => set({ itemId }) })
              : undefined
          }
        />
      </td>
      {item ? (
        <>
          <td>
            <QuantityField
              bare
              label={at("Quantity")}
              value={row.quantity}
              onChange={(quantity) => set({ quantity })}
            />
          </td>
          <td>
            {units.length > 1 ? (
              <SelectField
                bare
                label={at("Unit")}
                value={row.unitId ?? ""}
                onChange={(unitId) => set({ unitId, ownPrice: false, rate: undefined })}
                options={units}
              />
            ) : (
              units[0]?.label
            )}
          </td>
          <td>
            <RateField
              bare
              label={at("Rate")}
              value={row.rate}
              onChange={(rate) => set({ rate })}
            />
          </td>
          <td>
            <PercentField
              bare
              label={at("Discount %")}
              value={row.discountBp}
              onChange={(discountBp) => set({ discountBp })}
            />
          </td>
          {w.masters.godowns.size > 1 && !isOrderType(draft.type) ? (
            <td>
              <Lookup
                bare
                label={at("Godown")}
                options={w.choices.godowns}
                value={row.godownId}
                onChange={(godownId) => set({ godownId })}
              />
            </td>
          ) : null}
          {isOrderType(draft.type) ? null : (
            <td>
              {item.tracksBatches ? (
                <Lookup
                  bare
                  label={at("Batch")}
                  options={batchOptions(item, w)}
                  value={row.batchId}
                  onChange={(batchId) => set({ batchId })}
                  onCreate={
                    w.may.editMasters.includes("batch")
                      ? (name) =>
                          ask({
                            kind: "batch",
                            name,
                            preset: { itemId: item.id },
                            onSaved: (batchId) => set({ batchId }),
                          })
                      : undefined
                  }
                />
              ) : null}
            </td>
          )}
          <td>{taxLabel(row, draft.date, w.masters)}</td>
          <td className="amount">
            {complete
              ? formatRupees(
                  lineValue({
                    quantity: row.quantity as Quantity,
                    rate: row.rate as never,
                    ...(row.discountBp ? { discountBp: row.discountBp } : {}),
                  }),
                  { symbol: false },
                )
              : ""}
          </td>
        </>
      ) : (
        <td colSpan={8} />
      )}
    </tr>
  );
}

/** Orders and notes of this party that still have goods to supply or bill. */
function Sources({ draft, change }: { readonly draft: ItemDraft; readonly change: Change }) {
  const { api, may } = useWorkspace();
  const { type, partyLedgerId, date } = draft;
  const wanted = {
    sales: ["deliveryNote", "salesOrder"],
    deliveryNote: ["salesOrder"],
    purchase: ["receiptNote", "purchaseOrder"],
    receiptNote: ["purchaseOrder"],
  } as const;
  const types = type in wanted ? wanted[type as keyof typeof wanted] : [];
  const found = useQuery({
    queryKey: ["figures", "unbilled", types, partyLedgerId, date],
    enabled:
      types.length > 0 &&
      partyLedgerId !== undefined &&
      date !== undefined &&
      may.reports.includes("unbilled"),
    queryFn: async () => {
      if (!partyLedgerId || !date) return [];
      const lists = await Promise.all(
        types.map((t) =>
          api.report("unbilled", { from: date, to: date, ledgerId: partyLedgerId, type: t }),
        ),
      );
      return lists.flat();
    },
  });
  const used = new Set(draft.rows.flatMap((r) => (r.source ? [r.source.documentId] : [])));
  const open = (found.data ?? []).filter((s) => !used.has(s.documentId));
  if (open.length === 0) return null;
  return (
    <section className="actions" aria-label="Bring in pending goods">
      <span>Pending for this party:</span>
      {open.slice(0, 8).map((source, i) => (
        <ActionButton
          key={source.documentId}
          {...(i === 0 ? { keys: "Alt+O" } : {})}
          onClick={() =>
            change((d) => ({
              ...d,
              rows: [
                ...d.rows.filter((r) => r.itemId !== undefined),
                ...source.lines.map((l) => ({ ...l, ownPrice: true })),
                emptyRow(),
              ],
            }))
          }
        >
          {source.number} of {formatDate(source.date)}
        </ActionButton>
      ))}
    </section>
  );
}

function Totals({ draft, w }: { readonly draft: ItemDraft; readonly w: Workspace }) {
  const { invoice, goods } = useMemo(() => prepareItems(draft, w.masters), [draft, w.masters]);
  const tax = invoice?.gst.charged;
  const rows: [string, number][] =
    invoice && tax
      ? [
          ["Taxable value", invoice.gst.taxableValue],
          ["CGST", tax.cgst],
          ["SGST", tax.sgst],
          ["IGST", tax.igst],
          ["Cess", tax.cess],
          ["Round off", invoice.roundOff],
        ]
      : [];
  return (
    <dl className="totals" aria-live="polite" aria-label="Totals">
      {rows
        .filter(([, value]) => value !== 0)
        .map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{formatRupees(value as never)}</dd>
          </div>
        ))}
      <div className="strong">
        <dt>Total</dt>
        <dd>{formatRupees(invoice?.total ?? goods)}</dd>
      </div>
    </dl>
  );
}

export function ItemEntry(props: {
  readonly type: ItemDocumentType;
  readonly initial?: ItemDraft | undefined;
  readonly altering?: Altering | undefined;
  readonly onSaved: (result: PostingResult) => void;
}) {
  const { type, initial, altering, onSaved } = props;
  const w = useWorkspace();
  const selling = isSelling(type);
  const trades = !isOrderType(type) && !isNoteType(type);
  const start = entryDate(w);
  const trading = selling ? "salesAccounts" : "purchaseAccounts";
  const fresh = (date = start) => emptyItemDraft(type, date, firstLedgerUnder(w, trading)?.id);
  const { draft, change, reset } = useDraft(() => initial ?? fresh());
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [more, setMore] = useState(
    () =>
      initial !== undefined &&
      (initial.charges.length > 0 ||
        initial.reverseCharge ||
        initial.deliveredToThirdParty ||
        initial.deliveryAddress !== "" ||
        initial.deliveryStateCode !== ""),
  );
  const [creating, setCreating] = useState<MasterRequest>();
  // A new form each time one is saved, so nothing of the last voucher stays behind.
  const [round, setRound] = useState(0);
  const set = (next: Partial<ItemDraft>) => change((d) => ({ ...d, ...next }));
  const saving = useSaving(altering, (result) => {
    reset(fresh(result.document.date));
    setMore(false);
    setRound((n) => n + 1);
    onSaved(result);
  });
  const accept = () => {
    const prepared = prepareItems(draft, w.masters);
    setProblems(prepared.problems);
    if (prepared.input)
      saving.mutate(prepared.input, { onError: (error) => setProblems(explain(error)) });
  };
  const parties = useMemo(
    () =>
      ledgersUnder(
        w,
        "sundryDebtors",
        "sundryCreditors",
        ...(trades ? (["cashInHand", "bankAccounts"] as const) : []),
      ),
    [w, trades],
  );
  const chargeLedgers = useMemo(
    () => ledgersUnder(w, "directExpenses", "directIncomes", "indirectExpenses", "indirectIncomes"),
    [w],
  );
  const refLabel =
    type === "purchase"
      ? "Supplier's bill number"
      : type === "creditNote"
        ? "Our invoice number"
        : type === "debitNote"
          ? "Supplier's invoice number"
          : "Reference";
  const showGodown = w.masters.godowns.size > 1 && !isOrderType(type);

  return (
    <>
      <EntryForm key={round} label={DOCUMENTS[type].name} onAccept={accept} busy={saving.isPending}>
        <div className="columns">
          <DateField
            label="Date"
            value={draft.date}
            onChange={(date) => set({ date })}
            today={w.today}
          />
          <Lookup
            label={selling ? "Customer" : "Supplier"}
            options={parties}
            value={draft.partyLedgerId}
            onChange={(partyLedgerId) => set({ partyLedgerId })}
            onCreate={
              w.may.editMasters.includes("ledger")
                ? (name) => {
                    const group = [...w.masters.tree.byId.values()].find(
                      (g) => g.predefined === (selling ? "sundryDebtors" : "sundryCreditors"),
                    );
                    const { stateCode, features } = w.masters.company;
                    const preset = {
                      groupId: group?.id,
                      billWise: features.billWise,
                      party: { registrationType: "regular", stateCode },
                    };
                    setCreating({
                      kind: "ledger",
                      name,
                      preset,
                      onSaved: (partyLedgerId) => set({ partyLedgerId }),
                    });
                  }
                : undefined
            }
          />
          <TextField
            label={refLabel}
            value={draft.reference}
            onChange={(reference) => set({ reference })}
            maxLength={60}
          />
          {trades && type !== "sales" ? (
            <DateField
              label={type === "purchase" ? "Supplier's bill date" : "Invoice date"}
              value={draft.referenceDate}
              onChange={(referenceDate) => set({ referenceDate })}
              today={w.today}
            />
          ) : null}
          {isOrderType(type) ? (
            <DateField
              label="Due on"
              value={draft.dueDate}
              onChange={(dueDate) => set({ dueDate })}
              today={w.today}
            />
          ) : null}
        </div>
        <Sources draft={draft} change={change} />
        <table className="lines">
          <thead>
            <tr>
              <th>Item</th>
              <th>Quantity</th>
              <th>Unit</th>
              <th>Rate</th>
              <th>Disc %</th>
              {showGodown ? <th>Godown</th> : null}
              {isOrderType(type) ? null : <th>Batch</th>}
              <th>GST</th>
              <th className="amount">Amount</th>
            </tr>
          </thead>
          <tbody>
            {draft.rows.map((row, i) => (
              <Line
                key={row.lineId}
                draft={draft}
                row={row}
                number={i + 1}
                change={change}
                ask={setCreating}
              />
            ))}
          </tbody>
        </table>
        {more && trades ? (
          <fieldset>
            <legend>Charges and GST details</legend>
            <Lookup
              label={selling ? "Sales ledger" : "Purchase ledger"}
              options={ledgersUnder(w, trading)}
              value={draft.tradingLedgerId}
              onChange={(tradingLedgerId) => set({ tradingLedgerId })}
            />
            {[
              ...draft.charges,
              ...(draft.charges.at(-1)?.ledgerId === undefined && draft.charges.length > 0
                ? []
                : [emptyCharge()]),
            ].map((charge, i) => {
              const setCharge = (next: object) =>
                change((d) => ({
                  ...d,
                  charges: d.charges.some((c) => c.key === charge.key)
                    ? d.charges.map((c) => (c.key === charge.key ? { ...c, ...next } : c))
                    : [...d.charges, { ...charge, ...next }],
                }));
              return (
                <div key={i < draft.charges.length ? charge.key : "new"} className="columns">
                  <Lookup
                    label={`Charge ${i + 1}`}
                    options={chargeLedgers}
                    value={charge.ledgerId}
                    onChange={(ledgerId) =>
                      ledgerId || charge.ledgerId ? setCharge({ ledgerId }) : undefined
                    }
                  />
                  <MoneyField
                    label={`Charge ${i + 1} amount`}
                    value={charge.amount}
                    onChange={(amount) => setCharge({ amount })}
                  />
                  <PercentField
                    label={`Charge ${i + 1} GST %`}
                    value={charge.rateBp}
                    onChange={(rateBp) => setCharge({ rateBp })}
                  />
                </div>
              );
            })}
            <CheckField
              label="Reverse charge"
              value={draft.reverseCharge}
              onChange={(reverseCharge) => set({ reverseCharge })}
            />
            <SelectField
              label="Delivered in"
              value={draft.deliveryStateCode}
              onChange={(deliveryStateCode) => set({ deliveryStateCode })}
              options={[
                { value: "", label: "The party's own state" },
                ...GST_STATES.map((s) => ({ value: s.code, label: `${s.name} (${s.code})` })),
              ]}
            />
            {draft.deliveryStateCode === "" && draft.deliveryAddress === "" ? null : (
              <TextField
                label="Delivery address"
                value={draft.deliveryAddress}
                onChange={(deliveryAddress) => set({ deliveryAddress })}
                maxLength={1000}
                lines={2}
              />
            )}
            {draft.deliveryStateCode === "" && !draft.deliveredToThirdParty ? null : (
              <CheckField
                label="Goods go to someone else, on the buyer's instruction"
                value={draft.deliveredToThirdParty}
                onChange={(deliveredToThirdParty) => set({ deliveredToThirdParty })}
              />
            )}
            {selling ? null : (
              <MoneyField
                label="Total on their bill"
                value={draft.billTotal}
                onChange={(billTotal) => set({ billTotal })}
                hint="The small difference goes to round-off"
              />
            )}
          </fieldset>
        ) : null}
        {isOrderType(type) && altering ? (
          <CheckField
            label="Close, expect no more"
            value={draft.closedShort}
            onChange={(closedShort) => set({ closedShort })}
          />
        ) : null}
        <TextField
          label="Narration"
          value={draft.narration}
          onChange={(narration) => set({ narration })}
          maxLength={2000}
        />
        <Totals draft={draft} w={w} />
        <Problems list={problems} />
        <SaveButtons onSave={accept} busy={saving.isPending} />
        {trades && !more ? (
          <ActionButton keys="Alt+T" onClick={() => setMore(true)}>
            Charges and GST details
          </ActionButton>
        ) : null}
      </EntryForm>
      {creating ? <MasterDialog request={creating} onClose={() => setCreating(undefined)} /> : null}
    </>
  );
}
