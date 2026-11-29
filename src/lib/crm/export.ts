import ExcelJS from "exceljs";

export interface ExportColumn {
  key: string;
  header: string;
  width?: number;
}

/**
 * Genera CSV RFC-4180 con BOM UTF-8 (compatible con acentos en Excel Windows/Mac)
 * y neutralización de inyección de fórmulas (=, +, -, @).
 */
export function buildSafeCsv(
  columns: ExportColumn[],
  rows: Record<string, unknown>[]
): string {
  const escapeCell = (raw: unknown): string => {
    let text = raw === null || raw === undefined ? "" : String(raw);
    if (/^[=+\-@\t\r]/.test(text)) {
      text = `'${text}`;
    }
    if (/[",;\n\r]/.test(text)) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  };

  const headerLine = columns.map((c) => escapeCell(c.header)).join(",");
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCell(row[c.key])).join(",")
  );
  return `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
}

/**
 * Genera un archivo XLSX corporativo Findex con ExcelJS (sin vulnerabilidades de xlsx legacy).
 */
export async function buildSafeXlsxBuffer(
  sheetName: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Findex CRM";
  workbook.created = new Date();

  const safeSheet = sheetName.replace(/[\\/*?:[\]]/g, " ").slice(0, 31) || "Reporte";
  const sheet = workbook.addWorksheet(safeSheet);

  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width ?? 22,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0D1B2A" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  for (const row of rows) {
    const sanitized: Record<string, unknown> = {};
    for (const col of columns) {
      const val = row[col.key];
      if (typeof val === "string" && /^[=+\-@\t\r]/.test(val)) {
        sanitized[col.key] = `'${val}`;
      } else {
        sanitized[col.key] = val ?? "";
      }
    }
    sheet.addRow(sanitized);
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: Math.max(1, columns.length) },
  };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
