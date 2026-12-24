/** Names, shortcuts and order of every kind of document. */
import type { DocumentType } from "@distro/api";

export interface DocumentKind {
  readonly name: string;
  readonly keys: string;
  readonly form: "money" | "items" | "stock";
}

/** Shortcuts follow Tally Prime where it has one; see docs/ux/shortcuts.md. */
export const DOCUMENTS: Readonly<Record<DocumentType, DocumentKind>> = {
  contra: { name: "Contra", keys: "F4", form: "money" },
  payment: { name: "Payment", keys: "F5", form: "money" },
  receipt: { name: "Receipt", keys: "F6", form: "money" },
  journal: { name: "Journal", keys: "F7", form: "money" },
  sales: { name: "Sales", keys: "F8", form: "items" },
  purchase: { name: "Purchase", keys: "F9", form: "items" },
  creditNote: { name: "Credit Note", keys: "Alt+F6", form: "items" },
  debitNote: { name: "Debit Note", keys: "Alt+F5", form: "items" },
  salesOrder: { name: "Sales Order", keys: "Ctrl+F8", form: "items" },
  purchaseOrder: { name: "Purchase Order", keys: "Ctrl+F9", form: "items" },
  deliveryNote: { name: "Delivery Note", keys: "Alt+F8", form: "items" },
  receiptNote: { name: "Receipt Note", keys: "Alt+F9", form: "items" },
  stockJournal: { name: "Stock Journal", keys: "Alt+F7", form: "stock" },
  physicalStock: { name: "Physical Stock", keys: "Ctrl+F7", form: "stock" },
};
export const DOCUMENT_NAMES = Object.keys(DOCUMENTS) as DocumentType[];
