/** Turning what a user entered into documents. The engine decides; this file only gathers and saves. */
import {
  alter,
  buildInvoice,
  cancel,
  checkCredit,
  checkNoteQuantities,
  createDraft,
  financialYearStart,
  fulfilment,
  type ItemLineInput,
  type LifecycleError,
  type MadeBy,
  type NoteContent,
  negativeStock,
  nextVoucherNumber,
  type OrderContent,
  openingMovements,
  paise,
  partyOutstanding,
  post,
  type StockDocument,
  type StockVoucherContent,
  stockAt,
  type VoucherContent,
  validateOrder,
  validateStockVoucher,
  validateVoucher,
} from "@distro/core";
import {
  type AnyDocument,
  billVouchers,
  type DocumentType,
  documentVersions,
  hasOwnNumber,
  postedDocuments,
  type Scope,
  type StoredMasters,
  saveVersions,
  stockMovements,
  takeNumber,
} from "@distro/db";
import { conflict, notFound, refused } from "./errors.ts";
import type { DocumentInput } from "./schemas.ts";

/** Things the user should know, that do not stop the document. */
export interface PostingWarning {
  readonly code: "NEGATIVE_STOCK" | "OVER_CREDIT_LIMIT";
  readonly itemId?: string;
  readonly godownId?: string;
  readonly batchId?: string;
  readonly quantity?: number;
  readonly ledgerId?: string;
  readonly excess?: number;
}
export interface PostingResult {
  readonly document: AnyDocument;
  readonly warnings: readonly PostingWarning[];
}

const SERIES: Readonly<Record<DocumentType, string>> = {
  sales: "S",
  purchase: "P",
  receipt: "R",
  payment: "PY",
  journal: "J",
  contra: "C",
  creditNote: "CN",
  debitNote: "DN",
  stockJournal: "SJ",
  physicalStock: "PS",
  deliveryNote: "DC",
  receiptNote: "GR",
  salesOrder: "SO",
  purchaseOrder: "PO",
};

type Content = VoucherContent | StockVoucherContent | OrderContent;

const itemsOf = (content: object): readonly ItemLineInput[] =>
  "items" in content ? (content.items as readonly ItemLineInput[]) : [];

/** Checks that goods billed or delivered from an earlier document really are on it. */
async function checkSources(
  scope: Scope,
  masters: StoredMasters,
  id: string,
  content: object,
): Promise<void> {
  const items = itemsOf(content);
  const wanted = new Set(items.flatMap((l) => (l.source ? [l.source.documentId] : [])));
  if (wanted.size === 0) return;
  const partyLedgerId = (content as { partyLedgerId: string }).partyLedgerId;
  const notes = new Map<string, NoteContent & AnyDocument>();
  for (const sourceId of wanted) {
    const [source] = await documentVersions(scope, sourceId);
    const usable =
      source?.status === "posted" &&
      "partyLedgerId" in source &&
      source.partyLedgerId === partyLedgerId;
    if (!source || !usable) {
      throw refused([{ code: "SOURCE_NOT_FOUND", documentId: sourceId }]);
    }
    const lines =
      "items" in source
        ? source.items
        : source.type.endsWith("Order") && "lines" in source
          ? source.lines
          : [];
    items.forEach((line, itemIndex) => {
      if (line.source?.documentId !== sourceId) return;
      const matching = (lines as readonly { lineId: string; itemId: string }[]).find(
        (l) => l.lineId === line.source?.lineId,
      );
      if (matching?.itemId !== line.itemId || (line.source.kind === "note") !== "items" in source) {
        throw refused([{ code: "SOURCE_LINE_NOT_FOUND", itemIndex }]);
      }
    });
    if ("items" in source) notes.set(sourceId, source as NoteContent & AnyDocument);
  }
  const using = await postedDocuments(scope, ["sales", "purchase", "deliveryNote", "receiptNote"], {
    partyLedgerId,
  });
  const taken = fulfilment(using.filter((d) => d.id !== id) as StockDocument[], masters);
  const exceeded = checkNoteQuantities(
    items,
    notes as Parameters<typeof checkNoteQuantities>[1],
    taken,
    masters,
  );
  if (exceeded.length > 0) throw refused(exceeded);
}

/** Validates the input with the engine and returns what will be stored. */
async function toContent(
  scope: Scope,
  masters: StoredMasters,
  input: DocumentInput,
  document: { readonly id: string; readonly number: string },
): Promise<Content> {
  if (input.form === "invoice") {
    const { content } = input;
    await checkSources(scope, masters, document.id, content);
    // A sale is known to the customer by its own number, a purchase by the supplier's.
    const billRef =
      content.billRef ??
      (content.type === "sales" ? document.number : (content.reference ?? document.number));
    const built = buildInvoice({ ...content, billRef }, masters);
    if (!built.ok) throw refused(built.error);
    return built.value;
  }
  if (input.form === "voucher") {
    const checked = validateVoucher(input.content, masters);
    if (!checked.ok) throw refused(checked.error);
    return checked.value;
  }
  if (input.form === "order") {
    const checked = validateOrder(input.content, masters);
    if (!checked.ok) throw refused(checked.error);
    return checked.value;
  }
  let content: StockVoucherContent;
  if (input.content.type === "physicalStock") {
    const { counts, ...rest } = input.content;
    const itemIds = [...new Set(counts.map((c) => c.itemId))];
    const stored = await stockMovements(scope, { to: rest.date, itemIds });
    // When a count is altered, its own earlier correction must not count as stock.
    const others = stored.filter((m) => m.documentId !== document.id);
    const before = [...openingMovements(masters), ...others];
    content = {
      ...rest,
      counts: counts.map((c) => ({ ...c, booked: stockAt(before, c, rest.date) })),
    };
  } else {
    content = input.content;
    await checkSources(scope, masters, document.id, content);
  }
  const checked = validateStockVoucher(content, masters);
  if (!checked.ok) throw refused(checked.error);
  return checked.value;
}

async function warningsFor(
  scope: Scope,
  masters: StoredMasters,
  document: AnyDocument,
): Promise<PostingWarning[]> {
  const warnings: PostingWarning[] = [];
  const own = await scopeMovements(scope, masters, document);
  for (const n of own) {
    warnings.push({
      code: "NEGATIVE_STOCK",
      itemId: n.itemId,
      godownId: n.godownId,
      ...(n.batchId === undefined ? {} : { batchId: n.batchId }),
      quantity: n.current,
    });
  }
  const party =
    document.type === "sales" && "partyLedgerId" in document
      ? masters.ledgers.get(document.partyLedgerId ?? "")
      : undefined;
  if (party?.creditLimit !== undefined) {
    const bills = await billVouchers(scope, document.date, [party.id]);
    const options = { asOf: document.date, booksBeginOn: masters.company.booksBeginOn };
    const [outstanding] = partyOutstanding([party], bills, options);
    const credit = outstanding && checkCredit(party, outstanding.total, paise(0));
    if (credit && credit.excess > 0) {
      warnings.push({ code: "OVER_CREDIT_LIMIT", ledgerId: party.id, excess: credit.excess });
    }
  }
  return warnings;
}

async function scopeMovements(scope: Scope, masters: StoredMasters, document: AnyDocument) {
  const touched = await stockMovements(scope, { documentId: document.id });
  if (touched.length === 0) return [];
  const itemIds = [...new Set(touched.map((m) => m.itemId))];
  const all = [...openingMovements(masters), ...(await stockMovements(scope, { itemIds }))];
  const places = new Set(touched.map((m) => `${m.itemId}|${m.godownId}|${m.batchId ?? ""}`));
  return negativeStock(all).filter(
    (n) => n.stillNegative && places.has(`${n.itemId}|${n.godownId}|${n.batchId ?? ""}`),
  );
}

function lifecycle<T>(result: { ok: true; value: T } | { ok: false; error: LifecycleError }): T {
  if (result.ok) return result.value;
  if (result.error.code === "VERSION_CONFLICT") throw conflict();
  throw refused([result.error]);
}

/** Posts a new document under the next number of its series. */
export async function postNew(
  scope: Scope,
  masters: StoredMasters,
  id: string,
  input: DocumentInput,
  made: MadeBy,
  devicePrefix = "",
): Promise<PostingResult> {
  const { type, date } = input.content;
  const financialYear = financialYearStart(date);
  const prefix = `${devicePrefix}${SERIES[type]}`;
  const counter = await takeNumber(scope, { type, prefix, financialYear });
  const issued = nextVoucherNumber({ prefix, financialYear, lastUsed: counter - 1 });
  if (!issued.ok) throw refused([issued.error]);
  const { number } = issued.value;
  // If anything below fails the whole transaction is undone, and the number goes back.
  const content = await toContent(scope, masters, input, { id, number });
  const draft = createDraft(content, { id, companyId: scope.companyId }, made);
  const document = lifecycle(post(draft, number)) as AnyDocument;
  await saveVersions(scope, [document], masters);
  return { document, warnings: await warningsFor(scope, masters, document) };
}

async function latest(scope: Scope, id: string): Promise<AnyDocument> {
  const [document] = await documentVersions(scope, id);
  if (!document) throw notFound();
  return document;
}

const goodsOf = (content: object) => [
  "partyLedgerId" in content ? content.partyLedgerId : undefined,
  "items" in content ? content.items : "lines" in content ? content.lines : undefined,
];

/** An order or note that other documents were made from must keep its lines. */
async function refuseIfUsed(
  scope: Scope,
  current: AnyDocument,
  masters: StoredMasters,
): Promise<void> {
  if (!["salesOrder", "purchaseOrder", "deliveryNote", "receiptNote"].includes(current.type))
    return;
  if (!("partyLedgerId" in current) || current.partyLedgerId === undefined) return;
  const { partyLedgerId } = current;
  const using = await postedDocuments(scope, ["sales", "purchase", "deliveryNote", "receiptNote"], {
    partyLedgerId,
  });
  const taken = fulfilment(using as StockDocument[], masters);
  if ([...taken.keys()].some((key) => key.startsWith(current.id))) {
    throw refused([{ code: "USED_BY_OTHER_DOCUMENTS" }]);
  }
}

export async function alterDocument(
  scope: Scope,
  masters: StoredMasters,
  id: string,
  change: { readonly version: number; readonly reason?: string; readonly input: DocumentInput },
  made: MadeBy,
): Promise<PostingResult> {
  const current = await latest(scope, id);
  if (current.version !== change.version) throw conflict();
  if (change.input.content.type !== current.type) throw refused([{ code: "TYPE_CANNOT_CHANGE" }]);
  // Closing an order short or fixing its narration is fine; changing goods already supplied is not.
  const before = JSON.stringify(goodsOf(current));
  if (JSON.stringify(goodsOf(change.input.content)) !== before)
    await refuseIfUsed(scope, current, masters);
  const content = await toContent(scope, masters, change.input, {
    id,
    number: current.number ?? "",
  });
  const document = lifecycle(
    alter(current, content, made, change.version, change.reason),
  ) as AnyDocument;
  // Numbers from Tally may repeat, so they keep their own rule when altered.
  await saveVersions(scope, [document], masters, { ownNumbers: await hasOwnNumber(scope, id) });
  return { document, warnings: await warningsFor(scope, masters, document) };
}

export async function cancelDocument(
  scope: Scope,
  masters: StoredMasters,
  id: string,
  change: { readonly version: number; readonly reason: string },
  made: MadeBy,
): Promise<PostingResult> {
  const current = await latest(scope, id);
  await refuseIfUsed(scope, current, masters);
  const document = lifecycle(cancel(current, made, change.version, change.reason));
  await saveVersions(scope, [document], masters, { ownNumbers: await hasOwnNumber(scope, id) });
  return { document, warnings: [] };
}
