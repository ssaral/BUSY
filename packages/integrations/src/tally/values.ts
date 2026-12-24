/** Converting single Tally values. All of Tally's own conventions are handled here and nowhere else. */
import {
  addDays,
  type DateOnly,
  dateParts,
  formatFixed,
  formatQuantity,
  formatRate,
  negate,
  type Paise,
  parseDateOnly,
  parseQuantity,
  parseRate,
  parseRupees,
  type Quantity,
  type Rate,
  type Result,
  type Side,
} from "@distro/core";
import { textOf, type XmlNode } from "../xml.ts";

/** A value that could not be read. Thrown while reading one record and turned into an issue. */
export class TallyValueError extends Error {
  readonly tag: string;
  readonly input: string;
  constructor(tag: string, input: string) {
    super(`Cannot read ${tag}: "${input}"`);
    this.tag = tag;
    this.input = input;
  }
}

function must<T>(result: Result<T, unknown>, tag: string, input: string): T {
  if (!result.ok) throw new TallyValueError(tag, input);
  return result.value;
}

/** "Yes" and "No" fields. Missing means no. */
export function flag(node: XmlNode, tag: string): boolean {
  return textOf(node, tag)?.toLowerCase() === "yes";
}

/** An amount as Tally stores it: negative means debit. */
export function amount(node: XmlNode, tag: string): Paise | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  // Tally pads some amounts with zeros past the paisa; those are harmless.
  return must(parseRupees(text.replace(/(\.\d\d)0+$/, "$1")), tag, text);
}

/** Splits a Tally amount into our side and positive amount. */
export function toSide(tallyAmount: Paise): { side: Side; amount: Paise } {
  return tallyAmount < 0
    ? { side: "Dr", amount: negate(tallyAmount) }
    : { side: "Cr", amount: tallyAmount };
}

/** Our side and amount as Tally's signed text. */
export function fromSide(side: Side, value: Paise): string {
  return formatFixed(side === "Dr" ? -value : value, 2, 2);
}

/** A date written YYYYMMDD. */
export function date(node: XmlNode, tag: string): DateOnly | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  const iso = /^\d{8}$/.test(text)
    ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}`
    : text;
  return must(parseDateOnly(iso), tag, text);
}

export const formatTallyDate = (value: DateOnly): string => value.replaceAll("-", "");

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A period or date such as "30 Days", "2 Months" or "31-Dec-2027", counted from a start date. */
export function periodEnd(node: XmlNode, tag: string, from: DateOnly): DateOnly | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  const period = /^(\d{1,5})\s*(day|week|month|year)s?$/i.exec(text);
  if (period) {
    const count = Number(period[1]);
    const unit = period[2]?.toLowerCase();
    if (unit === "day" || unit === "week") return addDays(from, unit === "day" ? count : count * 7);
    const { year, month, day } = dateParts(from);
    const months = year * 12 + month - 1 + (unit === "year" ? count * 12 : count);
    return lastValidDay(Math.floor(months / 12), (months % 12) + 1, day, tag, text);
  }
  const written = /^(\d{1,2})[- ]([a-z]{3})[a-z]*[- ](\d{2}|\d{4})$/i.exec(text);
  if (written) {
    const month = MONTHS.indexOf((written[2] ?? "").toLowerCase()) + 1;
    const year = Number(written[3]) + (written[3]?.length === 2 ? 2000 : 0);
    return lastValidDay(year, month, Number(written[1]), tag, text);
  }
  return date(node, tag);
}

function lastValidDay(
  year: number,
  month: number,
  day: number,
  tag: string,
  text: string,
): DateOnly {
  const pad = (n: number, length = 2) => String(n).padStart(length, "0");
  for (let d = day; d > Math.max(day - 4, 0); d--) {
    const parsed = parseDateOnly(`${pad(year, 4)}-${pad(month)}-${pad(d)}`);
    if (parsed.ok) return parsed.value;
  }
  throw new TallyValueError(tag, text);
}

/** Whole days in a credit period such as "30 Days". */
export function creditDays(node: XmlNode, tag: string): number | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  const match = /^(\d{1,5})(\s*days?)?$/i.exec(text);
  if (!match) throw new TallyValueError(tag, text);
  return Number(match[1]);
}

export interface QuantityWithUnit {
  readonly quantity: Quantity;
  readonly unit: string;
}

/** A quantity such as "10 Pcs". For "24 Pcs = 2 Box" the first part is used. */
export function quantityWithUnit(node: XmlNode, tag: string): QuantityWithUnit | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  const first = text.split("=")[0]?.trim() ?? "";
  const match = /^(-?[\d,]+(?:\.\d+)?)\s*(.*)$/.exec(first);
  // "2 Box 5 Pcs" is a compound quantity, which we do not read yet.
  if (!match || /\s\d/.test(match[2] ?? "")) throw new TallyValueError(tag, text);
  const digits = (match[1] ?? "").replaceAll(",", "").replace(/(\.\d{3})0+$/, "$1");
  return { quantity: must(parseQuantity(digits), tag, text), unit: match[2] ?? "" };
}

/** A price such as "125.00/Pcs". */
export function rateWithUnit(
  node: XmlNode,
  tag: string,
): { readonly rate: Rate; readonly unit: string } | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  const slash = text.indexOf("/");
  const price = (slash < 0 ? text : text.slice(0, slash)).trim().replaceAll(",", "");
  const parsed = parseRate(price.replace(/(\.\d{4})0+$/, "$1"));
  return { rate: must(parsed, tag, text), unit: slash < 0 ? "" : text.slice(slash + 1).trim() };
}

/** A percentage in basis points: "18" is 1800. */
export function percentBp(node: XmlNode, tag: string): number | undefined {
  const text = textOf(node, tag);
  if (text === undefined) return undefined;
  const match = /^(\d{1,3})(?:\.(\d{1,2})0*)?\s*%?$/.exec(text);
  if (!match) throw new TallyValueError(tag, text);
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export const formatPercent = (bp: number): string => formatFixed(bp, 2);
export const formatTallyQuantity = (value: Quantity, unit: string): string =>
  ` ${formatQuantity(value)} ${unit}`.trimStart();
export const formatTallyRate = (value: Rate, unit: string): string =>
  `${formatRate(value)}/${unit}`;

/** Tally writes "Not Applicable", "Primary" and similar for "none" on reference fields. */
export function reference(node: XmlNode, tag: string): string | undefined {
  const text = textOf(node, tag);
  return text === undefined || /^(not applicable|primary|any|end of list)$/i.test(text)
    ? undefined
    : text;
}
