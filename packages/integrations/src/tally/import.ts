/** Reading a whole Tally export: one or more XML files for one company. */
import {
  type Company,
  err,
  type IdGenerator,
  type MadeBy,
  type Masters,
  ok,
  type Result,
} from "@distro/core";
import { element, parseXml, type XmlError } from "../xml.ts";
import { createIdLinker, type ExternalId } from "./external-ids.ts";
import { type ImportedMasters, importMasters } from "./import-masters.ts";
import { type ImportedVouchers, importVouchers } from "./import-vouchers.ts";
import { createIssueLog, type ImportIssue } from "./issues.ts";

export interface TallyImport {
  readonly masters: Masters;
  readonly imported: ImportedMasters;
  readonly vouchers: ImportedVouchers;
  readonly issues: readonly ImportIssue[];
  /** Save these and pass them to the next import, so the same objects keep the same ids. */
  readonly externalIds: readonly ExternalId[];
}

export interface TallyImportOptions {
  readonly company: Company;
  readonly ids: IdGenerator;
  readonly made: MadeBy;
  readonly known?: Iterable<ExternalId>;
}

/**
 * Imports masters and vouchers from the text of one or more exports. Anything that cannot be read
 * is reported in `issues` and never silently changed.
 */
export function importTally(
  files: readonly string[],
  options: TallyImportOptions,
): Result<TallyImport, XmlError> {
  const roots = [];
  for (const file of files) {
    const parsed = parseXml(file);
    if (!parsed.ok) return err(parsed.error);
    roots.push(parsed.value);
  }
  const { company, ids, made } = options;
  const root = element("FILES", roots);
  const linker = createIdLinker(options.known ?? [], ids);
  const log = createIssueLog();
  const { masters: imported, batchFor } = importMasters(root, company, linker, log);
  const vouchers = importVouchers(root, company, imported, batchFor, linker, log, made);
  const { tree, ledgers, units, items, godowns, batches } = imported;
  return ok({
    masters: { company, tree, ledgers, units, items, godowns, batches },
    imported,
    vouchers,
    issues: log.issues,
    externalIds: linker.all(),
  });
}
