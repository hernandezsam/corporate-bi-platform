"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Download,
  FileBarChart,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { CrmBootstrapData } from "@/types/crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ReportsViewProps {
  bootstrap: CrmBootstrapData;
}

interface ReportDefinition {
  key: string;
  label: string;
  category: string;
  description: string;
}

const REPORTS_CATALOG: ReportDefinition[] = [
  {
    key: "opportunities_by_stage",
    label: "Oportunidades por Etapa",
    category: "Pipeline",
    description: "Cantidad, valor total y valor ponderado por etapa del embudo.",
  },
  {
    key: "pipeline_by_owner",
    label: "Pipeline por Responsable",
    category: "Pipeline",
    description: "Distribución de cartera abierta y cierres por ejecutivo.",
  },
  {
    key: "won_sales",
    label: "Ventas Ganadas por Período",
    category: "Ventas",
    description: "Detalle de negocios cerrados ganados y su equivalente en CLP.",
  },
  {
    key: "lost_sales",
    label: "Ventas Perdidas",
    category: "Ventas",
    description: "Oportunidades perdidas con motivo y competidor registrado.",
  },
  {
    key: "loss_reasons",
    label: "Motivos de Pérdida",
    category: "Ventas",
    description: "Consolidado de causas de pérdida y monto asociado.",
  },
  {
    key: "monthly_sales",
    label: "Evolución Mensual de Ventas",
    category: "Ventas",
    description: "Comparativo mensual de oportunidades creadas, ganadas y perdidas.",
  },
  {
    key: "leads_by_period",
    label: "Prospectos por Período",
    category: "Prospección",
    description: "Listado de leads ingresados con origen, estado y prioridad.",
  },
  {
    key: "leads_by_source",
    label: "Prospectos por Origen",
    category: "Prospección",
    description: "Efectividad y tasa de conversión por canal de captación.",
  },
  {
    key: "lead_conversion",
    label: "Conversión de Prospectos",
    category: "Prospección",
    description: "Distribución porcentual de prospectos según estado actual.",
  },
  {
    key: "user_performance",
    label: "Rendimiento Comercial por Usuario",
    category: "Equipo",
    description: "Indicadores de pipeline, ventas ganadas y efectividad por usuario.",
  },
  {
    key: "activities_by_user",
    label: "Actividades por Usuario",
    category: "Equipo",
    description: "Volumen de reuniones, llamadas y correos registrados por ejecutivo.",
  },
  {
    key: "tasks_status",
    label: "Tareas Pendientes y Vencidas",
    category: "Operación",
    description: "Seguimiento de compromisos abiertos y estado de vencimiento.",
  },
  {
    key: "new_clients",
    label: "Clientes Nuevos",
    category: "Cartera",
    description: "Empresas registradas en el período seleccionado.",
  },
];

interface ReportApiResponse {
  report: string;
  title: string;
  columns: Array<{ key: string; header: string; width?: number }>;
  rows: Array<Record<string, unknown>>;
}

export function ReportsView({ bootstrap }: ReportsViewProps) {
  const [selectedReport, setSelectedReport] = useState("opportunities_by_stage");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [ownerId, setOwnerId] = useState("ALL");

  const [reportData, setReportData] = useState<ReportApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildQueryString = useCallback(
    (format: "json" | "csv" | "xlsx") => {
      const params = new URLSearchParams({
        report: selectedReport,
        format,
      });
      if (dateFrom) params.set("from", dateFrom);
      if (dateTo) params.set("to", dateTo);
      if (ownerId !== "ALL") params.set("owner_id", ownerId);
      return params.toString();
    },
    [dateFrom, dateTo, ownerId, selectedReport]
  );

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/reports?${buildQueryString("json")}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No fue posible generar el reporte.");
        return;
      }
      setReportData(json as ReportApiResponse);
    } catch {
      setError("Error de red al consultar el reporte.");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  function handleExport(format: "csv" | "xlsx") {
    const url = `/api/crm/reports?${buildQueryString(format)}`;
    window.location.href = url;
  }

  const activeDef = REPORTS_CATALOG.find((r) => r.key === selectedReport);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Selector lateral de 13 reportes */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-4 xl:col-span-3">
        <div className="mb-2.5 flex items-center gap-2 border-b border-slate-100 pb-2">
          <FileBarChart className="h-4 w-4 text-[#159F91]" />
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
            Catálogo de Reportes ({REPORTS_CATALOG.length})
          </h3>
        </div>
        <div className="space-y-1">
          {REPORTS_CATALOG.map((rep) => {
            const active = rep.key === selectedReport;
            return (
              <button
                key={rep.key}
                type="button"
                onClick={() => setSelectedReport(rep.key)}
                className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? "border-[#159F91] bg-[#EBF7F5] text-[#0D1B2A]"
                    : "border-transparent hover:bg-slate-50 text-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold">{rep.label}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-500">
                    {rep.category}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-500">
                  {rep.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Área de filtros, exportación y tabla */}
      <div className="space-y-4 lg:col-span-8 xl:col-span-9">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0D1B2A]">
                {reportData?.title || activeDef?.label}
              </h3>
              {activeDef && (
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeDef.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => handleExport("csv")}
              >
                <Download className="mr-1.5 h-3.5 w-3.5 text-[#0D1B2A]" />
                Exportar CSV
              </Button>
              <Button
                size="sm"
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
                onClick={() => handleExport("xlsx")}
              >
                <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                Exportar Excel (.xlsx)
              </Button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 border-t border-slate-100 pt-3.5 sm:grid-cols-4">
            <div>
              <Label className="text-[11px] text-slate-600">Desde</Label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px] text-slate-600">Hasta</Label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px] text-slate-600">Responsable</Label>
              <select
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
              >
                <option value="ALL">Todos los usuarios</option>
                {bootstrap.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 flex-1 text-xs"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                  setOwnerId("ALL");
                }}
              >
                Limpiar
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                onClick={loadReport}
                disabled={loading}
                title="Recargar reporte"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="flex h-56 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
            </div>
          ) : !reportData || reportData.rows.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-500">
              No hay registros disponibles para este reporte con los filtros
              seleccionados.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500">
                <span>
                  Mostrando <strong>{reportData.rows.length}</strong> filas
                </span>
                <span>Protegido contra inyección de fórmulas en CSV/XLSX</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-[#0D1B2A] text-[11px] uppercase tracking-wide text-white">
                    <tr>
                      {reportData.columns.map((col) => (
                        <th key={col.key} className="px-3.5 py-2.5 font-semibold">
                          {col.header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        {reportData.columns.map((col) => {
                          const raw = row[col.key];
                          const isMoney =
                            col.key.includes("clp") ||
                            col.key === "monto";
                          const formatted =
                            typeof raw === "number" && isMoney
                              ? `$${new Intl.NumberFormat("es-CL").format(raw)}`
                              : raw === null || raw === undefined || raw === ""
                                ? "—"
                                : String(raw);
                          return (
                            <td
                              key={col.key}
                              className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap"
                            >
                              {formatted}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
