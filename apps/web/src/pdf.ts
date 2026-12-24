/** Drawing PDFs in the browser: invoices, receipts and any table. Loaded only when needed. */
import {
  amountInWords,
  formatDate,
  formatQuantity,
  formatRate,
  formatRupees,
  type Paise,
  type PrintedDocument,
  type PrintedParty,
} from "@distro/core";
import {
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { display, type Table } from "./table.tsx";

const A4 = { width: 595, height: 842 };
const MARGIN = 36;
const GREY = rgb(0.35, 0.35, 0.35);
const LINE = rgb(0.7, 0.7, 0.7);

const money = (amount: number) => formatRupees(amount as Paise, { symbol: false });

/**
 * The built-in fonts only have Western letters. Anything else is shown as "?" instead of stopping
 * the print, until a font with Indian scripts is added.
 */
export const printable = (text: string): string =>
  text
    .replace(/₹\s?/g, "Rs. ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\t\r\n]+/g, " ")
    .replace(/[^\x20-\x7e\xa1-\xff\u2013\u2014\u2022]/g, "?");

class Pen {
  readonly pdf: PDFDocument;
  readonly regular: PDFFont;
  readonly bold: PDFFont;
  page: PDFPage;
  y = 0;
  readonly width: number;
  readonly height: number;

  constructor(pdf: PDFDocument, regular: PDFFont, bold: PDFFont, landscape = false) {
    this.pdf = pdf;
    this.regular = regular;
    this.bold = bold;
    this.width = landscape ? A4.height : A4.width;
    this.height = landscape ? A4.width : A4.height;
    this.page = this.newPage();
  }
  newPage(): PDFPage {
    this.page = this.pdf.addPage([this.width, this.height]);
    this.y = this.height - MARGIN;
    return this.page;
  }
  /** Splits text to fit a width, breaking very long words. */
  wrap(text: string, width: number, size: number, font = this.regular): string[] {
    const lines: string[] = [];
    let line = "";
    const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width;
    for (let word of printable(text).split(" ")) {
      if (line !== "" && !fits(`${line} ${word}`)) {
        lines.push(line);
        line = "";
      }
      while (!fits(word) && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && !fits(word.slice(0, cut))) cut--;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = line === "" ? word : `${line} ${word}`;
    }
    return [...lines, line];
  }
  text(
    text: string,
    x: number,
    y: number,
    o: { size?: number; bold?: boolean; right?: boolean; grey?: boolean } = {},
  ): void {
    const { size = 9, bold = false, right = false, grey = false } = o;
    const font = bold ? this.bold : this.regular;
    const clean = printable(text);
    const left = right ? x - font.widthOfTextAtSize(clean, size) : x;
    this.page.drawText(clean, { x: left, y, size, font, ...(grey ? { color: GREY } : {}) });
  }
  rule(y = this.y): void {
    this.page.drawLine({
      start: { x: MARGIN, y },
      end: { x: this.width - MARGIN, y },
      thickness: 0.6,
      color: LINE,
    });
  }
  /** Writes wrapped lines and returns the y below them. */
  block(
    texts: readonly (string | undefined)[],
    x: number,
    y: number,
    width: number,
    size = 9,
  ): number {
    let at = y;
    texts.forEach((t, i) => {
      if (!t) return;
      for (const paragraph of t.split("\n")) {
        for (const line of this.wrap(paragraph, width, size, i === 0 ? this.bold : this.regular)) {
          this.text(line, x, at, { size, bold: i === 0 });
          at -= size + 3;
        }
      }
    });
    return at;
  }
}

async function start(title: string, landscape = false): Promise<Pen> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(printable(title));
  pdf.setCreator("Distro");
  return new Pen(
    pdf,
    await pdf.embedFont(StandardFonts.Helvetica),
    await pdf.embedFont(StandardFonts.HelveticaBold),
    landscape,
  );
}

interface Field {
  readonly title: string;
  readonly width: number;
  readonly right?: boolean;
}
/** A table that continues on the next page with its headings repeated. */
function grid(
  pen: Pen,
  fields: readonly Field[],
  rows: readonly { cells: readonly string[]; strong?: boolean; indent?: number }[],
  size = 8,
  onNewPage?: () => void,
): void {
  const heading = () => {
    let x = MARGIN;
    pen.y -= size + 3;
    for (const f of fields) {
      pen.text(f.title, f.right ? x + f.width - 3 : x, pen.y, {
        size,
        bold: true,
        ...(f.right ? { right: true } : {}),
      });
      x += f.width;
    }
    pen.y -= 4;
    pen.rule();
  };
  heading();
  for (const row of rows) {
    const cells = row.cells.map((c, i) => {
      const f = fields[i];
      return f
        ? pen.wrap(
            c,
            f.width - 6 - (i === 0 ? (row.indent ?? 0) : 0),
            size,
            row.strong ? pen.bold : pen.regular,
          )
        : [];
    });
    const height = Math.max(...cells.map((c) => c.length)) * (size + 2) + 3;
    if (pen.y - height < MARGIN + 20) {
      pen.newPage();
      onNewPage?.();
      heading();
    }
    let x = MARGIN;
    cells.forEach((lines, i) => {
      const f = fields[i];
      if (!f) return;
      lines.forEach((line, n) => {
        const left = x + (i === 0 ? (row.indent ?? 0) : 0);
        pen.text(line, f.right ? x + f.width - 3 : left, pen.y - (n + 1) * (size + 2), {
          size,
          ...(f.right ? { right: true } : {}),
          ...(row.strong ? { bold: true } : {}),
        });
      });
      x += f.width;
    });
    pen.y -= height;
  }
  pen.rule(pen.y - 2);
  pen.y -= 4;
}

function numberPages(pen: Pen, from = 0, label = ""): void {
  const pages = pen.pdf.getPages().slice(from);
  pages.forEach((page, i) => {
    page.drawText(printable(`${label}Page ${i + 1} of ${pages.length}`), {
      x: MARGIN,
      y: 18,
      size: 7,
      font: pen.regular,
      color: GREY,
    });
  });
}

const partyLines = (p: PrintedParty) => [
  p.name,
  p.address,
  p.gstin && `GSTIN: ${p.gstin}`,
  p.state && `State: ${p.state}`,
  [p.phone, p.email].filter(Boolean).join(", "),
];

async function embedLogo(
  pdf: PDFDocument,
  logo: string | undefined,
): Promise<PDFImage | undefined> {
  if (!logo) return undefined;
  // A damaged picture must not stop an invoice from printing.
  return (logo.startsWith("data:image/png") ? pdf.embedPng(logo) : pdf.embedJpg(logo)).catch(
    () => undefined,
  );
}

function drawInvoiceCopy(
  pen: Pen,
  d: PrintedDocument,
  copy: string,
  logo: PDFImage | undefined,
): void {
  const right = pen.width - MARGIN;
  const middle = pen.width / 2;
  if (d.cancelled) pen.text("CANCELLED", MARGIN, pen.y, { size: 14, bold: true });
  pen.text(copy, right, pen.y, { size: 7, right: true, grey: true });
  pen.y -= 18;
  pen.text(
    d.title.toUpperCase(),
    middle + pen.bold.widthOfTextAtSize(d.title.toUpperCase(), 13) / 2,
    pen.y,
    { size: 13, bold: true, right: true },
  );
  pen.y -= 18;
  let left = MARGIN;
  if (logo) {
    const { width, height } = logo.scaleToFit(70, 50);
    pen.page.drawImage(logo, { x: MARGIN, y: pen.y - height + 8, width, height });
    left += 80;
  }
  const below = pen.block(partyLines(d.supplier), left, pen.y, middle - left - 10);
  const facts: [string, string | undefined][] = [
    ["Number", d.number],
    ["Date", formatDate(d.date)],
    ["Place of supply", d.placeOfSupply],
    ["Reverse charge", d.reverseCharge ? "Yes" : "No"],
    [
      "Original invoice",
      d.original &&
        [d.original.number, d.original.date && formatDate(d.original.date)]
          .filter(Boolean)
          .join(" of "),
    ],
  ];
  let y = pen.y;
  for (const [name, value] of facts) {
    if (!value) continue;
    pen.text(name, middle + 10, y, { grey: true });
    pen.text(value, middle + 100, y, { bold: true });
    y -= 13;
  }
  pen.y = Math.min(below, y, logo ? pen.y - 55 : pen.y) - 4;
  pen.rule();
  pen.y -= 12;
  pen.text(d.title === "Delivery Challan" ? "Consignee" : "Bill to", MARGIN, pen.y, {
    size: 7,
    grey: true,
  });
  if (d.deliveryAddress) pen.text("Deliver to", middle + 10, pen.y, { size: 7, grey: true });
  pen.y -= 11;
  const buyer = pen.block(partyLines(d.recipient), MARGIN, pen.y, middle - MARGIN - 10);
  const delivery = d.deliveryAddress
    ? pen.block([d.recipient.name, d.deliveryAddress], middle + 10, pen.y, right - middle - 10)
    : pen.y;
  pen.y = Math.min(buyer, delivery) - 2;
  pen.rule();

  const taxed = d.title !== "Bill of Supply";
  const fields: Field[] = [
    { title: "#", width: 18 },
    { title: "Description", width: taxed ? 165 : 235 },
    { title: "HSN", width: 48 },
    { title: "Quantity", width: 62, right: true },
    { title: "Rate", width: 55, right: true },
    { title: "Disc", width: 35, right: true },
    { title: taxed ? "Taxable value" : "Value", width: 70, right: true },
    ...(taxed ? [{ title: "GST", width: 70, right: true }] : []),
  ];
  const percent = (bp: number) => `${bp / 100}%`;
  grid(
    pen,
    fields,
    d.lines.map((l, i) => {
      const tax = l.taxAmounts.cgst + l.taxAmounts.sgst + l.taxAmounts.igst;
      const rate =
        l.tax.taxability === "taxable"
          ? percent(l.tax.rateBp)
          : { nilRated: "Nil", exempt: "Exempt", nonGst: "Non-GST" }[l.tax.taxability];
      return {
        cells: [
          String(i + 1),
          l.batch ? `${l.description} (Batch ${l.batch})` : l.description,
          l.hsn ?? "",
          l.quantity === undefined ? "" : `${formatQuantity(l.quantity)} ${l.unit ?? ""}`,
          l.rate === undefined ? "" : formatRate(l.rate),
          l.discountBp ? percent(l.discountBp) : "",
          money(l.taxableValue),
          ...(taxed ? [tax === 0 ? rate : `${money(tax)} @ ${rate}`] : []),
        ],
      };
    }),
  );

  if (pen.y < 210) pen.newPage();
  const { charged, reverseCharge } = d.gst;
  const totals: [string, number][] = [
    [taxed ? "Taxable value" : "Value of supply", d.gst.taxableValue],
    ["CGST", charged.cgst],
    [d.stateTaxName, charged.sgst],
    ["IGST", charged.igst],
    ["Cess", charged.cess],
    ["Round off", d.roundOff],
  ];
  // The rate and amount of each tax, as Rule 46(l) and (m) ask.
  const summaryTop = pen.y - 12;
  let at = summaryTop;
  for (const row of taxed ? d.gst.summary : []) {
    if (row.taxability !== "taxable") continue;
    const half = percent(row.rateBp / 2);
    const parts = d.interState
      ? `IGST ${percent(row.rateBp)}: ${money(row.tax.igst)}`
      : `CGST ${half}: ${money(row.tax.cgst)}, ${d.stateTaxName} ${half}: ${money(row.tax.sgst)}`;
    pen.text(
      `On ${money(row.taxableValue)}: ${parts}${row.tax.cess > 0 ? `, Cess: ${money(row.tax.cess)}` : ""}`,
      MARGIN,
      at,
      { size: 8 },
    );
    at -= 11;
  }
  let line = summaryTop;
  for (const [name, value] of totals) {
    if (value === 0) continue;
    pen.text(name, right - 170, line);
    pen.text(money(value), right, line, { right: true });
    line -= 13;
  }
  pen.text("Total", right - 170, line - 2, { bold: true, size: 11 });
  pen.text(`Rs. ${money(d.total)}`, right, line - 2, { bold: true, size: 11, right: true });
  pen.y = Math.min(at, line - 18);
  pen.y = pen.block([d.totalInWords], MARGIN, pen.y, right - MARGIN) - 2;
  const owed = reverseCharge.cgst + reverseCharge.sgst + reverseCharge.igst + reverseCharge.cess;
  const notes = [
    ...d.declarations,
    owed > 0
      ? `Tax of Rs. ${money(owed)} is payable by the recipient under reverse charge.`
      : undefined,
    d.narration,
    d.terms,
  ];
  pen.y = pen.block(["", ...notes], MARGIN, pen.y, right - MARGIN, 8);
  if (pen.y < 90) pen.newPage();
  pen.text(`For ${d.supplier.name}`, right, 84, { bold: true, right: true });
  pen.text("Authorised signatory", right, 44, { size: 8, right: true, grey: true });
}

/** One PDF with every copy the rules ask for. */
export async function documentPdf(
  d: PrintedDocument,
  copies: readonly string[] = d.copies,
): Promise<Uint8Array> {
  const pen = await start(`${d.title} ${d.number}`);
  const logo = await embedLogo(pen.pdf, d.logo);
  copies.forEach((copy, i) => {
    if (i > 0) pen.newPage();
    const from = pen.pdf.getPageCount() - 1;
    drawInvoiceCopy(pen, d, copy, logo);
    numberPages(pen, from, `${d.number}, ${copy}. `);
  });
  return pen.pdf.save();
}

export interface PrintedReceipt {
  readonly title: "Receipt" | "Payment Voucher";
  readonly company: PrintedParty;
  readonly number: string;
  readonly date: string;
  readonly cancelled: boolean;
  readonly parties: readonly {
    readonly name: string;
    readonly amount: Paise;
    readonly settles: string;
  }[];
  readonly account: string;
  readonly total: Paise;
  readonly reference?: string | undefined;
  readonly narration?: string | undefined;
}

export async function receiptPdf(r: PrintedReceipt): Promise<Uint8Array> {
  const pen = await start(`${r.title} ${r.number}`);
  const right = pen.width - MARGIN;
  pen.text(
    r.cancelled ? `${r.title.toUpperCase()} (CANCELLED)` : r.title.toUpperCase(),
    right,
    pen.y - 10,
    { size: 13, bold: true, right: true },
  );
  pen.text(`${r.number}, ${r.date}`, right, pen.y - 26, { right: true });
  pen.y = pen.block(partyLines(r.company), MARGIN, pen.y - 10, 300) - 6;
  grid(
    pen,
    [
      { title: r.title === "Receipt" ? "Received from" : "Paid to", width: 200 },
      { title: "Settles", width: 220 },
      { title: "Amount", width: 100, right: true },
    ],
    r.parties.map((p) => ({ cells: [p.name, p.settles, money(p.amount)] })),
    9,
  );
  pen.y = pen.block(
    [
      `Rs. ${money(r.total)}`,
      amountInWords(r.total),
      `${r.title === "Receipt" ? "Received in" : "Paid from"} ${r.account}`,
      r.reference && `Reference: ${r.reference}`,
      r.narration,
    ],
    MARGIN,
    pen.y - 14,
    right - MARGIN,
    10,
  );
  pen.text(`For ${r.company.name}`, right, pen.y - 20, { bold: true, right: true });
  pen.text("Authorised signatory", right, pen.y - 60, { size: 8, right: true, grey: true });
  numberPages(pen);
  return pen.pdf.save();
}

/** Any list or report, with its totals. */
export async function tablePdf(table: Table, company: string): Promise<Uint8Array> {
  const landscape = table.columns.length > 6;
  const pen = await start(table.title, landscape);
  const number = (kind: string) => kind !== "text" && kind !== "date";
  const share = table.columns.map((c, i) => (i === 0 ? 2.6 : c.kind === "text" ? 1.6 : 1.1));
  const unit = (pen.width - 2 * MARGIN) / share.reduce((a, b) => a + b, 0);
  const title = () => {
    pen.text(company, MARGIN, pen.y, { size: 11, bold: true });
    pen.text(table.title, MARGIN, pen.y - 14, { size: 9 });
    pen.y -= 20;
  };
  title();
  const rows = [...table.rows, ...(table.totals ?? [])].map((r) => ({
    cells: table.columns.map((c, i) => display(c.kind, r.cells[i])),
    strong: r.strong ?? false,
    indent: (r.level ?? 0) * 8,
  }));
  grid(
    pen,
    table.columns.map((c, i) => ({
      title: c.title,
      width: (share[i] ?? 1) * unit,
      right: number(c.kind),
    })),
    rows,
    8,
    title,
  );
  numberPages(pen);
  return pen.pdf.save();
}
