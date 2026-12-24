/** Problems found while importing. Errors mean something was left out; warnings mean check this. */
import { TallyValueError } from "./values.ts";

export interface ImportIssue {
  readonly severity: "error" | "warning";
  readonly code: string;
  /** What it is about, such as `VOUCHER "S/12" of 20260401`. */
  readonly record: string;
  readonly detail: string;
}

export interface IssueLog {
  readonly issues: ImportIssue[];
  add(severity: ImportIssue["severity"], code: string, record: string, detail?: string): void;
  /** Runs a reader for one record; a value it cannot read becomes an error for that record only. */
  attempt<T>(record: string, read: () => T): T | undefined;
}

export function createIssueLog(): IssueLog {
  const issues: ImportIssue[] = [];
  const add: IssueLog["add"] = (severity, code, record, detail = "") => {
    issues.push({ severity, code, record, detail });
  };
  return {
    issues,
    add,
    attempt(record, read) {
      try {
        return read();
      } catch (error) {
        if (!(error instanceof TallyValueError)) throw error;
        add("error", "VALUE_NOT_READABLE", record, error.message);
        return undefined;
      }
    },
  };
}
