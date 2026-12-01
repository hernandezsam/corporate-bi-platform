"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  FolderKanban,
  Package,
  ShoppingCart,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FrpBootstrapData } from "@/types/frp";
import { FRP_CATEGORIA_LABELS, FRP_ETAPA_LABELS } from "@/types/frp";
import { computeFrpBalance, formatNum } from "../frp-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface DashboardViewProps {
  data: FrpBootstrapData;
  selectedProyectoId: string;
  onNavigate: (tab: string, proyectoId?: string) => void;
}

export function DashboardView({
  data,
  selectedProyectoId,
  onNavigate,
}: DashboardViewProps) {
  const [subTab, setSubTab] = useState<"resumen" | "mp">("resumen");

  const proyectos = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.proyectos
        : data.proyectos.filter((p) => p.id === selectedProyectoId),
    [data.proyectos, selectedProyectoId]
  );

  const componentes = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.componentes
        : data.componentes.filter((c) => c.proyecto_id === selectedProyectoId),
    [data.componentes, selectedProyectoId]
  );

  const requisiciones = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.requisiciones
        : data.requisiciones.filter((r) => r.proyecto_id === selectedProyectoId),
    [data.requisiciones, selectedProyectoId]
  );

  const hhDiarias = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.hhDiarias
        : data.hhDiarias.filter((h) => h.proyecto_id === selectedProyectoId),
    [data.hhDiarias, selectedProyectoId]
  );

  const balance = useMemo(
    () => computeFrpBalance(data, selectedProyectoId),
    [data, selectedProyectoId]
  );

  const activeProjects = proyectos.filter((p) => p.etapa !== "cerrado").length;
  const avgProgress =
    proyectos.length > 0
      ? Math.round(
          (proyectos.reduce((s, p) => s + p.avance_pct, 0) / proyectos.length) *
            10
        ) / 10
      : 0;
  const delayedTasks = componentes.filter((c) => c.estado === "Retrasado");
  const openReqs = requisiciones.filter(
    (r) => r.estado === "emitida" || r.estado === "parcial"
  );
  const lowStockInsumos = data.insumos.filter(
    (i) => i.stock_minimo > 0 && i.stock_actual <= i.stock_minimo
  );
  const totalHhEjec = hhDiarias.reduce(
    (s, h) => s + h.horas_normales + h.horas_extras,
    0
  );
  const totalHhPresup = proyectos.reduce((s, p) => s + p.hh_presupuestadas, 0);

  const mpChartData = useMemo(
    () =>
      balance
        .filter((b) => b.presupuestado > 0 || b.solicitado > 0 || b.proyectado > 0)
        .slice(0, 12)
        .map((b) => ({
          name:
            b.descripcion.length > 18
              ? `${b.descripcion.slice(0, 17)}…`
              : b.descripcion,
          Presupuestado: b.presupuestado,
          Solicitado: b.solicitado,
          Recibido: b.recibido,
        })),
    [balance]
  );

  const hhChartData = useMemo(
    () =>
      proyectos.slice(0, 8).map((p) => {
        const ejec = data.hhDiarias
          .filter((h) => h.proyecto_id === p.id)
          .reduce((s, h) => s + h.horas_normales + h.horas_extras, 0);
        return {
          name: p.codigo,
          Presupuestadas: p.hh_presupuestadas,
          Ejecutadas: Math.round(ejec * 10) / 10,
        };
      }),
    [proyectos, data.hhDiarias]
  );

  const proyNameMap = new Map(
    data.proyectos.map((p) => [p.id, `${p.codigo} — ${p.nombre}`])
  );

  return (
    <div className="space-y-5">
      {/* Selector de sub-vistas del Dashboard Ejecutivo */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white p-3">
        <button
          type="button"
          onClick={() => setSubTab("resumen")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            subTab === "resumen"
              ? "bg-[#0D1B2A] text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" />
          Resumen Ejecutivo
        </button>
        <button
          type="button"
          onClick={() => setSubTab("mp")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            subTab === "mp"
              ? "bg-[#0D1B2A] text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          Consumos y Materia Prima
        </button>
      </div>

      {/* KPIs Ejecutivos */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Proyectos activos</span>
              <FolderKanban className="h-4 w-4 text-[#159F91]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0D1B2A]">
              {activeProjects}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              de {proyectos.length} totales
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Avance promedio</span>
              <TrendingUp className="h-4 w-4 text-[#159F91]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0D1B2A]">
              {avgProgress}%
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#159F91]"
                style={{ width: `${Math.min(100, avgProgress)}%` }}
              />
            </div>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer border-slate-200/90 transition hover:border-red-300"
          onClick={() => onNavigate("gantt")}
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Tareas retrasadas</span>
              <AlertTriangle
                className={`h-4 w-4 ${delayedTasks.length > 0 ? "text-red-500" : "text-emerald-500"}`}
              />
            </div>
            <p
              className={`mt-2 text-2xl font-bold ${delayedTasks.length > 0 ? "text-red-600" : "text-[#0D1B2A]"}`}
            >
              {delayedTasks.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              de {componentes.length} en Gantt
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer border-slate-200/90 transition hover:border-[#159F91]/50"
          onClick={() => onNavigate("requisiciones")}
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>OC / Requisiciones</span>
              <ShoppingCart className="h-4 w-4 text-[#D99A55]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0D1B2A]">
              {openReqs.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              abiertas ({requisiciones.length} tot.)
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer border-slate-200/90 transition hover:border-amber-300"
          onClick={() => onNavigate("logistica")}
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Alertas stock bajo</span>
              <Package
                className={`h-4 w-4 ${lowStockInsumos.length > 0 ? "text-amber-500" : "text-emerald-500"}`}
              />
            </div>
            <p
              className={`mt-2 text-2xl font-bold ${lowStockInsumos.length > 0 ? "text-amber-600" : "text-[#0D1B2A]"}`}
            >
              {lowStockInsumos.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              de {data.insumos.length} insumos
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer border-slate-200/90 transition hover:border-[#159F91]/50"
          onClick={() => onNavigate("hh")}
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>HH ejecutadas</span>
              <Clock className="h-4 w-4 text-[#0D1B2A]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0D1B2A]">
              {formatNum(totalHhEjec)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              presup: {formatNum(totalHhPresup)} HH
            </p>
          </CardContent>
        </Card>
      </div>

      {subTab === "resumen" ? (
        <>
          {/* Gráficos Recharts */}
          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="border-slate-200/90">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                  Materia Prima: Presupuestado vs Solicitado
                </CardTitle>
              </CardHeader>
              <CardContent className="h-72">
                {mpChartData.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400">
                    <p>Sin cubicación ni requisiciones cargadas todavía.</p>
                    <button
                      type="button"
                      onClick={() => onNavigate("materia-prima")}
                      className="mt-2 font-semibold text-[#159F91] hover:underline"
                    >
                      Ir a Materia Prima y Balance →
                    </button>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={mpChartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 20 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 10 }}
                        angle={-15}
                        textAnchor="end"
                        height={45}
                      />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Presupuestado" fill="#0D1B2A" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Solicitado" fill="#159F91" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Recibido" fill="#D99A55" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200/90">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                  Horas-Hombre (HH): Presupuestadas vs Ejecutadas
                </CardTitle>
              </CardHeader>
              <CardContent className="h-72">
                {hhChartData.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400">
                    <p>Crea tu primer proyecto para visualizar la curva de HH.</p>
                    <button
                      type="button"
                      onClick={() => onNavigate("proyectos")}
                      className="mt-2 font-semibold text-[#159F91] hover:underline"
                    >
                      Ir a Portafolio de Proyectos →
                    </button>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={hhChartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 10 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Presupuestadas" fill="#0D1B2A" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Ejecutadas" fill="#159F91" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Portafolio y Alertas */}
          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="border-slate-200/90">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                  Estado del Portafolio
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {proyectos.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    Aún no hay proyectos registrados.
                  </p>
                ) : (
                  proyectos.slice(0, 6).map((p) => (
                    <div
                      key={p.id}
                      onClick={() => onNavigate("gantt", p.id)}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200/80 p-3 transition hover:border-[#159F91]/50 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0D1B2A]">
                            {p.codigo}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {FRP_ETAPA_LABELS[p.etapa]}
                          </Badge>
                        </div>
                        <p className="truncate text-xs font-medium text-slate-700">
                          {p.nombre} {p.cliente ? `· ${p.cliente}` : ""}
                        </p>
                      </div>
                      <div className="w-28 shrink-0 text-right">
                        <span className="text-xs font-semibold text-[#0D1B2A]">
                          {p.avance_pct}%
                        </span>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-[#159F91]"
                            style={{ width: `${Math.min(100, p.avance_pct)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200/90">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                  Alertas Operativas (Retrasos y Stock Bajo Mínimo)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {delayedTasks.length === 0 && lowStockInsumos.length === 0 ? (
                  <p className="py-6 text-center text-xs text-emerald-700">
                    Sin retrasos en Gantt ni insumos bajo stock mínimo.
                  </p>
                ) : (
                  <>
                    {delayedTasks.slice(0, 4).map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/60 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-red-900">
                            {t.descripcion}
                          </p>
                          <p className="truncate text-[11px] text-red-700">
                            {proyNameMap.get(t.proyecto_id)} · Fin:{" "}
                            {t.fecha_fin || "S/F"}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className="border-red-300 bg-white text-[10px] text-red-700"
                        >
                          {t.porcentaje}%
                        </Badge>
                      </div>
                    ))}
                    {lowStockInsumos.slice(0, 4).map((ins) => (
                      <div
                        key={ins.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-amber-900">
                            Stock bajo: {ins.descripcion}
                          </p>
                          <p className="text-[11px] text-amber-700">
                            Mínimo: {formatNum(ins.stock_minimo)} {ins.unidad}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className="border-amber-300 bg-white text-[10px] font-bold text-amber-800"
                        >
                          {formatNum(ins.stock_actual)} {ins.unidad}
                        </Badge>
                      </div>
                    ))}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : (
        /* Sub-vista 2: Consumos y Materia Prima consolidado + tablas por proyecto */
        <div className="space-y-5">
          <Card className="border-slate-200/90 overflow-hidden">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                Tabla Consolidada de Materia Prima (Presupuestado vs Consumido vs Stock)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Insumo</th>
                    <th className="px-3 py-2.5">Categoría</th>
                    <th className="px-3 py-2.5 text-right">Presup.</th>
                    <th className="px-3 py-2.5 text-right">Solicitado</th>
                    <th className="px-3 py-2.5 text-right">Consumido</th>
                    <th className="px-3 py-2.5 text-right">Stock Actual</th>
                    <th className="px-4 py-2.5 text-right">Por Pedir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {balance.map((row) => (
                    <tr key={row.insumo_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                        {row.descripcion}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {FRP_CATEGORIA_LABELS[row.categoria]}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNum(row.presupuestado)} {row.unidad}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[#0F7E73]">
                        {formatNum(row.solicitado)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-amber-700">
                        {formatNum(row.consumido)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {formatNum(row.stock_actual)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold">
                        <span
                          className={
                            row.saldo_por_pedir > 0
                              ? "text-red-600"
                              : "text-emerald-600"
                          }
                        >
                          {formatNum(row.saldo_por_pedir)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Tarjetas por proyecto (hasta 6 en 2 columnas como SG Jorge) */}
          <div className="grid gap-4 lg:grid-cols-2">
            {proyectos.slice(0, 6).map((p) => {
              const pBal = computeFrpBalance(data, p.id).filter(
                (r) =>
                  r.presupuestado > 0 ||
                  r.solicitado > 0 ||
                  r.consumido > 0
              );
              return (
                <Card key={p.id} className="border-slate-200/90">
                  <CardHeader className="py-3 border-b border-slate-100">
                    <CardTitle className="flex items-center justify-between text-xs font-bold text-[#0D1B2A]">
                      <span>
                        <span className="font-mono text-[#159F91]">
                          {p.codigo}
                        </span>{" "}
                        — {p.nombre}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {pBal.length} ítems MP
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {pBal.length === 0 ? (
                      <p className="py-5 text-center text-xs text-slate-400">
                        Sin MP presupuestada para este proyecto.
                      </p>
                    ) : (
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 text-[10px] text-slate-500">
                          <tr>
                            <th className="px-3 py-1.5">Insumo</th>
                            <th className="px-2 py-1.5 text-right">Presup.</th>
                            <th className="px-2 py-1.5 text-right">Sol. OC</th>
                            <th className="px-3 py-1.5 text-right">Saldo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pBal.map((r) => (
                            <tr key={r.insumo_id}>
                              <td className="px-3 py-1.5 font-medium text-slate-800">
                                {r.descripcion}
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono">
                                {formatNum(r.presupuestado)}
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono text-[#0F7E73]">
                                {formatNum(r.solicitado)}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono font-semibold">
                                {formatNum(r.saldo_por_pedir)} {r.unidad}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
