/** What a new company starts with, so it can enter vouchers straight away. */
import type { Company } from "./company.ts";
import { createDefaultGroups, type PredefinedGroupKey } from "./groups.ts";
import type { IdGenerator } from "./ids.ts";
import type { Ledger, LedgerPurpose, TaxComponent } from "./ledgers.ts";
import type { MasterChange } from "./master-records.ts";

const UNITS = [
  ["Pcs", "Pieces", 0, "PCS"],
  ["Box", "Boxes", 0, "BOX"],
  ["Ctn", "Cartons", 0, "CTN"],
  ["Doz", "Dozens", 0, "DOZ"],
  ["Kg", "Kilograms", 3, "KGS"],
  ["Ltr", "Litres", 3, "LTR"],
] as const;

/** Default groups, tax and round-off ledgers, common units and one godown. */
export function newCompanyMasters(company: Company, ids: IdGenerator): MasterChange[] {
  const groups = createDefaultGroups(ids);
  const groupId = (key: PredefinedGroupKey) => groups.find((g) => g.predefined === key)?.id ?? "";
  const ledger = (name: string, group: PredefinedGroupKey, purpose?: LedgerPurpose): Ledger => ({
    id: ids.next(),
    name,
    groupId: groupId(group),
    billWise: false,
    ...(purpose ? { purpose } : {}),
  });
  const components: readonly TaxComponent[] = ["CGST", "SGST", "IGST", "CESS"];
  const taxes =
    company.registrationType === "unregistered"
      ? []
      : (["Output", "Input"] as const).flatMap((name) =>
          components.map((component) =>
            ledger(`${name} ${component}`, "dutiesTaxes", {
              kind: "tax",
              component,
              direction: name === "Output" ? "output" : "input",
            }),
          ),
        );
  const ledgers = [
    ledger("Cash", "cashInHand"),
    ledger("Sales", "salesAccounts"),
    ledger("Purchase", "purchaseAccounts"),
    ...taxes,
    ledger("Round Off", "indirectExpenses", { kind: "round-off" }),
  ];
  return [
    ...groups.map((data) => ({ kind: "group" as const, data })),
    ...ledgers.map((data) => ({ kind: "ledger" as const, data })),
    ...UNITS.map(([name, formalName, decimals, uqc]) => ({
      kind: "unit" as const,
      data: { kind: "simple" as const, id: ids.next(), name, formalName, decimals, uqc },
    })),
    {
      kind: "godown",
      data: {
        id: ids.next(),
        name: "Main Location",
        parentId: null,
        isDefault: true,
        thirdParty: false,
      },
    },
  ];
}
