// @vitest-environment node
import { writeFileSync } from "node:fs";
import { inflateRawSync, inflateSync } from "node:zlib";
import { day, openBooks, startTestApi, type TestApi } from "@distro/api/testing";
import { assembleMasters, type CompanyMasters, printedDocument, type Quantity } from "@distro/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import writeXlsxFile from "write-excel-file/node";
import { sheetOf } from "./output.ts";
import { documentPdf, printable, receiptPdf, tablePdf } from "./pdf.ts";
import type { Table } from "./table.tsx";
import { decodeTallyFile } from "./tally-file.ts";

/** The words drawn in a PDF, read back from its compressed pages. */
function wordsIn(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf);
  const text = raw.toString("latin1");
  const parts: string[] = [];
  for (const match of text.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    let page: string;
    try {
      page = inflateSync(raw.subarray(start, end)).toString("latin1");
    } catch {
      continue;
    }
    for (const [, hex] of page.matchAll(/<([0-9A-F]+)> Tj/g))
      parts.push(Buffer.from(hex ?? "", "hex").toString("latin1"));
  }
  return parts.join("\n");
}

const table: Table = {
  title: "Trial Balance",
  columns: [
    { title: "Name", kind: "text" },
    { title: "On", kind: "date" },
    { title: "Quantity", kind: "quantity" },
    { title: "Closing", kind: "balance" },
  ],
  rows: [
    { key: "a", cells: ["=HYPERLINK(1)", "2026-12-24" as never, 1500 as never, -12_345 as never] },
  ],
  totals: [{ key: "t", strong: true, cells: ["Total", undefined, undefined, 0 as never] }],
};

describe("printing", () => {
  let api: TestApi;
  let masters: CompanyMasters;
  let books: Awaited<ReturnType<typeof openBooks>>;
  beforeAll(async () => {
    api = await startTestApi();
    books = await openBooks(api.browser().client, "print@example.com");
    const { company, records } = await books.company.masters();
    masters = assembleMasters(company, records);
  });
  afterAll(() => api.close());
  const sell = (pieces: number) => {
    const { customer, sales, soap, pcs, main } = books.ids;
    const line = {
      lineId: crypto.randomUUID(),
      itemId: soap,
      unitId: pcs,
      godownId: main,
      quantity: (pieces * 1000) as Quantity,
      rate: 800_000 as never,
    };
    const content = {
      type: "sales" as const,
      date: day("2026-10-24"),
      partyLedgerId: customer,
      tradingLedgerId: sales,
      items: [line],
    };
    return books.company.post(
      crypto.randomUUID(),
      { form: "invoice", content },
      crypto.randomUUID(),
    );
  };

  it("puts what Rule 46 asks for on all three copies of a tax invoice", async () => {
    const saved = await sell(12);
    const printed = printedDocument(saved.document as never, masters);
    if (!printed) throw new Error("Not printed");
    const pdf = await documentPdf({
      ...printed,
      terms: "Bank: Example Bank, A/c 0000. Goods once sold are not taken back.",
    });
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, pdf);
    const words = wordsIn(pdf);
    for (const copy of printed.copies) expect(words).toContain(copy);
    for (const word of [
      "TAX INVOICE",
      printed.number,
      printed.supplier.name,
      printed.supplier.gstin,
      printed.recipient.name,
      "CGST",
      printed.totalInWords.slice(0, 30),
      "Authorised signatory",
    ]) {
      expect(words).toContain(word);
    }
  });

  it("continues a long invoice on more pages, and survives a damaged logo", async () => {
    const saved = await sell(1);
    const printed = printedDocument(saved.document as never, masters);
    if (!printed) throw new Error("Not printed");
    const [line] = printed.lines;
    if (!line) throw new Error("No line");
    const long = {
      ...printed,
      logo: "data:image/png;base64,AAAA",
      lines: Array.from({ length: 90 }, (_, i) => ({
        ...line,
        description: `Item ${i} ${"long name ".repeat(6)}`,
      })),
    };
    const words = wordsIn(await documentPdf(long, ["ORIGINAL FOR RECIPIENT"]));
    expect(words).toContain("Page 2 of");
    expect(words).toContain("Item 89 ");
  });

  it("writes letters the font does not have as question marks instead of failing", async () => {
    expect(printable("₹ 5 – राम’s\n\tshop")).toBe("Rs. 5 – ???'s shop");
    const pdf = await receiptPdf({
      title: "Receipt",
      company: { name: "राम Traders", state: "" },
      number: "R/1",
      date: "24-12-2026",
      cancelled: true,
      parties: [{ name: "शाम", amount: 100 as never, settles: "" }],
      account: "Cash",
      total: 100 as never,
    });
    expect(wordsIn(pdf)).toContain("RECEIPT (CANCELLED)");
  });

  it("prints any table with its totals", async () => {
    const words = wordsIn(await tablePdf(table, "Made Up"));
    for (const word of ["Made Up", "Trial Balance", "24-12-2026", "1.5", "123.45 Cr", "Total"])
      expect(words).toContain(word);
  });
});

describe("Excel", () => {
  it("keeps numbers as numbers, and never lets a name become a formula", async () => {
    const buffer = await writeXlsxFile(sheetOf(table, "Made Up") as never, {
      sheet: "Report",
    }).toBuffer();
    const sheet = unzip(buffer, "xl/worksheets/sheet1.xml");
    expect(sheet).toContain("<v>1.5</v>");
    expect(sheet).toContain("<v>-123.45</v>");
    expect(sheet).not.toContain("<f>");
    expect(unzip(buffer, "xl/sharedStrings.xml")).toContain("=HYPERLINK(1)");
  });
});

/** Reads one file from a zip archive by its central directory. */
function unzip(zip: Buffer, name: string): string {
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1")) + 16);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [size, nameLength, extra, comment, local] = [
      zip.readUInt32LE(at + 20),
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
      zip.readUInt16LE(at + 32),
      zip.readUInt32LE(at + 42),
    ];
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return (zip.readUInt16LE(at + 10) === 0 ? data : inflateRawSync(data)).toString("utf8");
    }
    at += 46 + nameLength + extra + comment;
  }
  throw new Error(`No ${name}`);
}

describe("files from Tally", () => {
  it("are read whether they are UTF-8 or UTF-16, with or without a mark", () => {
    const xml = "<ENVELOPE>राम</ENVELOPE>";
    const utf16 = Buffer.from(xml, "utf16le");
    expect(decodeTallyFile(Buffer.from(xml))).toBe(xml);
    expect(
      decodeTallyFile(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(xml)])),
    ).toBe(xml);
    expect(decodeTallyFile(utf16)).toBe(xml);
    expect(decodeTallyFile(Buffer.concat([Buffer.from([0xff, 0xfe]), utf16]))).toBe(xml);
    expect(
      decodeTallyFile(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16).swap16()])),
    ).toBe(xml);
  });
});
