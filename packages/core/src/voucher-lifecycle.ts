/**
 * Voucher states and versions (ADR 0004): draft -> provisional -> posted -> cancelled.
 * A posted voucher is never changed. Altering or cancelling returns a new version, and the caller
 * stores both. Nothing here mutates its input.
 */
import { type DateOnly, financialYearStart } from "./dates.ts";
import { err, ok, type Result } from "./result.ts";
import type { VoucherContent } from "./voucher.ts";

export type VoucherStatus = "draft" | "provisional" | "posted" | "cancelled";

/** Who made a version, on which device, and when. Every version carries one (R9). */
export interface MadeBy {
  readonly userId: string;
  readonly deviceId: string;
  /** Epoch milliseconds, UTC, from an injected Clock. */
  readonly at: number;
}

/** What every document has: accounting vouchers, stock vouchers and orders alike. */
export interface DocumentContent {
  readonly type: string;
  readonly date: DateOnly;
}

/** Identity, number and state, the same for every kind of document. */
export interface DocumentState {
  readonly id: string;
  readonly companyId: string;
  /** Starts at 1 and goes up by one with each alteration or cancellation. */
  readonly version: number;
  readonly status: VoucherStatus;
  /** Set when the document leaves draft; never changes or gets reused afterwards. */
  readonly number?: string;
  readonly made: MadeBy;
  /** Why the document was altered or cancelled. */
  readonly reason?: string;
}

export interface Voucher extends VoucherContent, DocumentState {}

export type LifecycleError =
  | { readonly code: "WRONG_STATUS"; readonly status: VoucherStatus }
  | { readonly code: "NUMBER_REQUIRED" }
  | { readonly code: "TYPE_CANNOT_CHANGE"; readonly from: string; readonly to: string }
  | {
      readonly code: "FINANCIAL_YEAR_CANNOT_CHANGE";
      readonly from: DateOnly;
      readonly to: DateOnly;
    }
  | { readonly code: "VERSION_CONFLICT"; readonly current: number; readonly expected: number };

type Step<V extends DocumentState> = Result<V, LifecycleError>;

/** Starts a voucher as a draft, which has no number and no effect on the books. */
export function createDraft<C extends DocumentContent>(
  content: C,
  identity: { readonly id: string; readonly companyId: string },
  made: MadeBy,
): C & DocumentState {
  return { ...content, ...identity, version: 1, status: "draft", made };
}

/** Records a numbered voucher on an offline device, waiting for the server. */
export function makeProvisional<V extends DocumentState>(voucher: V, number: string): Step<V> {
  if (voucher.status !== "draft") return err({ code: "WRONG_STATUS", status: voucher.status });
  if (number.trim() === "") return err({ code: "NUMBER_REQUIRED" });
  return ok({ ...voucher, status: "provisional", number });
}

/** Accepts a voucher into the books. A provisional voucher keeps the number it already has. */
export function post<V extends DocumentState>(voucher: V, number = voucher.number): Step<V> {
  if (voucher.status !== "draft" && voucher.status !== "provisional") {
    return err({ code: "WRONG_STATUS", status: voucher.status });
  }
  const kept = voucher.status === "provisional" ? voucher.number : number;
  if (kept === undefined || kept.trim() === "") return err({ code: "NUMBER_REQUIRED" });
  return ok({ ...voucher, status: "posted", number: kept });
}

/**
 * Replaces the content of a posted voucher by returning the next version. The ID, number and type
 * stay, and so does the financial year, because the number belongs to that year's series.
 * `expectedVersion` is the version the user was looking at; a mismatch means someone else got
 * there first.
 */
export function alter<C extends DocumentContent>(
  current: DocumentContent & DocumentState,
  content: C,
  made: MadeBy,
  expectedVersion: number,
  reason?: string,
): Result<C & DocumentState, LifecycleError> {
  if (current.status !== "posted") return err({ code: "WRONG_STATUS", status: current.status });
  if (current.version !== expectedVersion) {
    return err({ code: "VERSION_CONFLICT", current: current.version, expected: expectedVersion });
  }
  if (content.type !== current.type) {
    return err({ code: "TYPE_CANNOT_CHANGE", from: current.type, to: content.type });
  }
  if (financialYearStart(content.date) !== financialYearStart(current.date)) {
    return err({ code: "FINANCIAL_YEAR_CANNOT_CHANGE", from: current.date, to: content.date });
  }
  return ok({
    ...content,
    id: current.id,
    companyId: current.companyId,
    version: current.version + 1,
    status: "posted",
    ...(current.number === undefined ? {} : { number: current.number }),
    made,
    ...(reason === undefined ? {} : { reason }),
  });
}

/** Cancels a posted voucher. The new version keeps the number and content for the audit trail. */
export function cancel<V extends DocumentState>(
  current: V,
  made: MadeBy,
  expectedVersion: number,
  reason?: string,
): Step<V> {
  if (current.status !== "posted") return err({ code: "WRONG_STATUS", status: current.status });
  if (current.version !== expectedVersion) {
    return err({ code: "VERSION_CONFLICT", current: current.version, expected: expectedVersion });
  }
  return ok({
    ...current,
    version: current.version + 1,
    status: "cancelled",
    made,
    ...(reason === undefined ? {} : { reason }),
  });
}

/** Keeps only the latest version of each voucher, in order of first appearance. */
export function latestVersions<V extends DocumentState>(versions: Iterable<V>): V[] {
  const latest = new Map<string, V>();
  for (const v of versions) {
    const known = latest.get(v.id);
    if (!known || v.version > known.version) latest.set(v.id, v);
  }
  return [...latest.values()];
}

/**
 * The vouchers that count in the books: the latest version of each, if posted. Offline devices
 * also count their own provisional vouchers.
 */
export function effectiveVouchers<V extends DocumentState>(
  versions: Iterable<V>,
  options: { readonly includeProvisional?: boolean } = {},
): V[] {
  return latestVersions(versions).filter(
    (v) =>
      v.status === "posted" || (options.includeProvisional === true && v.status === "provisional"),
  );
}
