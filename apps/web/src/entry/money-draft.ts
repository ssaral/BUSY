/** What a user has typed so far in a receipt, payment, contra or journal. */
import type { AnyDocument, DocumentInput } from "@distro/api";
import {
  allocateOldestFirst,
  type BillAllocation,
  type CompanyMasters,
  type DateOnly,
  type OutstandingBill,
  type Paise,
  type Side,
  sum,
  type VoucherContent,
  type VoucherLine,
  type VoucherType,
  validateVoucher,
} from "@distro/core";
import { explainReason } from "../messages.ts";
import { ids } from "../workspace.tsx";

/** How a line settles bills. `kept` leaves an altered voucher's bills as they were. */
export type Settling =
  | { readonly how: "oldest" | "onAccount" }
  | { readonly how: "newBill"; readonly ref: string }
  | { readonly how: "chosen"; readonly amounts: Readonly<Record<string, Paise | undefined>> }
  | { readonly how: "kept"; readonly bills: readonly BillAllocation[] };

export interface MoneyRow {
  readonly key: string;
  readonly side: Side;
  readonly ledgerId?: string | undefined;
  readonly amount?: Paise | undefined;
  readonly settling: Settling;
  /** The amount was offered to balance a journal, and follows the other lines until typed over. */
  readonly offered?: boolean;
}
export interface MoneyDraft {
  readonly type: VoucherType;
  readonly date: DateOnly | undefined;
  /** The cash or bank ledger of a receipt, payment or contra. Its amount is the total. */
  readonly accountId: string | undefined;
  /** True when every line has its own side, as in a journal. */
  readonly doubleEntry: boolean;
  readonly rows: readonly MoneyRow[];
  readonly reference: string;
  readonly narration: string;
}

/** The side of the lines below the account: money received comes *from* someone, a credit. */
export const rowSide = (type: VoucherType): Side => (type === "receipt" ? "Cr" : "Dr");
const opposite = (side: Side): Side => (side === "Dr" ? "Cr" : "Dr");

export const emptyMoneyRow = (side: Side): MoneyRow => ({
  key: ids.next(),
  side,
  settling: { how: "oldest" },
});

export function emptyMoneyDraft(type: VoucherType, date: DateOnly, accountId?: string): MoneyDraft {
  const doubleEntry = type === "journal";
  return {
    type,
    date,
    accountId,
    doubleEntry,
    rows: [emptyMoneyRow(doubleEntry ? "Dr" : rowSide(type))],
    reference: "",
    narration: "",
  };
}

export function moneyDraftFrom(
  document: AnyDocument,
  masters: CompanyMasters,
): MoneyDraft | undefined {
  if (!("lines" in document) || document.type === "salesOrder" || document.type === "purchaseOrder")
    return undefined;
  const { type, date, reference = "", narration = "" } = document;
  const lines = document.lines as readonly VoucherLine[];
  const toRow = (l: VoucherLine): MoneyRow => ({
    key: ids.next(),
    side: l.side,
    ledgerId: l.ledgerId,
    amount: l.amount,
    settling: l.bills ? { how: "kept", bills: l.bills } : { how: "oldest" },
  });
  const account = lines.filter((l) => l.side === opposite(rowSide(type)));
  // Imported vouchers may split cash over several ledgers; those are shown line by line.
  const single =
    ["receipt", "payment", "contra"].includes(type) &&
    account.length === 1 &&
    masters.ledgers.has(account[0]?.ledgerId ?? "");
  return {
    type,
    date,
    reference,
    narration,
    doubleEntry: !single,
    accountId: single ? account[0]?.ledgerId : undefined,
    rows: (single ? lines.filter((l) => l !== account[0]) : lines).map(toRow),
  };
}

const totalOf = (rows: readonly MoneyRow[], side: Side): Paise =>
  sum(rows.filter((r) => r.side === side).map((r) => r.amount ?? (0 as Paise)));

export function changeMoneyRow(
  draft: MoneyDraft,
  key: string,
  change: Partial<MoneyRow>,
): MoneyDraft {
  const changed = draft.rows.map((row): MoneyRow => {
    if (row.key !== key) return row;
    const moved =
      ("ledgerId" in change && change.ledgerId !== row.ledgerId) ||
      ("amount" in change && row.settling.how === "kept") ||
      "side" in change;
    const touched = "amount" in change || "side" in change;
    return {
      ...row,
      ...change,
      ...(touched ? { offered: false } : {}),
      ...(moved && !change.settling ? { settling: { how: "oldest" as const } } : {}),
    };
  });
  if (!draft.doubleEntry) {
    const last = changed.at(-1);
    const full = last?.ledgerId !== undefined && last.amount !== undefined;
    return { ...draft, rows: full ? [...changed, emptyMoneyRow(rowSide(draft.type))] : changed };
  }
  // A journal offers the line that would balance it.
  const typed = changed.filter((r) => !r.offered);
  const difference = totalOf(typed, "Dr") - totalOf(typed, "Cr");
  const offered = changed.find((r) => r.offered);
  const full = typed.every((r) => r.ledgerId !== undefined && r.amount !== undefined);
  if (difference === 0 || (!offered && !full))
    return { ...draft, rows: offered?.ledgerId === undefined ? typed : changed };
  const balancing = {
    side: difference > 0 ? ("Cr" as const) : ("Dr" as const),
    amount: Math.abs(difference) as Paise,
    offered: true,
  };
  if (offered)
    return { ...draft, rows: changed.map((r) => (r === offered ? { ...r, ...balancing } : r)) };
  return { ...draft, rows: [...changed, { ...emptyMoneyRow(balancing.side), ...balancing }] };
}

/** Whether amounts of this ledger are matched to bills in this company. */
export const settlesBills = (masters: CompanyMasters, ledgerId: string | undefined): boolean =>
  masters.company.features.billWise && masters.ledgers.get(ledgerId ?? "")?.billWise === true;

/** The bills a line settles, worked out from how the user wants to settle them. */
export function billsFor(row: MoneyRow, open: readonly OutstandingBill[]): BillAllocation[] {
  const amount = row.amount ?? (0 as Paise);
  const { settling } = row;
  switch (settling.how) {
    case "kept":
      return [...settling.bills];
    case "onAccount":
      return [{ kind: "onAccount", amount }];
    case "newBill":
      return [{ kind: "new", ref: settling.ref.trim(), amount }];
    case "oldest":
      return allocateOldestFirst(open, amount, row.side);
    case "chosen": {
      const chosen = Object.entries(settling.amounts).flatMap(([ref, value]) =>
        value ? [{ kind: "against" as const, ref, amount: value }] : [],
      );
      const left = (amount - sum(chosen.map((c) => c.amount))) as Paise;
      return left > 0 ? [...chosen, { kind: "onAccount", amount: left }] : chosen;
    }
  }
}

export interface PreparedMoney {
  readonly input?: DocumentInput;
  readonly problems: readonly string[];
  readonly debit: Paise;
  readonly credit: Paise;
}

export function prepareMoney(
  draft: MoneyDraft,
  masters: CompanyMasters,
  openBills: ReadonlyMap<string, readonly OutstandingBill[]>,
): PreparedMoney {
  const problems: string[] = [];
  const rows = draft.rows.filter((r) => r.ledgerId !== undefined || r.amount !== undefined);
  rows.forEach((r, i) => {
    if (r.ledgerId === undefined) problems.push(`Line ${i + 1}: Choose a ledger.`);
  });
  const lines = rows.map((row): VoucherLine => {
    const { side, ledgerId = "", amount = 0 as Paise } = row;
    const billWise = settlesBills(masters, ledgerId);
    return {
      ledgerId,
      side,
      amount,
      ...(billWise && amount > 0 ? { bills: billsFor(row, openBills.get(ledgerId) ?? []) } : {}),
    };
  });
  const total = (side: Side) => sum(lines.filter((l) => l.side === side).map((l) => l.amount));
  if (!draft.doubleEntry) {
    const side = opposite(rowSide(draft.type));
    if (draft.accountId === undefined) problems.push("Choose the cash or bank ledger.");
    // Tally shows the money account's line where its side belongs.
    lines.splice(side === "Dr" ? 0 : lines.length, 0, {
      ledgerId: draft.accountId ?? "",
      side,
      amount: total(rowSide(draft.type)),
    });
  }
  const [debit, credit] = [total("Dr"), total("Cr")];
  if (draft.date === undefined) problems.push("Enter the date.");
  if (rows.length === 0) problems.push("Choose a ledger and enter an amount.");
  if (problems.length > 0 || draft.date === undefined) return { problems, debit, credit };

  const parties = rows.filter((r) => masters.ledgers.get(r.ledgerId ?? "")?.party !== undefined);
  const party = parties.length === 1 ? parties[0]?.ledgerId : undefined;
  const content: VoucherContent = {
    type: draft.type,
    date: draft.date,
    lines,
    ...(party === undefined ? {} : { partyLedgerId: party }),
    ...(draft.reference.trim() === "" ? {} : { reference: draft.reference.trim() }),
    ...(draft.narration.trim() === "" ? {} : { narration: draft.narration.trim() }),
  };
  const checked = validateVoucher(content, masters);
  if (!checked.ok)
    return { problems: [...new Set(checked.error.map(explainReason))], debit, credit };
  return {
    input: { form: "voucher", content } as unknown as DocumentInput,
    problems,
    debit,
    credit,
  };
}
