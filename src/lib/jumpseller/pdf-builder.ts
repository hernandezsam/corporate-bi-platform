/**
 * Generador corporativo de reportes PDF (PDF 1.4, A4 Horizontal, multipágina)
 * sin dependencias externas pesadas. Soporta acentos españoles (WinAnsiEncoding).
 */

export interface PdfColumn {
  key: string;
  label: string;
  widthWeight?: number;
  align?: "left" | "right";
}

export interface PdfTableInput {
  title: string;
  subtitle: string;
  organizationName: string;
  generatedAt: string;
  summaryItems?: { label: string; value: string }[];
  columns: PdfColumn[];
  rows: Record<string, string | number | null | undefined>[];
}

// Convierte texto Unicode a bytes WinAnsiEncoding (Latin-1) escapados para literales PDF (...)
function encodePdfText(input: string): string {
  const normalized = input
    .replace(/\u2014|\u2013/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/\u2212/g, "-")
    .replace(/[\r\n\t]+/g, " ")
    .trim();

  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 0x28) out += "\\(";
    else if (code === 0x29) out += "\\)";
    else if (code === 0x5c) out += "\\\\";
    else if (code >= 0x20 && code <= 0x7e) out += normalized[i];
    else if (code >= 0xa0 && code <= 0xff) {
      out += `\\${code.toString(8).padStart(3, "0")}`;
    } else {
      out += "?";
    }
  }
  return out;
}

function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 3) return text.slice(0, Math.max(1, maxChars));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 3)}...`;
}

export function buildCorporateTablePdf(input: PdfTableInput): Buffer {
  const PAGE_W = 842; // A4 landscape
  const PAGE_H = 595;
  const MARGIN_X = 28;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const HEADER_BAR_H = 44;
  const TABLE_HEADER_H = 20;
  const ROW_H = 16;
  const FOOTER_H = 24;

  const cols = input.columns.slice(0, 12);
  const totalWeight = cols.reduce((s, c) => s + (c.widthWeight ?? 1), 0) || 1;
  const colWidths = cols.map((c) => ((c.widthWeight ?? 1) / totalWeight) * CONTENT_W);

  const summaryItems = input.summaryItems ?? [];
  const firstPageExtraTop = summaryItems.length > 0 ? 34 : 10;

  const maxRowsFirstPage = Math.max(
    5,
    Math.floor(
      (PAGE_H - HEADER_BAR_H - 22 - firstPageExtraTop - TABLE_HEADER_H - FOOTER_H - 12) /
        ROW_H
    )
  );
  const maxRowsNextPage = Math.max(
    5,
    Math.floor((PAGE_H - HEADER_BAR_H - 26 - TABLE_HEADER_H - FOOTER_H - 12) / ROW_H)
  );

  // Paginar filas
  const pagesData: Record<string, string | number | null | undefined>[][] = [];
  if (input.rows.length === 0) {
    pagesData.push([]);
  } else {
    let idx = 0;
    pagesData.push(input.rows.slice(idx, idx + maxRowsFirstPage));
    idx += maxRowsFirstPage;
    while (idx < input.rows.length) {
      pagesData.push(input.rows.slice(idx, idx + maxRowsNextPage));
      idx += maxRowsNextPage;
    }
  }

  const totalPages = pagesData.length;
  const pageStreams: string[] = [];

  for (let p = 0; p < totalPages; p++) {
    const cmds: string[] = [];
    const isFirst = p === 0;

    // Barra superior corporativa (#0D1B2A)
    cmds.push("0.051 0.106 0.165 rg");
    cmds.push(`0 ${PAGE_H - HEADER_BAR_H} ${PAGE_W} ${HEADER_BAR_H} re f`);
    // Acento turquesa (#159F91)
    cmds.push("0.082 0.624 0.569 rg");
    cmds.push(`0 ${PAGE_H - HEADER_BAR_H - 3} ${PAGE_W} 3 re f`);

    // Título y empresa en cabecera
    cmds.push("1 1 1 rg");
    cmds.push(
      `BT /F2 12 Tf ${MARGIN_X} ${PAGE_H - 20} Td (${encodePdfText(
        truncateText(input.title, 88)
      )}) Tj ET`
    );
    cmds.push("0.82 0.90 0.94 rg");
    cmds.push(
      `BT /F1 8 Tf ${MARGIN_X} ${PAGE_H - 34} Td (${encodePdfText(
        truncateText(`${input.organizationName}  |  ${input.subtitle}`, 125)
      )}) Tj ET`
    );
    cmds.push(
      `BT /F1 8 Tf ${PAGE_W - MARGIN_X - 150} ${PAGE_H - 20} Td (${encodePdfText(
        `Emitido: ${input.generatedAt}`
      )}) Tj ET`
    );

    let y = PAGE_H - HEADER_BAR_H - 18;

    // Banda de KPIs resumen en primera página
    if (isFirst && summaryItems.length > 0) {
      cmds.push("0.945 0.969 0.980 rg");
      cmds.push(`${MARGIN_X} ${y - 24} ${CONTENT_W} 24 re f`);
      cmds.push("0.85 0.89 0.92 RG 0.5 w");
      cmds.push(`${MARGIN_X} ${y - 24} ${CONTENT_W} 24 re S`);

      const cellW = CONTENT_W / Math.min(summaryItems.length, 5);
      summaryItems.slice(0, 5).forEach((item, i) => {
        const x = MARGIN_X + i * cellW + 8;
        cmds.push("0.35 0.42 0.50 rg");
        cmds.push(
          `BT /F1 7 Tf ${x.toFixed(1)} ${y - 9} Td (${encodePdfText(
            truncateText(item.label, 28)
          )}) Tj ET`
        );
        cmds.push("0.051 0.106 0.165 rg");
        cmds.push(
          `BT /F2 8.5 Tf ${x.toFixed(1)} ${y - 20} Td (${encodePdfText(
            truncateText(item.value, 28)
          )}) Tj ET`
        );
      });
      y -= 34;
    }

    // Cabecera de tabla
    cmds.push("0.051 0.106 0.165 rg");
    cmds.push(`${MARGIN_X} ${y - TABLE_HEADER_H} ${CONTENT_W} ${TABLE_HEADER_H} re f`);

    let colX = MARGIN_X;
    cmds.push("1 1 1 rg");
    for (let c = 0; c < cols.length; c++) {
      const col = cols[c];
      const w = colWidths[c];
      const maxChars = Math.max(4, Math.floor((w - 8) / 4.5));
      const label = truncateText(col.label, maxChars);
      cmds.push(
        `BT /F2 7.5 Tf ${(colX + 4).toFixed(1)} ${(y - 13).toFixed(1)} Td (${encodePdfText(
          label
        )}) Tj ET`
      );
      colX += w;
    }
    y -= TABLE_HEADER_H;

    // Filas de datos
    const pageRows = pagesData[p];
    if (pageRows.length === 0) {
      cmds.push("0.45 0.50 0.56 rg");
      cmds.push(
        `BT /F1 9 Tf ${MARGIN_X + 8} ${(y - 20).toFixed(1)} Td (${encodePdfText(
          "Sin registros para los filtros seleccionados."
        )}) Tj ET`
      );
    } else {
      for (let r = 0; r < pageRows.length; r++) {
        const row = pageRows[r];
        if (r % 2 === 1) {
          cmds.push("0.972 0.980 0.988 rg");
          cmds.push(`${MARGIN_X} ${(y - ROW_H).toFixed(1)} ${CONTENT_W} ${ROW_H} re f`);
        }
        cmds.push("0.90 0.92 0.94 RG 0.4 w");
        cmds.push(
          `${MARGIN_X} ${(y - ROW_H).toFixed(1)} m ${MARGIN_X + CONTENT_W} ${(y - ROW_H).toFixed(1)} l S`
        );

        let rx = MARGIN_X;
        cmds.push("0.12 0.16 0.22 rg");
        for (let c = 0; c < cols.length; c++) {
          const col = cols[c];
          const w = colWidths[c];
          const raw = row[col.key];
          const valStr =
            raw === null || raw === undefined || raw === "" ? "-" : String(raw);
          const maxChars = Math.max(4, Math.floor((w - 8) / 4.2));
          const display = truncateText(valStr, maxChars);
          cmds.push(
            `BT /F1 7.2 Tf ${(rx + 4).toFixed(1)} ${(y - 11.5).toFixed(1)} Td (${encodePdfText(
              display
            )}) Tj ET`
          );
          rx += w;
        }
        y -= ROW_H;
      }
    }

    // Pie de página
    cmds.push("0.85 0.88 0.91 RG 0.5 w");
    cmds.push(`${MARGIN_X} ${FOOTER_H} m ${PAGE_W - MARGIN_X} ${FOOTER_H} l S`);
    cmds.push("0.45 0.50 0.56 rg");
    cmds.push(
      `BT /F1 7.5 Tf ${MARGIN_X} 11 Td (${encodePdfText(
        "JUMPSELLER - Gestión Integral de Tienda Online | Reporte Corporativo"
      )}) Tj ET`
    );
    cmds.push(
      `BT /F1 7.5 Tf ${PAGE_W - MARGIN_X - 80} 11 Td (${encodePdfText(
        `Página ${p + 1} de ${totalPages}`
      )}) Tj ET`
    );

    pageStreams.push(cmds.join("\n"));
  }

  // Ensamblar objetos PDF 1.4
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
  // Luego por cada página: Page obj (5 + 2*i) y Content stream obj (6 + 2*i)
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  for (let i = 0; i < totalPages; i++) {
    pageObjNums.push(5 + i * 2);
  }

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums
      .map((n) => `${n} 0 R`)
      .join(" ")}] /Count ${totalPages} >>\nendobj\n`
  );
  objects.push(
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n"
  );
  objects.push(
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n"
  );

  for (let i = 0; i < totalPages; i++) {
    const pageNum = 5 + i * 2;
    const contentNum = 6 + i * 2;
    const stream = pageStreams[i];
    const byteLen = Buffer.byteLength(stream, "latin1");

    objects.push(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentNum} 0 obj\n<< /Length ${byteLen} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  }

  const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const chunks: Buffer[] = [Buffer.from(header, "latin1")];
  const offsets: number[] = [0];
  let offset = chunks[0].length;

  for (const obj of objects) {
    offsets.push(offset);
    const buf = Buffer.from(obj, "latin1");
    chunks.push(buf);
    offset += buf.length;
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "latin1"));

  return Buffer.concat(chunks);
}
