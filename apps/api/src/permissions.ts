/** What each role may do. The API enforces this on every request; the apps use it to hide things. */

import type { MasterKind } from "@distro/core";
import type { DocumentType, Role } from "@distro/db";

export type { Role };

const ACCOUNTING = [
  "sales",
  "purchase",
  "receipt",
  "payment",
  "journal",
  "contra",
  "creditNote",
  "debitNote",
] as const;
const STOCK = ["stockJournal", "physicalStock", "deliveryNote", "receiptNote"] as const;
const ORDERS = ["salesOrder", "purchaseOrder"] as const;
export const DOCUMENT_TYPES = [
  ...ACCOUNTING,
  ...STOCK,
  ...ORDERS,
] as const satisfies readonly DocumentType[];

export const REPORT_NAMES = [
  "trialBalance",
  "profitAndLoss",
  "balanceSheet",
  "ledger",
  "cashBook",
  "bankBook",
  "outstanding",
  "stockSummary",
  "godownStock",
  "batchStock",
  "movementAnalysis",
  "negativeStock",
  "reorder",
  "pendingOrders",
  "grossProfit",
  "unbilled",
] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

export interface Permissions {
  /** Document types this role can see and create. */
  readonly view: readonly DocumentType[];
  readonly create: readonly DocumentType[];
  readonly alter: readonly DocumentType[];
  readonly cancel: readonly DocumentType[];
  /** Sees only documents they made themselves. */
  readonly ownDocumentsOnly: boolean;
  readonly editMasters: readonly MasterKind[];
  readonly reports: readonly ReportName[];
  /** Purchase cost, stock value and margins. */
  readonly seeCosts: boolean;
  readonly manageCompany: boolean;
  readonly managePeople: boolean;
  readonly exchangeWithTally: boolean;
  readonly seeAudit: boolean;
}

const ALL_MASTERS = [
  "group",
  "ledger",
  "unit",
  "stockGroup",
  "stockCategory",
  "item",
  "godown",
  "batch",
  "priceLevel",
  "price",
] as const;

const OWNER: Permissions = {
  view: DOCUMENT_TYPES,
  create: DOCUMENT_TYPES,
  alter: DOCUMENT_TYPES,
  cancel: DOCUMENT_TYPES,
  ownDocumentsOnly: false,
  editMasters: ALL_MASTERS,
  reports: REPORT_NAMES,
  seeCosts: true,
  manageCompany: true,
  managePeople: true,
  exchangeWithTally: true,
  seeAudit: true,
};
const NOTHING: Permissions = {
  view: [],
  create: [],
  alter: [],
  cancel: [],
  ownDocumentsOnly: true,
  editMasters: [],
  reports: [],
  seeCosts: false,
  manageCompany: false,
  managePeople: false,
  exchangeWithTally: false,
  seeAudit: false,
};
const DAILY = [
  "sales",
  "purchase",
  "receipt",
  "payment",
  "contra",
  "creditNote",
  "debitNote",
  ...STOCK,
  ...ORDERS,
] as const;

export const PERMISSIONS: Readonly<Record<Role, Permissions>> = {
  owner: OWNER,
  accountant: { ...OWNER, managePeople: false },
  // Enters the day's work. Cannot cancel, or see the financial statements.
  operator: {
    ...NOTHING,
    view: DAILY,
    create: DAILY,
    alter: ORDERS,
    ownDocumentsOnly: false,
    editMasters: ["ledger", "item", "batch", "stockGroup", "stockCategory", "unit"],
    reports: [
      "ledger",
      "cashBook",
      "outstanding",
      "stockSummary",
      "godownStock",
      "batchStock",
      "negativeStock",
      "reorder",
      "pendingOrders",
      "unbilled",
    ],
    seeCosts: true,
  },
  // Works in the field: books orders and collects money, and never sees costs or margins.
  salesperson: {
    ...NOTHING,
    view: ["salesOrder", "receipt"],
    create: ["salesOrder", "receipt"],
    alter: ["salesOrder"],
    reports: ["outstanding"],
  },
  // For the CA: sees everything, changes nothing.
  auditor: {
    ...OWNER,
    create: [],
    alter: [],
    cancel: [],
    editMasters: [],
    manageCompany: false,
    managePeople: false,
    exchangeWithTally: false,
  },
};
