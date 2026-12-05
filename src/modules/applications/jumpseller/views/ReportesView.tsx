"use client";

import { useState } from "react";
import {
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Search,
} from "lucide-react";
import {
  JUMPSELLER_REPORTS_CATALOG,
  type JumpsellerBootstrapData,
  type JumpsellerReportKey,
} from "@/types/jumpseller";
import { jumpsellerFetch } from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface ReportesViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onNotify: (type: "success" | "error", text: string) => void;
}

interface ReportPreviewPayload {
  key: JumpsellerReportKey;
  title: string;
  subtitle: string;
  generatedAt: string;
  totalRows: number;
  columns: { key: string; label: string }[];
  summary: { label: string; value: string }[];
  rows: Record<string, string | number>[];
}

const CATEGORIES = [
  "Todos",
  "Inventario",
  "Lotes y Mermas",
  "Ventas y Pedidos",
  "Compras y Proveedores",
] as const;

export function ReportesView({
  moduleId,
  bootstrap,
  onNotify,
}: ReportesViewProps) {
  const [catTab, setCatTab] = useState<(typeof CATEGORIES)[number]>("Todos");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [loadingPreviewKey, setLoadingPreviewKey] =
    useState<JumpsellerReportKey | null>(null);
  const [preview, setPreview] = useState<ReportPreviewPayload | null>(null);

  function buildQueryParams(
    reportKey: JumpsellerReportKey,
    format: "json" | "xlsx" | "pdf"
  ): string {
    const params = new URLSearchParams();
    params.set("report", reportKey);
    params.set("format", format);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (categoryFilter !== "ALL") params.set("category", categoryFilter);
    if (search.trim()) params.set("search", search.trim());
    return params.toString();
  }

  async function handlePreview(reportKey: JumpsellerReportKey) {
    setLoadingPreviewKey(reportKey);
    try {
      const qs = buildQueryParams(reportKey, "json");
      const data = await jumpsellerFetch<ReportPreviewPayload>(
        moduleId,
        `/api/jumpseller/reports?${qs}`
      );
      setPreview(data);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo generar la vista previa del reporte."
      );
    } finally {
      setLoadingPreviewKey(null);
    }
  }

  async function handleDownload(
    reportKey: JumpsellerReportKey,
    format: "xlsx" | "pdf"
  ) {
    const busyId = `${reportKey}:${format}`;
    setDownloadingKey(busyId);
    try {
      const qs = buildQueryParams(reportKey, format);
      const res = await fetch(`/api/jumpseller/reports?${qs}`, {
        method: "GET",
        headers: { "x-module-id": moduleId },
        cache: "no-store",
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errJson.error || `Error HTTP ${res.status}`);
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `Jumpseller_${reportKey}_${dateStamp}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      onNotify(
        "success",
        `Reporte descargado en formato ${format.toUpperCase()}.`
      );
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo descargar el reporte."
      );
    } finally {
      setDownloadingKey(null);
    }
  }

  const visibleReports =
    catTab === "Todos"
      ? JUMPSELLER_REPORTS_CATALOG
      : JUMPSELLER_REPORTS_CATALOG.filter((r) => r.category === catTab);

  return (
    <div className="space-y-4">
      {/* Barra global de filtros para los 14 reportes */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0D1B2A]">
            <Filter className="h-4 w-4 text-[#159F91]" />
            Filtros globales aplicados a vista previa, Excel (.xlsx) y PDF
          </div>
          {(fromDate || toDate || categoryFilter !== "ALL" || search) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setFromDate("");
                setToDate("");
                setCategoryFilter("ALL");
                setSearch("");
              }}
              className="h-7 text-[11px]"
            >
              Limpiar filtros
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Filtrar por producto, SKU, lote, cliente..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 text-xs"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Todas las categorías</option>
            {bootstrap.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 w-36 text-xs"
            title="Desde fecha"
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 w-36 text-xs"
            title="Hasta fecha"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCatTab(c)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                catTab === c
                  ? "bg-[#0D1B2A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {c === "Todos" ? `Todos (${JUMPSELLER_REPORTS_CATALOG.length})` : c}
            </button>
          ))}
        </div>
      </div>

      {/* Catálogo de los 14 Reportes Corporativos */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visibleReports.map((rep) => {
          const isPreviewing = loadingPreviewKey === rep.key;
          const isXlsx = downloadingKey === `${rep.key}:xlsx`;
          const isPdf = downloadingKey === `${rep.key}:pdf`;
          const activePreview = preview?.key === rep.key;

          return (
            <Card
              key={rep.key}
              className={`flex flex-col justify-between border transition ${
                activePreview
                  ? "border-[#159F91] ring-1 ring-[#159F91]/30"
                  : "border-slate-200/90"
              }`}
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#0D1B2A] leading-snug">
                    {rep.title}
                  </h3>
                  <Badge
                    variant="outline"
                    className="shrink-0 text-[9px] text-slate-500"
                  >
                    {rep.category}
                  </Badge>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  {rep.description}
                </p>
              </CardContent>

              <div className="flex items-center gap-1.5 border-t border-slate-100 bg-slate-50/70 px-3 py-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPreviewing}
                  onClick={() => void handlePreview(rep.key)}
                  className="h-7 flex-1 text-[11px]"
                >
                  {isPreviewing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Eye className="h-3 w-3 text-[#0D1B2A]" />
                  )}
                  Vista previa
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isXlsx}
                  onClick={() => void handleDownload(rep.key, "xlsx")}
                  className="h-7 bg-emerald-700 px-2.5 text-[11px] text-white hover:bg-emerald-800"
                >
                  {isXlsx ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-3 w-3" />
                  )}
                  Excel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isPdf}
                  onClick={() => void handleDownload(rep.key, "pdf")}
                  className="h-7 bg-[#0D1B2A] px-2.5 text-[11px] text-white hover:bg-[#159F91]"
                >
                  {isPdf ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <FileText className="h-3 w-3" />
                  )}
                  PDF
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Vista Previa interactiva del reporte seleccionado */}
      {preview && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100 flex flex-wrap flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-[#0D1B2A]">
                {preview.title}
              </CardTitle>
              <p className="text-[11px] text-slate-500">
                {preview.subtitle} · Emitido: {preview.generatedAt} ·{" "}
                <strong>{preview.totalRows}</strong> registros totales
                {preview.totalRows > preview.rows.length
                  ? ` (mostrando primeros ${preview.rows.length} en vista previa; Excel/PDF incluye el detalle completo)`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => void handleDownload(preview.key, "xlsx")}
                className="h-8 bg-emerald-700 text-xs text-white hover:bg-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar Excel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleDownload(preview.key, "pdf")}
                className="h-8 bg-[#0D1B2A] text-xs text-white hover:bg-[#159F91]"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar PDF
              </Button>
            </div>
          </CardHeader>

          {preview.summary.length > 0 && (
            <div className="flex flex-wrap gap-3 border-b border-slate-100 bg-[#EBF7F5]/50 px-4 py-2.5">
              {preview.summary.map((s) => (
                <div
                  key={s.label}
                  className="rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs"
                >
                  <span className="text-[10px] text-slate-500 block">
                    {s.label}
                  </span>
                  <strong className="font-mono text-[#0D1B2A]">
                    {s.value}
                  </strong>
                </div>
              ))}
            </div>
          )}

          <CardContent className="p-0 overflow-x-auto max-h-[460px]">
            {preview.rows.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Sin registros para los filtros seleccionados.
              </p>
            ) : (
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <tr>
                    {preview.columns.map((c) => (
                      <th key={c.key} className="px-3 py-2">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      {preview.columns.map((c) => (
                        <td
                          key={c.key}
                          className="px-3 py-1.5 text-slate-700 whitespace-nowrap"
                        >
                          {row[c.key] !== undefined && row[c.key] !== ""
                            ? String(row[c.key])
                            : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
