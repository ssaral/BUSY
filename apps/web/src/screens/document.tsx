/** One document: what it says, its history, and what can be done with it. */
import type { AnyDocument } from "@distro/api";
import {
  type CompanyMasters,
  countDifference,
  formatDate,
  formatQuantity,
  formatRate,
  formatRupees,
  type ItemLineInput,
  isInvoice,
  lineValue,
  type NoteContent,
  type Order,
  type Paise,
  printedDocument,
  sum,
  type Voucher,
} from "@distro/core";
import { ActionButton, Dialog, EntryForm, Notice, TextField, useShortcuts } from "@distro/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { DOCUMENTS } from "../documents.ts";
import { explain } from "../messages.ts";
import { download, pdfBlob } from "../output.ts";
import { Loaded, Problems, Screen, useGo } from "../parts.tsx";
import { ids, nameOf, useWorkspace, type Workspace } from "../workspace.tsx";

const MISSING: Readonly<Record<string, string>> = {
  supplierAddress: "your company's address (Company Settings)",
  recipientAddress: "the party's address",
  hsn: "the HSN of an item",
  originalInvoice: "the original invoice's number",
  deliveryAddress: "the delivery address",
};

const isOrder = (d: AnyDocument): d is Order =>
  d.type === "salesOrder" || d.type === "purchaseOrder";
const printedForm = (d: AnyDocument, masters: CompanyMasters) =>
  d.type === "deliveryNote"
    ? printedDocument(d as NoteContent & typeof d, masters)
    : "lines" in d && !isOrder(d) && isInvoice(d)
      ? printedDocument(d as never, masters)
      : undefined;

/** Makes the right PDF for a document, or undefined when it has none. */
async function pdfOf(d: AnyDocument, w: Workspace): Promise<Uint8Array | undefined> {
  const { documentPdf, receiptPdf } = await import("../pdf.ts");
  const printed = printedForm(d, w.masters);
  if (printed) return documentPdf(printed);
  if (d.type !== "receipt" && d.type !== "payment") return undefined;
  const voucher = d as Voucher;
  const partySide = d.type === "receipt" ? "Cr" : "Dr";
  const { company, ledgers } = w.masters;
  const lines = voucher.lines.filter((l) => l.side === partySide);
  return receiptPdf({
    title: d.type === "receipt" ? "Receipt" : "Payment Voucher",
    company: {
      name: company.tradeName ?? company.legalName,
      state: "",
      ...(company.address ? { address: company.address } : {}),
      ...(company.gstin ? { gstin: company.gstin } : {}),
    },
    number: d.number ?? "",
    date: formatDate(d.date),
    cancelled: d.status === "cancelled",
    account: voucher.lines
      .filter((l) => l.side !== partySide)
      .map((l) => nameOf(ledgers, l.ledgerId))
      .join(", "),
    parties: lines.map((l) => ({
      name: nameOf(ledgers, l.ledgerId),
      amount: l.amount,
      settles: (l.bills ?? [])
        .map((b) => `${b.kind === "onAccount" ? "On account" : b.ref}: ${formatRupees(b.amount)}`)
        .join(", "),
    })),
    total: sum(lines.map((l) => l.amount)),
    reference: d.reference,
    narration: d.narration,
  });
}

function ItemTable({
  lines,
  w,
}: {
  readonly lines: readonly (Pick<
    ItemLineInput,
    "lineId" | "itemId" | "unitId" | "quantity" | "rate"
  > &
    Partial<ItemLineInput>)[];
  readonly w: Workspace;
}) {
  return (
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th>Godown</th>
          <th>Batch</th>
          <th className="amount">Quantity</th>
          <th className="amount">Rate</th>
          <th className="amount">Disc</th>
          <th className="amount">Value</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.lineId}>
            <td>{nameOf(w.masters.items, l.itemId)}</td>
            <td>{nameOf(w.masters.godowns, l.godownId)}</td>
            <td>{w.masters.batches.get(l.batchId ?? "")?.number}</td>
            <td className="amount">
              {formatQuantity(l.quantity)} {nameOf(w.masters.units, l.unitId)}
            </td>
            <td className="amount">{formatRate(l.rate)}</td>
            <td className="amount">{l.discountBp ? `${l.discountBp / 100}%` : ""}</td>
            <td className="amount">{formatRupees(lineValue(l), { symbol: false })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Contents({ d, w }: { readonly d: AnyDocument; readonly w: Workspace }): ReactNode {
  const { masters } = w;
  if (d.type === "physicalStock") {
    return (
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Godown</th>
            <th>Batch</th>
            <th className="amount">In the books</th>
            <th className="amount">Counted</th>
            <th className="amount">Difference</th>
          </tr>
        </thead>
        <tbody>
          {d.counts.map((c) => (
            <tr key={c.lineId}>
              <td>{nameOf(masters.items, c.itemId)}</td>
              <td>{nameOf(masters.godowns, c.godownId)}</td>
              <td>{masters.batches.get(c.batchId ?? "")?.number}</td>
              <td className="amount">{formatQuantity(c.booked)}</td>
              <td className="amount">{formatQuantity(c.counted)}</td>
              <td className="amount">{formatQuantity(countDifference(c))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (d.type === "stockJournal") {
    return (
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Batch</th>
            <th>From</th>
            <th>To</th>
            <th className="amount">Quantity</th>
          </tr>
        </thead>
        <tbody>
          {d.transfers.map((t) => (
            <tr key={t.lineId}>
              <td>{nameOf(masters.items, t.itemId)}</td>
              <td>{masters.batches.get(t.batchId ?? "")?.number}</td>
              <td>{nameOf(masters.godowns, t.fromGodownId)}</td>
              <td>{nameOf(masters.godowns, t.toGodownId)}</td>
              <td className="amount">{formatQuantity(t.quantity)}</td>
            </tr>
          ))}
          {d.adjustments.map((a) => (
            <tr key={a.lineId}>
              <td>{nameOf(masters.items, a.itemId)}</td>
              <td>{masters.batches.get(a.batchId ?? "")?.number}</td>
              <td>{a.direction === "out" ? nameOf(masters.godowns, a.godownId) : "Added"}</td>
              <td>{a.direction === "in" ? nameOf(masters.godowns, a.godownId) : "Removed"}</td>
              <td className="amount">{formatQuantity(a.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (isOrder(d)) return <ItemTable lines={d.lines} w={w} />;
  if ("items" in d) return <ItemTable lines={d.items} w={w} />;
  const voucher = d as Voucher;
  return (
    <>
      {isInvoice(voucher) ? <ItemTable lines={voucher.invoice.items} w={w} /> : null}
      <h2>Entries</h2>
      <table>
        <thead>
          <tr>
            <th>Ledger</th>
            <th>Bills</th>
            <th className="amount">Debit</th>
            <th className="amount">Credit</th>
          </tr>
        </thead>
        <tbody>
          {voucher.lines.map((l) => (
            <tr key={`${l.ledgerId}|${l.side}|${l.amount}`}>
              <td>{nameOf(masters.ledgers, l.ledgerId)}</td>
              <td>
                {(l.bills ?? [])
                  .map(
                    (b) =>
                      `${b.kind === "onAccount" ? "On account" : b.ref} ${formatRupees(b.amount)}`,
                  )
                  .join(", ")}
              </td>
              <td className="amount">
                {l.side === "Dr" ? formatRupees(l.amount as Paise, { symbol: false }) : ""}
              </td>
              <td className="amount">
                {l.side === "Cr" ? formatRupees(l.amount as Paise, { symbol: false }) : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function CancelDialog({ d, onClose }: { readonly d: AnyDocument; readonly onClose: () => void }) {
  const { api } = useWorkspace();
  const queries = useQueryClient();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const key = useRef(ids.next());
  const cancelling = useMutation({
    mutationFn: () => api.cancel(d.id, { version: d.version, reason: reason.trim() }, key.current),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ["figures"] });
      onClose();
    },
    onError: () => {
      key.current = ids.next();
    },
  });
  const accept = () => {
    setMissing(reason.trim() === "");
    if (reason.trim() !== "") cancelling.mutate();
  };
  return (
    <Dialog title={`Cancel ${DOCUMENTS[d.type].name} ${d.number}?`} onClose={onClose}>
      <p>It stays in the books as cancelled and its number is not used again.</p>
      <EntryForm label="Cancel" onAccept={accept} busy={cancelling.isPending}>
        <TextField
          label="Reason"
          value={reason}
          onChange={setReason}
          maxLength={500}
          error={missing ? "Enter the reason" : undefined}
        />
        <Problems list={cancelling.error ? explain(cancelling.error) : []} />
        <div className="actions">
          <ActionButton primary onClick={accept} disabled={cancelling.isPending}>
            Cancel it
          </ActionButton>
          <ActionButton onClick={onClose}>Keep it</ActionButton>
        </div>
      </EntryForm>
    </Dialog>
  );
}

export function DocumentScreen({ id }: { readonly id: string }) {
  const w = useWorkspace();
  const query = useQuery({
    queryKey: ["figures", "document", id],
    queryFn: () => w.api.document(id),
  });
  return (
    <Loaded query={query}>
      {(versions) => (versions[0] ? <DocumentView versions={versions} d={versions[0]} /> : null)}
    </Loaded>
  );
}

function DocumentView({
  versions,
  d,
}: {
  readonly versions: readonly AnyDocument[];
  readonly d: AnyDocument;
}) {
  const w = useWorkspace();
  const go = useGo();
  const [cancelling, setCancelling] = useState(false);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const { name } = DOCUMENTS[d.type];
  const live = d.status !== "cancelled";
  const printed = printedForm(d, w.masters);
  const canPrint = printed !== undefined || d.type === "receipt" || d.type === "payment";
  const mayAlter = live && w.may.alter.includes(d.type);
  useShortcuts(mayAlter ? { Enter: () => go.to(`/document/${d.id}/alter`) } : {});
  const print = async () => {
    setProblems([]);
    try {
      const bytes = await pdfOf(d, w);
      if (bytes) download(`${name} ${d.number}.pdf`, pdfBlob(bytes));
    } catch {
      setProblems(["The PDF could not be made. Check the logo and try again."]);
    }
  };
  const party = "partyLedgerId" in d ? nameOf(w.masters.ledgers, d.partyLedgerId) : "";
  const total = "invoice" in d ? (d as { invoice: { total: Paise } }).invoice.total : undefined;
  return (
    <Screen
      title={`${name} ${d.number}`}
      actions={
        <>
          {canPrint ? (
            <ActionButton keys="Alt+P" onClick={print}>
              Download PDF
            </ActionButton>
          ) : null}
          {mayAlter ? (
            <ActionButton keys="Alt+A" onClick={() => go.to(`/document/${d.id}/alter`)}>
              Alter
            </ActionButton>
          ) : null}
          {live && w.may.cancel.includes(d.type) ? (
            <ActionButton keys="Alt+X" onClick={() => setCancelling(true)}>
              Cancel
            </ActionButton>
          ) : null}
        </>
      }
    >
      {live ? null : <Notice kind="warning">Cancelled{d.reason ? `: ${d.reason}` : ""}</Notice>}
      {live && printed && printed.missing.length > 0 ? (
        <Notice kind="warning">
          The GST rules ask for {printed.missing.map((m) => MISSING[m] ?? m).join(", ")}.
        </Notice>
      ) : null}
      <Problems list={problems} />
      <p>
        {formatDate(d.date)}
        {party ? `, ${party}` : ""}
        {d.reference ? `, reference ${d.reference}` : ""}
        {total === undefined ? "" : `, ${formatRupees(total)}`}
      </p>
      <Contents d={d} w={w} />
      {d.narration ? <p>{d.narration}</p> : null}
      {versions.length > 1 ? (
        <>
          <h2>History</h2>
          <ul>
            {versions.map((v) => (
              <li key={v.version}>
                Version {v.version},{" "}
                {new Date(v.made.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                {v.status === "cancelled" ? ", cancelled" : ""}
                {v.reason ? `: ${v.reason}` : ""}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {cancelling ? <CancelDialog d={d} onClose={() => setCancelling(false)} /> : null}
    </Screen>
  );
}
