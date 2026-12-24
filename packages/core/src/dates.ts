/**
 * Date-only values and the Indian financial year (docs/RULES.md R17). Dates are `YYYY-MM-DD`
 * text with no time zone, so they compare and sort correctly with `<` and `>`.
 */
import { err, ok, type Result } from "./result.ts";

declare const dateBrand: unique symbol;

/** A real calendar date as `YYYY-MM-DD`. Create with `dateOnly()` or `parseDateOnly()`. */
export type DateOnly = string & { readonly [dateBrand]: true };

export interface Period {
  readonly from: DateOnly;
  /** Inclusive. */
  readonly to: DateOnly;
}

export interface DateParts {
  readonly year: number;
  /** 1 to 12 */
  readonly month: number;
  readonly day: number;
}

export type DateParseError = { readonly code: "INVALID_DATE"; readonly input: string };

const FY_START_MONTH = 4;
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

const pad = (value: number, length = 2) => value.toString().padStart(length, "0");

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month (1 to 12). */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function isRealDate({ year, month, day }: DateParts): boolean {
  return (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= 1 &&
    year <= 9999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

/** Builds a date from parts. Throws if the date does not exist. */
export function dateFromParts(year: number, month: number, day: number): DateOnly {
  if (!isRealDate({ year, month, day })) {
    throw new RangeError(`Not a real date: ${year}-${month}-${day}`);
  }
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}` as DateOnly;
}

/** Reads strict `YYYY-MM-DD` text, refusing dates that do not exist (such as 30 February). */
export function parseDateOnly(input: string): Result<DateOnly, DateParseError> {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (match) {
    const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    if (isRealDate(parts)) return ok(input as DateOnly);
  }
  return err({ code: "INVALID_DATE", input });
}

/** Like `parseDateOnly` but throws. For literals and data already validated. */
export function dateOnly(input: string): DateOnly {
  const parsed = parseDateOnly(input);
  if (!parsed.ok) throw new RangeError(`Not a real date: ${input}`);
  return parsed.value;
}

export function dateParts(date: DateOnly): DateParts {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

/** Days since 1970-01-01 (negative before it), by the standard civil-calendar algorithm. */
export function toDayNumber(date: DateOnly): number {
  const { year, month, day } = dateParts(date);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

/** The inverse of `toDayNumber`. */
export function fromDayNumber(dayNumber: number): DateOnly {
  const z = dayNumber + 719_468;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return dateFromParts(yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day);
}

export function addDays(date: DateOnly, days: number): DateOnly {
  return fromDayNumber(toDayNumber(date) + days);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: DateOnly, to: DateOnly): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** The calendar date in India (UTC+05:30, no daylight saving) at a UTC instant. */
export function dateInIndia(epochMs: number): DateOnly {
  return fromDayNumber(Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS));
}

/** The calendar year in which the date's financial year starts (January 2027 -> 2026). */
export function financialYearStart(date: DateOnly): number {
  const { year, month } = dateParts(date);
  return month >= FY_START_MONTH ? year : year - 1;
}

/** 1 April to 31 March for the financial year starting in `startYear`. */
export function financialYearPeriod(startYear: number): Period {
  return { from: dateFromParts(startYear, 4, 1), to: dateFromParts(startYear + 1, 3, 31) };
}

/** "2026-27" for the financial year starting in 2026. */
export function financialYearLabel(startYear: number): string {
  return `${pad(startYear, 4)}-${pad((startYear + 1) % 100)}`;
}

/** "26-27" for the financial year starting in 2026. Used inside voucher numbers. */
export function financialYearShortLabel(startYear: number): string {
  return `${pad(startYear % 100)}-${pad((startYear + 1) % 100)}`;
}

/** The calendar month containing the date. */
export function monthPeriod(date: DateOnly): Period {
  const { year, month } = dateParts(date);
  return {
    from: dateFromParts(year, month, 1),
    to: dateFromParts(year, month, daysInMonth(year, month)),
  };
}

/** The financial-year quarter containing the date: April-June, July-September and so on. */
export function quarterPeriod(date: DateOnly): Period {
  const { year, month } = dateParts(date);
  const first = Math.floor((month - 1) / 3) * 3 + 1;
  return {
    from: dateFromParts(year, first, 1),
    to: dateFromParts(year, first + 2, daysInMonth(year, first + 2)),
  };
}

export function isWithin(date: DateOnly, period: Period): boolean {
  return date >= period.from && date <= period.to;
}

/** Displays a date as DD-MM-YYYY. */
export function formatDate(date: DateOnly): string {
  return `${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}`;
}

/**
 * Reads a date the way an accountant types it: `11-12`, `11/12/26`, `11.12.2026` or `11`.
 * Missing parts come from the financial year or month of `today`: a date without a year falls
 * inside the current financial year, so `5-1` typed in December means next January.
 */
export function parseTypedDate(input: string, today: DateOnly): Result<DateOnly, DateParseError> {
  const text = input.trim();
  const iso = parseDateOnly(text);
  if (iso.ok) return iso;
  const match = /^(\d{1,2})(?:[-/. ](\d{1,2})(?:[-/. ](\d{2}|\d{4}))?)?$/.exec(text);
  if (!match) return err({ code: "INVALID_DATE", input });
  const now = dateParts(today);
  const day = Number(match[1]);
  const month = match[2] === undefined ? now.month : Number(match[2]);
  const fyStart = financialYearStart(today);
  const typedYear = match[3];
  const year =
    typedYear === undefined
      ? month >= FY_START_MONTH
        ? fyStart
        : fyStart + 1
      : typedYear.length === 2
        ? 2000 + Number(typedYear)
        : Number(typedYear);
  return isRealDate({ year, month, day })
    ? ok(dateFromParts(year, month, day))
    : err({ code: "INVALID_DATE", input });
}
