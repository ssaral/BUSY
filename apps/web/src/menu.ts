/** Every screen the user may open, for the Gateway and "Go to". */
import type { MasterKind } from "@distro/core";
import type { MenuItem } from "@distro/ui";
import { DOCUMENT_NAMES, DOCUMENTS } from "./documents.ts";
import { MASTER_NAMES } from "./masters/master-dialog.tsx";
import { REPORT_KEYS, REPORTS } from "./report-tables.ts";
import type { Workspace } from "./workspace.tsx";

/** The id of each item is its path inside the company. */
export function menuFor({ may }: Pick<Workspace, "may">): MenuItem[] {
  const accounts = DOCUMENT_NAMES.filter((t) => may.create.includes(t));
  return [
    ...accounts.map((t) => ({
      id: `/new/${t}`,
      label: DOCUMENTS[t].name,
      keys: DOCUMENTS[t].keys,
      section: "Vouchers",
    })),
    ...(may.view.length > 0
      ? [{ id: "/day-book", label: "Day Book", keys: "Alt+B", section: "Vouchers" }]
      : []),
    ...REPORT_KEYS.filter((r) => may.reports.includes(REPORTS[r].report)).map((r) => ({
      id: `/report/${r}`,
      label: REPORTS[r].name,
      section: REPORTS[r].section,
    })),
    ...(Object.keys(MASTER_NAMES) as MasterKind[])
      .filter((k) => may.editMasters.includes(k) || may.seeAudit)
      .map((k) => ({
        id: `/masters/${k}`,
        label:
          k === "batch"
            ? "Batches"
            : k === "stockCategory"
              ? "Stock Categories"
              : `${MASTER_NAMES[k]}s`,
        section: "Masters",
      })),
    ...(may.manageCompany
      ? [{ id: "/company", label: "Company Settings", section: "Company" }]
      : []),
    ...(may.managePeople
      ? [{ id: "/people", label: "People and Devices", section: "Company" }]
      : []),
    ...(may.exchangeWithTally
      ? [{ id: "/tally", label: "Tally Import and Export", section: "Company" }]
      : []),
    ...(may.seeAudit ? [{ id: "/audit", label: "Audit Trail", section: "Company" }] : []),
  ];
}
