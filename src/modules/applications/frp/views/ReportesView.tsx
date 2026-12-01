"use client";

import { useMemo, useState } from "react";
import { FileSpreadsheet, Loader2, Printer } from "lucide-react";
import type { FrpBootstrapData } from "@/types/frp";
import { FRP_ESTADO_REQ_LABELS, FRP_ETAPA_LABELS } from "@/types/frp";
import { computeFrpBalance, formatNum } from "../frp-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface ReportesViewProps {
  data: FrpBootstrapData;
  selectedProyectoId: string;
  exportingExcel: boolean;
  onExportExcel: () => void;
}

export function ReportesView({
  data,
  selectedProyectoId,
  exportingExcel,
  onExportExcel,
}: ReportesViewProps) {
  const [subTab, setSubTab] = useState<
    "mp" | "cronograma" | "requisiciones" | "hh"
  >("mp");

  const balance = useMemo(
    () => computeFrpBalance(data, selectedProyectoId),
    [data, selectedProyectoId]
  );

  const proyectos = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.proyectos
        : data.proyectos.filter((p) => p.id === selectedProyectoId),
    [data.proyectos, selectedProyectoId]
  );

  const requisiciones = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.requisiciones
        : data.requisiciones.filter((r) => r.proyecto_id === selectedProyectoId),
    [data.requisiciones, selectedProyectoId]
  );

  const hhResumen = useMemo(() => {
    return proyectos.map((p) => {
      const rows = data.hhDiarias.filter((h) => h.proyecto_id === p.id);
      const norm = rows.reduce((s, h) => s + h.horas_normales, 0);
      const ext = rows.reduce((s, h) => s + h.horas_extras, 0);
      return {
        proyecto: p,
        normales: norm,
        extras: ext,
        total: norm + ext,
        desviacion: norm + ext - p.hh_presupuestadas,
      };
    });
  }, [proyectos, data.hhDiarias]);

  const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "mp", label: "MP Consolidado" },
            { id: "cronograma", label: "Cronograma Resumen" },
            { id: "requisiciones", label: "Requisiciones Consolidadas" },
            { id: "hh", label: "HH Consolidadas" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === t.id
                  ? "bg-[#0D1B2A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={exportingExcel}
            onClick={onExportExcel}
          >
            {exportingExcel ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            )}
            Descargar Excel completo (7 hojas)
          </Button>
          <Button
            type="button"
            size="sm"
            className="bg-[#0D1B2A] hover:bg-[#159F91]"
            onClick={() => window.print()}
          >
            <Printer className="h-4 w-4" />
            Imprimir / Guardar PDF
          </Button>
        </div>
      </div>

      {subTab === "mp" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Informe de Materia Prima y Saldos por Pedir
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Insumo</th>
                  <th className="px-3 py-2.5 text-right">Presupuestado</th>
                  <th className="px-3 py-2.5 text-right">Proyectado</th>
                  <th className="px-3 py-2.5 text-right">Solicitado</th>
                  <th className="px-3 py-2.5 text-right">Recibido</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-4 py-2.5 text-right">Saldo por Pedir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balance.map((r) => (
                  <tr key={r.insumo_id}>
                    <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                      {r.descripcion}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.presupuestado)} {r.unidad}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.proyectado)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.solicitado)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.recibido)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.stock_actual)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-bold">
                      {formatNum(r.saldo_por_pedir)} {r.unidad}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {subTab === "cronograma" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Informe Resumen de Cronograma por Proyecto
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Proyecto</th>
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Etapa</th>
                  <th className="px-3 py-2.5">Inicio</th>
                  <th className="px-3 py-2.5">Término</th>
                  <th className="px-3 py-2.5 text-center">Tareas / Retrasadas</th>
                  <th className="px-4 py-2.5 text-right">Avance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {proyectos.map((p) => {
                  const comps = data.componentes.filter(
                    (c) => c.proyecto_id === p.id
                  );
                  const delayed = comps.filter(
                    (c) => c.estado === "Retrasado"
                  ).length;
                  return (
                    <tr key={p.id}>
                      <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                        <span className="font-mono text-[#159F91]">
                          {p.codigo}
                        </span>{" "}
                        — {p.nombre}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {p.cliente || "—"}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {FRP_ETAPA_LABELS[p.etapa]}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {p.fecha_inicio || "—"}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {p.fecha_fin || "—"}
                      </td>
                      <td className="px-3 py-2 text-center font-mono">
                        {comps.length} /{" "}
                        <span
                          className={
                            delayed > 0 ? "font-bold text-red-600" : ""
                          }
                        >
                          {delayed}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold">
                        {p.avance_pct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {subTab === "requisiciones" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Informe Consolidado de Requisiciones (OC)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Folio</th>
                  <th className="px-3 py-2.5">Proyecto</th>
                  <th className="px-3 py-2.5">Proveedor</th>
                  <th className="px-3 py-2.5">Emisión</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-4 py-2.5 text-right">Ítems</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requisiciones.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-mono font-bold text-[#0D1B2A]">
                      {r.folio}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#159F91]">
                      {proyMap.get(r.proyecto_id)}
                    </td>
                    <td className="px-3 py-2">{r.proveedor || "—"}</td>
                    <td className="px-3 py-2 font-mono">{r.fecha_emision}</td>
                    <td className="px-3 py-2">
                      <Badge variant="outline" className="text-[10px]">
                        {FRP_ESTADO_REQ_LABELS[r.estado]}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right font-mono">
                      {r.items.length}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {subTab === "hh" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Informe Consolidado de Horas-Hombre (HH) por Proyecto
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Proyecto</th>
                  <th className="px-3 py-2.5 text-right">HH Presupuestadas</th>
                  <th className="px-3 py-2.5 text-right">HH Normales</th>
                  <th className="px-3 py-2.5 text-right">HH Extras</th>
                  <th className="px-3 py-2.5 text-right">Total Ejecutado</th>
                  <th className="px-4 py-2.5 text-right">Desviación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hhResumen.map((r) => (
                  <tr key={r.proyecto.id}>
                    <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                      <span className="font-mono text-[#159F91]">
                        {r.proyecto.codigo}
                      </span>{" "}
                      — {r.proyecto.nombre}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.proyecto.hh_presupuestadas)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(r.normales)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#D99A55]">
                      {formatNum(r.extras)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold">
                      {formatNum(r.total)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-bold">
                      <span
                        className={
                          r.desviacion > 0
                            ? "text-red-600"
                            : "text-emerald-700"
                        }
                      >
                        {r.desviacion > 0 ? "+" : ""}
                        {formatNum(r.desviacion)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
