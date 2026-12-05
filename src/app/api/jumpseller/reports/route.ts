import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import { buildJumpsellerReport } from "@/lib/jumpseller/reports-engine";
import { buildCorporateTablePdf } from "@/lib/jumpseller/pdf-builder";
import {
  JUMPSELLER_REPORTS_CATALOG,
  type JumpsellerReportKey,
} from "@/types/jumpseller";

export const runtime = "nodejs";

const VALID_KEYS = new Set<string>(JUMPSELLER_REPORTS_CATALOG.map((r) => r.key));

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const url = new URL(request.url);
  const rawKey = (url.searchParams.get("report") || "inventory_master").trim();
  const format = (url.searchParams.get("format") || "json").trim().toLowerCase();

  if (!VALID_KEYS.has(rawKey)) {
    return NextResponse.json({ error: "Tipo de reporte inválido." }, { status: 400 });
  }

  const reportKey = rawKey as JumpsellerReportKey;
  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, false);
  const currency = store.currency || "CLP";
  const supabase = await createServerSupabaseClient();

  const report = await buildJumpsellerReport({
    supabase,
    orgId,
    currency,
    reportKey,
    filters: {
      from: url.searchParams.get("from") || undefined,
      to: url.searchParams.get("to") || undefined,
      category: url.searchParams.get("category") || undefined,
      search: url.searchParams.get("search") || undefined,
      status: url.searchParams.get("status") || undefined,
    },
  });

  if (format === "json") {
    return NextResponse.json({
      key: report.key,
      title: report.title,
      subtitle: report.subtitle,
      generatedAt: report.generatedAt,
      totalRows: report.rows.length,
      columns: report.columns,
      summary: report.summary,
      rows: report.rows.slice(0, 150),
    });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === "pdf") {
    const pdfBuffer = buildCorporateTablePdf({
      title: report.title,
      subtitle: report.subtitle,
      organizationName: auth.session.organizationName,
      generatedAt: report.generatedAt,
      summaryItems: report.summary,
      columns: report.columns,
      rows: report.rows.slice(0, 1500),
    });

    const fileName = `Jumpseller_${reportKey}_${dateStamp}.pdf`;
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Excel (.xlsx)
  const wb = new ExcelJS.Workbook();
  wb.creator = "JUMPSELLER - Gestión Integral Corporativa";
  wb.created = new Date();

  const wsSummary = wb.addWorksheet("Resumen");
  wsSummary.columns = [
    { header: "Parámetro / Indicador", key: "k", width: 34 },
    { header: "Valor", key: "v", width: 42 },
  ];
  const sHdr = wsSummary.getRow(1);
  sHdr.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  sHdr.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0D1B2A" },
  };
  sHdr.height = 22;
  wsSummary.addRows([
    { k: "Reporte", v: report.title },
    { k: "Empresa", v: auth.session.organizationName },
    { k: "Tienda Jumpseller", v: store.store_name },
    { k: "Filtros aplicados", v: report.subtitle },
    { k: "Fecha de emisión", v: report.generatedAt },
    { k: "Total registros", v: report.rows.length },
    ...report.summary.map((item) => ({ k: item.label, v: item.value })),
  ]);

  const wsData = wb.addWorksheet("Datos");
  wsData.columns = report.columns.map((c) => ({
    header: c.label,
    key: c.key,
    width: Math.max(12, Math.round((c.widthWeight ?? 1) * 14)),
  }));
  const dHdr = wsData.getRow(1);
  dHdr.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  dHdr.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0D1B2A" },
  };
  dHdr.height = 22;

  for (const row of report.rows) {
    wsData.addRow(row);
  }

  const xlsxBuf = await wb.xlsx.writeBuffer();
  const fileName = `Jumpseller_${reportKey}_${dateStamp}.xlsx`;

  return new NextResponse(Buffer.from(xlsxBuf), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
