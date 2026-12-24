import type { Migration } from "../migrate.ts";
import { N } from "../names.ts";

/** Lets the application move a company's revision on when its settings change. */
export const companyRevision: Migration = {
  id: "0002-company-revision",
  statements: [`grant update (masters_revision) on ${N.schema}.${N.company} to ${N.appRole}`],
};
