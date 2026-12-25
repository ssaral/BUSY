/** Vouchers, stock vouchers and orders: all stored the same way, as permanent versions (ADR 0004). */
import {
  type BillAllocation,
  type DateOnly,
  type DocumentState,
  financialYearStart,
  isInvoice,
  type LedgerActivity,
  type Masters,
  movementsOf,
  type NumberSeries,
  type Order,
  orderValue,
  type Paise,
  type Period,
  type Quantity,
  type Side,
  type StockDocument,
  type StockMovement,
  type StockVoucher,
  signedAmount,
  sum,
  type Voucher,
  type VoucherLine,
  yearStartOf,
} from "@distro/core";
import type { Scope } from "./masters.ts";
import { N } from "./names.ts";
import type { SqlValue } from "./sql.ts";

const S = N.schema;

export type AnyDocument = Voucher | StockVoucher | Order;
export type DocumentType = AnyDocument["type"];

export const isOrder = (d: AnyDocument): d is Order =>
  d.type === "salesOrder" || d.type === "purchaseOrder";
/** True for documents that post to ledgers. */
export const isAccounting = (d: AnyDocument): d is Voucher => "lines" in d && !isOrder(d);

/** The figure shown in lists. */
export function documentTotal(d: AnyDocument): Paise {
  if (isOrder(d)) return orderValue(d);
  if (!isAccounting(d)) return 0 as Paise;
  return isInvoice(d)
    ? d.invoice.total
    : sum(d.lines.filter((l) => l.side === "Dr").map((l) => l.amount));
}

const partyOf = (d: AnyDocument): string | undefined =>
  "partyLedgerId" in d ? d.partyLedgerId : undefined;

function searchText(d: AnyDocument, masters: Masters): string {
  const party = partyOf(d);
  return [d.number, d.reference, party && masters.ledgers.get(party)?.name, d.narration]
    .filter((s) => s)
    .join(" ")
    .toLowerCase();
}

function contentOf(d: AnyDocument) {
  const {
    id: _i,
    companyId: _c,
    version: _v,
    status: _s,
    number: _n,
    made: _m,
    reason: _r,
    ...content
  } = d;
  return content;
}

/** Runs a bulk insert from rows given as JSON. */
async function insertRows(
  scope: Scope,
  table: string,
  columns: readonly (readonly [string, string])[],
  rows: readonly object[],
) {
  if (rows.length === 0) return;
  const names = columns.map(([name]) => name).join(", ");
  const shape = columns.map(([name, type]) => `${name} ${type}`).join(", ");
  await scope.sql.query(
    `insert into ${S}.${table} (tenant_id, company_id, ${names})
     select $1, $2, ${names} from jsonb_to_recordset($3::jsonb) as r(${shape})`,
    [scope.tenantId, scope.companyId, JSON.stringify(rows)],
  );
}

const LINE_COLUMNS = [
  ["document_id", "uuid"],
  ["version", "integer"],
  ["position", "integer"],
  ["date", "date"],
] as const;

/**
 * Stores new versions of documents with everything they post. The documents must already be
 * validated by the engine. The database refuses versions out of turn, unbalanced vouchers and
 * repeated numbers.
 */
export async function saveVersions(
  scope: Scope,
  documents: readonly AnyDocument[],
  masters: Masters,
  options: { readonly ownNumbers: boolean } = { ownNumbers: true },
): Promise<void> {
  const ledger: object[] = [];
  const bills: object[] = [];
  const moves: object[] = [];
  for (const d of documents) {
    if (d.status !== "posted" || isOrder(d)) continue;
    const base = { document_id: d.id, version: d.version, date: d.date };
    if (isAccounting(d)) {
      let bill = 0;
      d.lines.forEach((line, position) => {
        ledger.push({ ...base, position, ledger_id: line.ledgerId, amount: signedAmount(line) });
        for (const b of line.bills ?? []) {
          bills.push({
            ...base,
            position: bill++,
            line_no: position,
            ledger_id: line.ledgerId,
            kind: b.kind,
            ref: b.kind === "onAccount" ? null : b.ref,
            due_date: b.kind === "new" ? (b.dueDate ?? null) : null,
            amount: line.side === "Dr" ? b.amount : -b.amount,
          });
        }
      });
    }
    movementsOf(d as StockDocument, masters).forEach((m, position) => {
      moves.push({
        ...base,
        position,
        line_id: m.lineId,
        item_id: m.itemId,
        godown_id: m.godownId,
        batch_id: m.batchId ?? null,
        kind: m.kind,
        quantity: m.quantity,
        value: m.value ?? null,
        revalues: m.revalues ?? null,
      });
    });
  }
  await insertRows(
    scope,
    N.documentVersion,
    [
      ["document_id", "uuid"],
      ["version", "integer"],
      ["type", "text"],
      ["status", "text"],
      ["date", "date"],
      ["financial_year", "integer"],
      ["number", "text"],
      ["own_number", "boolean"],
      ["party_id", "uuid"],
      ["total", "bigint"],
      ["search", "text"],
      ["content", "jsonb"],
      ["reason", "text"],
      ["made_by", "uuid"],
      ["device_id", "text"],
    ],
    documents.map((d) => ({
      document_id: d.id,
      version: d.version,
      type: d.type,
      status: d.status,
      date: d.date,
      financial_year: financialYearStart(d.date),
      number: d.number,
      own_number: options.ownNumbers,
      party_id: partyOf(d) ?? null,
      total: documentTotal(d),
      search: searchText(d, masters),
      content: contentOf(d),
      reason: d.reason ?? null,
      made_by: d.made.userId,
      device_id: d.made.deviceId,
    })),
  );
  await insertRows(
    scope,
    N.ledgerLine,
    [...LINE_COLUMNS, ["ledger_id", "uuid"], ["amount", "bigint"]],
    ledger,
  );
  await insertRows(
    scope,
    N.billLine,
    [
      ...LINE_COLUMNS,
      ["line_no", "integer"],
      ["ledger_id", "uuid"],
      ["kind", "text"],
      ["ref", "text"],
      ["due_date", "date"],
      ["amount", "bigint"],
    ],
    bills,
  );
  await insertRows(
    scope,
    N.stockMove,
    [
      ...LINE_COLUMNS,
      ["line_id", "text"],
      ["item_id", "uuid"],
      ["godown_id", "uuid"],
      ["batch_id", "uuid"],
      ["kind", "text"],
      ["quantity", "bigint"],
      ["value", "bigint"],
      ["revalues", "bigint"],
    ],
    moves,
  );
}

interface VersionRow {
  id: string;
  company_id: string;
  version: number;
  status: "posted" | "cancelled";
  number: string;
  content: object;
  reason: string | null;
  made_by: string;
  device_id: string | null;
  made_at: number;
}
const VERSION = `v.document_id as id, v.company_id, v.version, v.status, v.number, v.content, v.reason,
  v.made_by, v.device_id, (extract(epoch from v.made_at) * 1000)::bigint as made_at`;

function toDocument(row: VersionRow): AnyDocument {
  const state: DocumentState = {
    id: row.id,
    companyId: row.company_id,
    version: row.version,
    status: row.status,
    number: row.number,
    made: { userId: row.made_by, deviceId: row.device_id ?? "", at: row.made_at },
    ...(row.reason === null ? {} : { reason: row.reason }),
  };
  return { ...row.content, ...state } as AnyDocument;
}

/** Every version of a document, newest first. */
export async function documentVersions(scope: Scope, id: string): Promise<AnyDocument[]> {
  const rows = await scope.sql.query<VersionRow>(
    `select ${VERSION} from ${S}.${N.documentVersion} v where v.company_id = $1 and v.document_id = $2 order by v.version desc`,
    [scope.companyId, id],
  );
  return rows.map(toDocument);
}

/** The latest version of posted documents of some types, for reports that need their full contents. */
export async function postedDocuments(
  scope: Scope,
  types: readonly DocumentType[],
  filter: Partial<Period> & { readonly partyLedgerId?: string } = {},
): Promise<AnyDocument[]> {
  const rows = await scope.sql.query<VersionRow>(
    `select ${VERSION} from ${S}.${N.documentHead} h
     join ${S}.${N.documentVersion} v on v.company_id = h.company_id and v.document_id = h.id and v.version = h.version
     where h.company_id = $1 and h.status = 'posted' and h.type = any($2::text[])
       and h.date >= coalesce($3::date, '-infinity') and h.date <= coalesce($4::date, 'infinity')
       and ($5::uuid is null or h.party_id = $5::uuid)
     order by h.date, h.id`,
    [scope.companyId, types, filter.from ?? null, filter.to ?? null, filter.partyLedgerId ?? null],
  );
  return rows.map(toDocument);
}

/** False for documents imported with a number from another system. */
export async function hasOwnNumber(scope: Scope, id: string): Promise<boolean> {
  const [row] = await scope.sql.query<{ own: boolean }>(
    `select own_number as own from ${S}.${N.documentHead} where company_id = $1 and id = $2`,
    [scope.companyId, id],
  );
  return row?.own ?? true;
}

/** Which of these ids are already stored. */
export async function existingDocuments(
  scope: Scope,
  ids: readonly string[],
): Promise<Set<string>> {
  const rows = await scope.sql.query<{ id: string }>(
    `select id from ${S}.${N.documentHead} where company_id = $1 and id = any($2::uuid[])`,
    [scope.companyId, ids],
  );
  return new Set(rows.map((r) => r.id));
}

export interface DocumentSummary {
  readonly id: string;
  readonly type: DocumentType;
  readonly number: string;
  readonly date: DateOnly;
  readonly status: "posted" | "cancelled";
  readonly version: number;
  readonly partyLedgerId: string | null;
  readonly total: Paise;
}

export interface DocumentFilter {
  readonly types: readonly DocumentType[];
  readonly from?: DateOnly;
  readonly to?: DateOnly;
  readonly partyLedgerId?: string;
  readonly ledgerId?: string;
  readonly itemId?: string;
  readonly madeBy?: string;
  readonly search?: string;
  /** Continue after this document from an earlier page. */
  readonly after?: { readonly date: DateOnly; readonly id: string };
  readonly limit: number;
}

/** One page of documents, newest first. */
export async function listDocuments(
  scope: Scope,
  filter: DocumentFilter,
): Promise<DocumentSummary[]> {
  const values: SqlValue[] = [scope.companyId, filter.types];
  const where = ["h.company_id = $1", "h.type = any($2::text[])"];
  const add = (value: SqlValue | undefined, condition: (place: string) => string) => {
    if (value === undefined) return;
    values.push(value);
    where.push(condition(`$${values.length}`));
  };
  add(filter.from, (p) => `h.date >= ${p}::date`);
  add(filter.to, (p) => `h.date <= ${p}::date`);
  add(filter.partyLedgerId, (p) => `h.party_id = ${p}`);
  add(filter.madeBy, (p) => `h.made_by = ${p}`);
  const uses = (table: string, column: string) => (p: string) =>
    `exists (select 1 from ${S}.${table} x where x.company_id = h.company_id and x.document_id = h.id
      and x.version = h.version and x.${column} = ${p})`;
  add(filter.ledgerId, uses(N.ledgerLine, "ledger_id"));
  add(filter.itemId, uses(N.stockMove, "item_id"));
  for (const word of (filter.search ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5)) {
    add(`%${word.replace(/[\\%_]/g, "\\$&")}%`, (p) => `h.search like ${p}`);
  }
  if (filter.after) {
    values.push(filter.after.date, filter.after.id);
    where.push(`(h.date, h.id) < ($${values.length - 1}::date, $${values.length}::uuid)`);
  }
  values.push(filter.limit);
  return scope.sql.query<DocumentSummary>(
    `select h.id, h.type, h.number, h.date, h.status, h.version, h.party_id as "partyLedgerId", h.total
     from ${S}.${N.documentHead} h where ${where.join(" and ")}
     order by h.date desc, h.id desc limit $${values.length}`,
    values,
  );
}

/** Takes the next number of a series, making the series on first use. Safe when two people post at once. */
export async function takeNumber(
  scope: Scope,
  series: Omit<NumberSeries, "lastUsed" | "digits"> & { readonly type: string },
): Promise<number> {
  const [row] = await scope.sql.query<{ last_used: number }>(
    `insert into ${S}.${N.series} as s (tenant_id, company_id, type, prefix, financial_year, last_used)
     values ($1, $2, $3, $4, $5, 1)
     on conflict (company_id, type, prefix, financial_year) do update set last_used = s.last_used + 1
     returning last_used`,
    [scope.tenantId, scope.companyId, series.type, series.prefix, series.financialYear],
  );
  if (!row) throw new Error("No number was issued");
  return row.last_used;
}

const EFFECTIVE = `join ${S}.${N.documentHead} h on h.company_id = x.company_id and h.id = x.document_id
  and h.version = x.version and h.status = 'posted'`;

/** The four sums per ledger that every financial report starts from (see core's activity.ts). */
export async function ledgerActivity(
  scope: Scope,
  period: Period,
): Promise<Map<string, LedgerActivity>> {
  const rows = await scope.sql.query<{ id: string } & LedgerActivity>(
    `select x.ledger_id as id,
       coalesce(sum(x.amount) filter (where x.date < $2::date), 0)::bigint as "beforeYear",
       coalesce(sum(x.amount) filter (where x.date >= $2::date and x.date < $3::date), 0)::bigint as "yearToPeriod",
       coalesce(sum(x.amount) filter (where x.date >= $3::date and x.amount > 0), 0)::bigint as debit,
       coalesce(-sum(x.amount) filter (where x.date >= $3::date and x.amount < 0), 0)::bigint as credit
     from ${S}.${N.ledgerLine} x ${EFFECTIVE}
     where x.company_id = $1 and x.date <= $4::date group by x.ledger_id`,
    [scope.companyId, yearStartOf(period.from), period.from, period.to],
  );
  return new Map(rows.map(({ id, ...activity }) => [id, activity]));
}

/** Stock movements of posted documents, without the opening stock kept on the items. */
export async function stockMovements(
  scope: Scope,
  filter: {
    readonly to?: DateOnly;
    readonly itemIds?: readonly string[];
    readonly documentId?: string;
  } = {},
): Promise<StockMovement[]> {
  // One JSON value per item instead of one row per movement: four times faster on 100,000 of them.
  const groups = await scope.sql.query<{ item_id: string; moves: string }>(
    `select x.item_id, json_agg(json_build_array(x.document_id, x.line_id, x.date, x.godown_id, x.batch_id, x.kind,
       x.quantity, x.value, x.revalues))::text as moves
     from ${S}.${N.stockMove} x ${EFFECTIVE}
     where x.company_id = $1 and x.date <= coalesce($2::date, 'infinity') and ($3::uuid[] is null or x.item_id = any($3::uuid[]))
       and ($4::uuid is null or x.document_id = $4::uuid)
     group by x.item_id`,
    [scope.companyId, filter.to ?? null, filter.itemIds ?? null, filter.documentId ?? null],
  );
  return groups.flatMap(({ item_id: itemId, moves }) =>
    (JSON.parse(moves) as MovementRow[]).map(
      ([documentId, lineId, date, godownId, batchId, kind, quantity, value, revalues]) => ({
        documentId,
        lineId,
        date,
        itemId,
        godownId,
        kind,
        quantity,
        ...(batchId === null ? {} : { batchId }),
        ...(value === null ? {} : { value }),
        ...(revalues === null ? {} : { revalues }),
      }),
    ),
  );
}

type MovementRow = [
  documentId: string,
  lineId: string,
  date: DateOnly,
  godownId: string,
  batchId: string | null,
  kind: StockMovement["kind"],
  quantity: Quantity,
  value: Paise | null,
  revalues: Quantity | null,
];

/**
 * Just enough of each voucher to work out bills: the lines of these parties with their
 * allocations. A line saved without bills counts as on account, so bills always add up to the
 * ledger's balance.
 */
export async function billVouchers(
  scope: Scope,
  to: DateOnly,
  ledgerIds: readonly string[],
): Promise<Voucher[]> {
  if (ledgerIds.length === 0) return [];
  const rows = await scope.sql.query<{
    id: string;
    date: DateOnly;
    ledger_id: string;
    kind: "new" | "against" | "advance" | "onAccount";
    ref: string | null;
    due_date: DateOnly | null;
    amount: number;
  }>(
    `select * from (
       select x.document_id as id, x.date, x.ledger_id, x.kind, x.ref, x.due_date, x.amount, x.position
       from ${S}.${N.billLine} x ${EFFECTIVE}
       where x.company_id = $1 and x.date <= $2::date and x.ledger_id = any($3::uuid[])
       union all
       select x.document_id, x.date, x.ledger_id, 'onAccount', null, null, x.amount, x.position
       from ${S}.${N.ledgerLine} x ${EFFECTIVE}
       where x.company_id = $1 and x.date <= $2::date and x.ledger_id = any($3::uuid[])
         and not exists (select 1 from ${S}.${N.billLine} b where b.company_id = x.company_id
           and b.document_id = x.document_id and b.version = x.version and b.line_no = x.position)
     ) lines order by date, id, position`,
    [scope.companyId, to, ledgerIds],
  );
  const linesOf = new Map<string, { date: DateOnly; lines: VoucherLine[] }>();
  for (const r of rows) {
    const amount = Math.abs(r.amount) as Paise;
    const due = r.due_date === null ? {} : { dueDate: r.due_date };
    const bill =
      r.kind === "onAccount"
        ? { kind: r.kind, amount }
        : { kind: r.kind, ref: r.ref ?? "", amount, ...due };
    const side: Side = r.amount > 0 ? "Dr" : "Cr";
    const known = linesOf.get(r.id) ?? { date: r.date, lines: [] };
    known.lines.push({ ledgerId: r.ledger_id, side, amount, bills: [bill as BillAllocation] });
    linesOf.set(r.id, known);
  }
  return [...linesOf].map(([id, { date, lines }]) => ({
    id,
    companyId: scope.companyId,
    version: 1,
    status: "posted",
    made: { userId: "", deviceId: "", at: 0 },
    type: "journal",
    date,
    lines,
  }));
}

/** Whether any document ever measured this item in this unit. */
export async function unitUsed(scope: Scope, itemId: string, unitId: string): Promise<boolean> {
  const rows = await scope.sql.query(
    `select 1 from ${S}.${N.documentVersion} where company_id = $1
     and position($2 in content::text) > 0 and position($3 in content::text) > 0 limit 1`,
    [scope.companyId, itemId, unitId],
  );
  return rows.length > 0;
}

/** Vouchers that touch any of the given ledgers up to a date, for statements and cash books. */
export async function vouchersOfLedgers(
  scope: Scope,
  ledgerIds: readonly string[],
  to: DateOnly,
): Promise<Voucher[]> {
  const rows = await scope.sql.query<VersionRow>(
    `select ${VERSION} from ${S}.${N.documentVersion} v
     join ${S}.${N.documentHead} h on h.company_id = v.company_id and h.id = v.document_id and h.version = v.version and h.status = 'posted'
     where v.company_id = $1 and v.date <= $3::date and exists (
       select 1 from ${S}.${N.ledgerLine} x where x.company_id = v.company_id and x.document_id = v.document_id
         and x.version = v.version and x.ledger_id = any($2::uuid[]))
     order by v.date, v.document_id`,
    [scope.companyId, ledgerIds, to],
  );
  return rows.map(toDocument) as Voucher[];
}
