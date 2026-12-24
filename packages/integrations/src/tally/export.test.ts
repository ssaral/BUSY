import { dateOnly, type IdGenerator, latestVersions } from "@distro/core";
import { describe, expect, it } from "vitest";
import { sampleBooks } from "../../../core/src/sample-distributor.fixture.ts";
import { sampleStockDocuments } from "../../../core/src/sample-stock.fixture.ts";
import { itemLine, postedInvoice, postedStock, testMasters } from "../../../core/src/testing.ts";
import { type ExportableDocument, exportMasters, exportVouchers } from "./export.ts";
import { importTally } from "./import.ts";
import type { ImportedVouchers } from "./import-vouchers.ts";
import { ourReports, reconcile } from "./reconcile.ts";

const april = { from: dateOnly("2026-04-01"), to: dateOnly("2026-04-30") };
const extra = { stockGroups: new Map(), stockCategories: new Map() };
const made = { userId: "u", deviceId: "d", at: 0 };

function roundTrip(masters: typeof testMasters, documents: readonly ExportableDocument[]) {
  let n = 0;
  const ids: IdGenerator = { next: () => `new-${++n}` };
  const files = [exportMasters({ ...masters, ...extra }), exportVouchers(documents, masters)];
  const result = importTally(files, { company: masters.company, ids, made });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
const asVouchers = (documents: readonly ExportableDocument[]): ImportedVouchers => ({
  vouchers: documents.filter(
    (d) => "lines" in d && !d.type.endsWith("Order"),
  ) as ImportedVouchers["vouchers"],
  stockVouchers: documents.filter((d) => !("lines" in d)) as ImportedVouchers["stockVouchers"],
  orders: [],
});

describe("exporting to Tally and reading it back", () => {
  it("keeps every balance, stock figure and bill of the sample stock month", () => {
    const back = roundTrip(testMasters, sampleStockDocuments);
    expect(back.issues).toEqual([]);
    const before = ourReports(testMasters, asVouchers(sampleStockDocuments), april);
    expect(before.stockSummary.size).toBe(3);
    expect(reconcile(ourReports(back.masters, back.vouchers, april), before)).toEqual([]);
  });

  it("keeps every balance and bill of the sample accounting books", () => {
    const { vouchers, ...books } = sampleBooks;
    const masters = { ...testMasters, ...books };
    const latest = latestVersions(vouchers);
    const back = roundTrip(masters, latest);
    expect(back.issues.filter((i) => i.severity === "error")).toEqual([]);
    const year = { from: dateOnly("2026-04-01"), to: dateOnly("2027-03-31") };
    const before = ourReports(masters, asVouchers(latest), year);
    expect(reconcile(ourReports(back.masters, back.vouchers, year), before)).toEqual([]);
  });

  it("keeps an invoice joined to its delivery note, so stock leaves only once", () => {
    const note = postedStock({
      type: "deliveryNote",
      date: dateOnly("2026-04-05"),
      partyLedgerId: "customer",
      items: [itemLine("soap", 10, 8_000)],
    });
    const noteLine = "items" in note ? note.items[0] : undefined;
    const source = { documentId: note.id, lineId: noteLine?.lineId ?? "", kind: "note" as const };
    const invoice = postedInvoice({
      type: "sales",
      date: dateOnly("2026-04-06"),
      billRef: "S/9",
      items: [itemLine("soap", 10, 8_000, { source })],
    });
    const back = roundTrip(testMasters, [note, invoice]);
    expect(back.issues).toEqual([]);
    const { stockSummary } = ourReports(back.masters, back.vouchers, april);
    expect(stockSummary.get("soap")?.quantity).toBe(-10_000);
  });

  it("leaves out drafts and provisional documents", () => {
    const draft = { ...(sampleStockDocuments[0] as ExportableDocument), status: "draft" as const };
    expect(exportVouchers([draft], testMasters)).not.toContain("<VOUCHER ");
  });

  it("writes the expected files (golden files)", async () => {
    const path = (name: string) => `../../../../fixtures/tally/made-up/${name}`;
    await expect(`${exportMasters({ ...testMasters, ...extra })}\n`).toMatchFileSnapshot(
      path("export-masters.xml"),
    );
    const stable = sampleStockDocuments.map((d, i) => ({
      ...d,
      id: `doc-${i + 1}`,
      number: `${i + 1}`,
    }));
    await expect(
      `${exportVouchers(stable as ExportableDocument[], testMasters)}\n`,
    ).toMatchFileSnapshot(path("export-vouchers.xml"));
  });
});
