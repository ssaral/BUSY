import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Company, dateOnly, type IdGenerator, isInvoice } from "@distro/core";
import { describe, expect, it } from "vitest";
import { parseXml, type XmlNode } from "../xml.ts";
import { importTally, type TallyImportOptions } from "./import.ts";
import {
  formatDifferences,
  ourReports,
  readOutstanding,
  readStockSummary,
  readTrialBalance,
  reconcile,
} from "./reconcile.ts";

const file = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../../fixtures/tally/made-up/${name}`, import.meta.url)),
    "utf8",
  );
const company: Company = {
  id: "company",
  legalName: "Made Up Distributor",
  registrationType: "regular",
  gstin: "27AAAAA0000A1Z2",
  stateCode: "27",
  booksBeginOn: dateOnly("2026-04-01"),
  baseCurrency: "INR",
  features: { billWise: true, multipleGodowns: true, batches: true },
  roundInvoiceTotals: true,
};
const countingIds = (prefix: string): IdGenerator => {
  let n = 0;
  return { next: () => `${prefix}${++n}` };
};
const run = (files: string[], over: Partial<TallyImportOptions> = {}) => {
  const made = { userId: "u", deviceId: "d", at: 0 };
  const result = importTally(files, { company, ids: countingIds("id-"), made, ...over });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
};
const masters = file("masters.xml");
const vouchers = file("vouchers.xml");
const april = { from: dateOnly("2026-04-01"), to: dateOnly("2026-04-30") };
const report = (name: string): XmlNode => {
  const parsed = parseXml(file(name));
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
};
const editVouchers = (from: string, to: string) => {
  expect(vouchers).toContain(from);
  return run([masters, vouchers.replace(from, to)]);
};

describe("importing a Tally export", () => {
  const result = run([masters, vouchers]);

  it("gives exactly the expected result (golden file)", async () => {
    const { imported, vouchers: v, issues } = result;
    const own = imported.groups.filter((g) => g.predefined === undefined);
    const plain = {
      groups: own,
      ledgers: [...imported.ledgers.values()],
      units: [...imported.units.values()],
      stockGroups: [...imported.stockGroups.values()],
      godowns: [...imported.godowns.values()],
      items: [...imported.items.values()],
      batches: [...imported.batches.values()],
      ...v,
      issues,
    };
    const path = fileURLToPath(
      new URL("../../../../fixtures/tally/made-up/expected.json", import.meta.url),
    );
    await expect(`${JSON.stringify(plain, null, 2)}\n`).toMatchFileSnapshot(path);
  });

  it("reports only the optional voucher", () => {
    expect(result.issues.map((i) => i.code)).toEqual(["OPTIONAL_VOUCHER_SKIPPED"]);
  });

  it("matches Tally's reports with zero difference", () => {
    const differences = reconcile(ourReports(result.masters, result.vouchers, april), {
      trialBalance: readTrialBalance(report("trial-balance.xml")),
      stockSummary: readStockSummary(report("stock-summary.xml")),
      outstanding: readOutstanding(report("bills.xml")),
    });
    expect(formatDifferences(differences)).toBe(
      "No differences: our reports match Tally's to the paisa.",
    );
  });

  it("says which ledger differs, and by how much", () => {
    const tally = new Map(readTrialBalance(report("trial-balance.xml")));
    tally.set("Rent", 100_050 as never);
    const differences = reconcile(ourReports(result.masters, result.vouchers, april), {
      trialBalance: tally,
    });
    expect(formatDifferences(differences)).toBe(
      "trialBalance: Rent: balance is ₹1,000.00, Tally has ₹1,000.50 (off by -₹0.50)",
    );
  });

  it("gives everything the same ids when imported again", () => {
    const again = run([masters, vouchers], { known: result.externalIds, ids: countingIds("new-") });
    expect(again).toEqual(result);
    expect(again.externalIds.some((e) => e.id.startsWith("new-"))).toBe(false);
  });
});

describe("importing into a company that already has masters", () => {
  it("uses the record with the same name instead of making a second one", () => {
    const known = [{ kind: "ledger" as const, externalId: "name:rent", id: "our-rent" }];
    const result = run([masters, vouchers], { known });
    expect(result.imported.ledgers.get("our-rent")?.name).toBe("Rent");
    expect(result.externalIds).toContainEqual({
      kind: "ledger",
      externalId: "l-6",
      id: "our-rent",
    });
  });
});

describe("when Tally's data is not what we expect", () => {
  it("keeps Tally's amounts when our tax comes out differently", () => {
    const changed = run([
      masters,
      vouchers
        .replaceAll("-944.00", "-943.00")
        .replace("<AMOUNT>72.00</AMOUNT>", "<AMOUNT>71.00</AMOUNT>"),
    ]);
    const sale = changed.vouchers.vouchers[0];
    expect(changed.issues.map((i) => i.code)).toContain("TAX_DIFFERS_FROM_TALLY");
    expect(sale?.lines.map((l) => l.amount)).toEqual([94_300, 7_100, 7_200, 80_000]);
    expect(sale && isInvoice(sale) && sale.invoice.items[0]?.taxableValue).toBe(80_000);
  });

  it("leaves out a voucher that does not balance, and says so", () => {
    const changed = editVouchers(
      "<AMOUNT>1000.00</AMOUNT></ALLLEDGERENTRIES",
      "<AMOUNT>999.00</AMOUNT></ALLLEDGERENTRIES",
    );
    expect(changed.issues.find((i) => i.severity === "error")).toMatchObject({
      code: "VOUCHER_REJECTED",
      record: 'VOUCHER Payment "1" of 20260410',
    });
    expect(changed.vouchers.vouchers).toHaveLength(3);
  });

  it("names the element it cannot read and carries on with the rest", () => {
    const changed = editVouchers("<AMOUNT>-500.00</AMOUNT>", "<AMOUNT>-5oo.00</AMOUNT>");
    const [issue] = changed.issues.filter((i) => i.severity === "error");
    expect(issue).toMatchObject({
      code: "VALUE_NOT_READABLE",
      detail: 'Cannot read AMOUNT: "-5oo.00"',
    });
    expect(changed.vouchers.vouchers).toHaveLength(3);
  });

  it("counts free goods as stock moved, at the value charged", () => {
    const changed = run([masters, vouchers.replaceAll("<ACTUALQTY> 10 Pcs", "<ACTUALQTY> 12 Pcs")]);
    const sale = changed.vouchers.vouchers[0];
    expect(sale && isInvoice(sale) && sale.invoice.items[0]).toMatchObject({
      baseQuantity: 12_000,
      taxableValue: 80_000,
    });
  });
});
