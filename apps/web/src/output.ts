/** Files made in the browser and handed to the user. */
import type { Table } from "./table.tsx";

export function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  // Names come from document numbers, which contain slashes.
  link.download = name.replace(/[^\w.() -]+/g, "-");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const pdfBlob = (bytes: Uint8Array): Blob =>
  new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });

/** Excel cells: numbers stay numbers, and text can never be read as a formula. */
export function sheetOf(table: Table, company: string) {
  const heading = (value: string) => [{ value, type: String, fontWeight: "bold" as const }];
  const cells = (row: Table["rows"][number]) =>
    table.columns.map((c, i) => {
      const value = row.cells[i];
      const style = row.strong ? { fontWeight: "bold" as const } : {};
      if (value === undefined || value === "") return null;
      if (c.kind === "text")
        return {
          value: `${"    ".repeat(i === 0 ? (row.level ?? 0) : 0)}${value}`,
          type: String,
          ...style,
        };
      if (c.kind === "date")
        return {
          value: new Date(`${value}T00:00:00Z`),
          type: Date,
          format: "dd-mm-yyyy",
          ...style,
        };
      if (c.kind === "quantity")
        return { value: Number(value) / 1000, type: Number, format: "#,##0.###", ...style };
      if (c.kind === "percent")
        return { value: Number(value) / 10_000, type: Number, format: "0.00%", ...style };
      return { value: Number(value) / 100, type: Number, format: "#,##0.00", ...style };
    });
  return [
    heading(company),
    heading(table.title),
    [],
    table.columns.map((c) => ({
      value: c.kind === "balance" ? `${c.title} (Dr +, Cr -)` : c.title,
      type: String,
      fontWeight: "bold" as const,
    })),
    ...table.rows.map(cells),
    ...(table.totals ?? []).map(cells),
  ];
}

export async function downloadExcel(table: Table, company: string): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const columns = table.columns.map((c, i) => ({
    width: i === 0 ? 36 : c.kind === "text" ? 22 : 16,
  }));
  await writeXlsxFile(sheetOf(table, company), { columns, sheet: "Report" }).toFile(
    `${table.title}.xlsx`,
  );
}

export async function downloadPdf(table: Table, company: string): Promise<void> {
  const { tablePdf } = await import("./pdf.ts");
  download(`${table.title}.pdf`, pdfBlob(await tablePdf(table, company)));
}
