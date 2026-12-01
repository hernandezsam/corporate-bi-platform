"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  PackagePlus,
  Trash2,
  Truck,
} from "lucide-react";
import type {
  FrpBootstrapData,
  FrpEstadoMovimiento,
  FrpTipoMovimiento,
} from "@/types/frp";
import {
  FRP_ETAPA_LABELS,
  FRP_TIPO_MOV_LABELS,
} from "@/types/frp";
import { computeFrpBalance, formatNum, frpFetch } from "../frp-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface LogisticaStockViewProps {
  moduleId: string;
  data: FrpBootstrapData;
  selectedProyectoId: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

type LogSubTab =
  | "panel"
  | "stock"
  | "consumos"
  | "resinas"
  | "contraste";

const TIPO_BADGE: Record<FrpTipoMovimiento, string> = {
  ingreso_mp: "border-emerald-200 bg-emerald-50 text-emerald-700",
  consumo_mp: "border-amber-200 bg-amber-50 text-amber-700",
  despacho: "border-indigo-200 bg-indigo-50 text-indigo-700",
  ajuste_stock: "border-slate-200 bg-slate-50 text-slate-700",
};

export function LogisticaStockView({
  moduleId,
  data,
  selectedProyectoId,
  onRefresh,
  onNotify,
}: LogisticaStockViewProps) {
  const [subTab, setSubTab] = useState<LogSubTab>("panel");

  const movimientos = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.movimientos
        : data.movimientos.filter((m) => m.proyecto_id === selectedProyectoId),
    [data.movimientos, selectedProyectoId]
  );

  const balance = useMemo(
    () => computeFrpBalance(data, selectedProyectoId),
    [data, selectedProyectoId]
  );

  const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));
  const insMap = new Map(data.insumos.map((i) => [i.id, i.descripcion]));

  // Consumos agrupados por proyecto / centro de costo
  const consumosPorProyecto = useMemo(() => {
    const map = new Map<
      string,
      { codigo: string; nombre: string; movimientos: number; kilos: number }
    >();
    for (const mv of data.movimientos) {
      if (mv.tipo !== "consumo_mp") continue;
      const key = mv.proyecto_id ?? "PLANTA";
      const p = mv.proyecto_id
        ? data.proyectos.find((x) => x.id === mv.proyecto_id)
        : null;
      const cur = map.get(key) ?? {
        codigo: p?.codigo ?? "PLANTA",
        nombre: p?.nombre ?? "Consumo General de Planta",
        movimientos: 0,
        kilos: 0,
      };
      cur.movimientos += 1;
      cur.kilos += Math.abs(mv.cantidad);
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.kilos - a.kilos);
  }, [data.movimientos, data.proyectos]);

  // Contraste dinámico por rubro / categoría
  const contrasteRubro = useMemo(() => {
    const rubros = Array.from(
      new Set(data.insumos.map((i) => i.rubro || "Materiales"))
    ).sort();
    return rubros.map((rubro) => {
      const catInsumoIds = new Set(
        data.insumos
          .filter((i) => (i.rubro || "Materiales") === rubro)
          .map((i) => i.id)
      );
      const presupuestado = balance
        .filter((b) => b.rubro === rubro)
        .reduce((s, b) => s + b.presupuestado, 0);
      const ingresado = data.movimientos
        .filter(
          (m) =>
            m.tipo === "ingreso_mp" &&
            m.insumo_id &&
            catInsumoIds.has(m.insumo_id)
        )
        .reduce((s, m) => s + Math.abs(m.cantidad), 0);
      const consumido = data.movimientos
        .filter(
          (m) =>
            m.tipo === "consumo_mp" &&
            m.insumo_id &&
            catInsumoIds.has(m.insumo_id)
        )
        .reduce((s, m) => s + Math.abs(m.cantidad), 0);
      const stockActual = data.insumos
        .filter((i) => (i.rubro || "Materiales") === rubro)
        .reduce((s, i) => s + i.stock_actual, 0);

      return {
        categoria: rubro,
        label: rubro,
        insumosCount: catInsumoIds.size,
        presupuestado,
        ingresado,
        consumido,
        stockActual,
      };
    });
  }, [data.insumos, data.movimientos, balance]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    tipo: "ingreso_mp" as FrpTipoMovimiento,
    estado: "completado" as FrpEstadoMovimiento,
    fecha: new Date().toISOString().slice(0, 10),
    proyecto_id: selectedProyectoId !== "ALL" ? selectedProyectoId : "",
    insumo_id: data.insumos[0]?.id ?? "",
    documento_ref: "",
    descripcion: "",
    cantidad: 0,
    unidad: "Kg",
    destino: "",
  });

  function openDialog(tipo: FrpTipoMovimiento, presetProjectId?: string) {
    const firstIns = data.insumos[0];
    setForm({
      tipo,
      estado: tipo === "despacho" ? "en_transito" : "completado",
      fecha: new Date().toISOString().slice(0, 10),
      proyecto_id:
        presetProjectId ??
        (selectedProyectoId !== "ALL" ? selectedProyectoId : ""),
      insumo_id: tipo === "despacho" ? "" : firstIns?.id ?? "",
      documento_ref: "",
      descripcion: tipo === "despacho" ? "" : firstIns?.descripcion ?? "",
      cantidad: 0,
      unidad: tipo === "despacho" ? "Unid" : firstIns?.unidad ?? "Kg",
      destino: "",
    });
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/logistica", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          proyecto_id: form.proyecto_id || null,
          insumo_id: form.insumo_id || null,
        }),
      });
      setDialogOpen(false);
      onNotify("success", "Movimiento registrado y stock actualizado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo registrar."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCompleteDespacho(id: string) {
    try {
      await frpFetch(moduleId, `/api/frp/logistica/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ estado: "completado" }),
      });
      onNotify("success", "Despacho marcado como entregado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al actualizar."
      );
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("¿Eliminar este registro de movimiento?")) return;
    try {
      await frpFetch(moduleId, `/api/frp/logistica/${id}`, {
        method: "DELETE",
      });
      onNotify("success", "Movimiento eliminado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar."
      );
    }
  }

  const criticosBalance = balance.filter(
    (b) =>
      (b.stock_minimo > 0 && b.stock_actual <= b.stock_minimo) ||
      b.presupuestado > b.stock_actual
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "panel", label: "Panel Logística" },
              { id: "stock", label: "Stock e Ingresos" },
              { id: "consumos", label: "Consumos por Proyecto" },
              {
                id: "resinas",
                label: `Cobertura / Críticos (${criticosBalance.length})`,
              },
              { id: "contraste", label: "Contraste por Rubro" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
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

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => openDialog("ingreso_mp")}
          >
            <PackagePlus className="h-4 w-4 text-emerald-600" />
            Ingreso / Consumo MP
          </Button>
          <Button
            type="button"
            size="sm"
            className="bg-[#0D1B2A] hover:bg-[#159F91]"
            onClick={() => openDialog("despacho")}
          >
            <Truck className="h-4 w-4" />
            Registrar despacho
          </Button>
        </div>
      </div>

      {/* SUB-VISTA 1: PANEL LOGÍSTICA POR PROYECTO + DESPACHOS */}
      {subTab === "panel" && (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.proyectos.map((p) => {
              const desp = data.movimientos.filter(
                (m) => m.proyecto_id === p.id && m.tipo === "despacho"
              );
              const pend = desp.filter((d) => d.estado !== "completado").length;
              const lastDesp = desp[0];
              return (
                <Card key={p.id} className="border-slate-200/90">
                  <CardContent className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-[#159F91]">
                          {p.codigo}
                        </span>
                        <h4 className="text-sm font-semibold text-[#0D1B2A]">
                          {p.nombre}
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          {p.cliente || "Sin cliente"}
                        </p>
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        {FRP_ETAPA_LABELS[p.etapa]}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-[11px]">
                      <div>
                        <span className="text-slate-400">Despachos:</span>{" "}
                        <strong className="text-[#0D1B2A]">{desp.length}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400">En tránsito:</span>{" "}
                        <strong
                          className={
                            pend > 0 ? "text-amber-600" : "text-emerald-700"
                          }
                        >
                          {pend}
                        </strong>
                      </div>
                      <div className="col-span-2 truncate text-slate-500">
                        Último destino: {lastDesp?.destino || "—"}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 w-full text-xs"
                      onClick={() => openDialog("despacho", p.id)}
                    >
                      <Truck className="h-3.5 w-3.5 text-[#159F91]" />
                      Programar despacho
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
            {data.proyectos.length === 0 && (
              <Card className="border-dashed md:col-span-2 xl:col-span-3">
                <CardContent className="py-10 text-center text-xs text-slate-400">
                  Sin proyectos registrados para seguimiento logístico.
                </CardContent>
              </Card>
            )}
          </div>

          <Card className="border-slate-200/90 overflow-hidden">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                Historial de Movimientos y Despachos ({movimientos.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              {movimientos.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  Sin movimientos registrados todavía.
                </p>
              ) : (
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Fecha</th>
                      <th className="px-3 py-2.5">Tipo</th>
                      <th className="px-3 py-2.5">Proyecto</th>
                      <th className="px-3 py-2.5">Detalle / Insumo</th>
                      <th className="px-3 py-2.5 text-right">Cantidad</th>
                      <th className="px-3 py-2.5">Guía / Destino</th>
                      <th className="px-3 py-2.5">Estado</th>
                      <th className="px-4 py-2.5 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {movimientos.map((mv) => (
                      <tr key={mv.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2 font-mono text-slate-500">
                          {mv.fecha}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${TIPO_BADGE[mv.tipo]}`}
                          >
                            {FRP_TIPO_MOV_LABELS[mv.tipo]}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {mv.proyecto_id ? proyMap.get(mv.proyecto_id) : "Planta"}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-[#0D1B2A]">
                            {mv.descripcion}
                          </p>
                          {mv.insumo_id && (
                            <p className="text-[10px] text-slate-400">
                              {insMap.get(mv.insumo_id)}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">
                          {mv.tipo === "consumo_mp" ? "-" : "+"}
                          {formatNum(Math.abs(mv.cantidad))} {mv.unidad}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {mv.documento_ref || "—"}
                          {mv.destino ? ` · ${mv.destino}` : ""}
                        </td>
                        <td className="px-3 py-2">
                          {mv.tipo === "despacho" && mv.estado !== "completado" ? (
                            <button
                              type="button"
                              onClick={() => handleCompleteDespacho(mv.id)}
                              className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              Marcar entregado
                            </button>
                          ) : (
                            <span className="text-[11px] text-emerald-700">
                              Completado
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => handleDelete(mv.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SUB-VISTA 2: STOCK E INGRESOS */}
      {subTab === "stock" && (
        <Card className="border-slate-200/90">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Stock Actual en Bodega / Planta
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.insumos.map((ins) => {
                const isLow =
                  ins.stock_minimo > 0 && ins.stock_actual <= ins.stock_minimo;
                return (
                  <div
                    key={ins.id}
                    className={`rounded-lg border p-3 ${
                      isLow
                        ? "border-amber-300 bg-amber-50/60"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-[10px] font-semibold uppercase text-slate-400">
                        {ins.rubro}
                      </span>
                      {isLow && (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs font-semibold text-[#0D1B2A]">
                      {ins.descripcion}
                    </p>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span
                        className={`font-mono text-lg font-bold ${
                          isLow ? "text-amber-700" : "text-[#0D1B2A]"
                        }`}
                      >
                        {formatNum(ins.stock_actual)}{" "}
                        <span className="text-[11px] font-normal text-slate-500">
                          {ins.unidad}
                        </span>
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Mín: {formatNum(ins.stock_minimo)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* SUB-VISTA 3: CONSUMOS POR PROYECTO / CENTRO DE COSTO */}
      {subTab === "consumos" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Consumos de Materia Prima por Proyecto / Centro de Costo
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {consumosPorProyecto.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                No hay consumos MP registrados aún. Usa &quot;Ingreso / Consumo MP&quot; para cargar salidas a producción.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Centro / Código</th>
                    <th className="px-3 py-2.5">Proyecto</th>
                    <th className="px-3 py-2.5 text-center">Movimientos</th>
                    <th className="px-4 py-2.5 text-right">Total Consumido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {consumosPorProyecto.map((c) => (
                    <tr key={c.codigo} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono font-bold text-[#159F91]">
                        {c.codigo}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#0D1B2A]">
                        {c.nombre}
                      </td>
                      <td className="px-3 py-2 text-center font-mono text-slate-500">
                        {c.movimientos}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-amber-700">
                        {formatNum(c.kilos)} Kg/Unid
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* SUB-VISTA 4: COBERTURA E INSUMOS CRÍTICOS */}
      {subTab === "resinas" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Control de Cobertura e Insumos Críticos (Bajo Mínimo o Déficit)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {criticosBalance.length === 0 ? (
              <p className="py-10 text-center text-xs text-emerald-700">
                Todos los materiales e insumos están cubiertos sobre su stock mínimo y presupuesto.
              </p>
            ) : (
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Material / Insumo</th>
                    <th className="px-3 py-2.5">Rubro</th>
                    <th className="px-3 py-2.5 text-right">Stock Actual</th>
                    <th className="px-3 py-2.5 text-right">Stock Mínimo</th>
                    <th className="px-3 py-2.5 text-right">Comprometido (Presup.)</th>
                    <th className="px-4 py-2.5 text-right">Estado / Déficit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {criticosBalance.map((r) => {
                    const deficit = Math.max(0, r.presupuestado - r.stock_actual);
                    return (
                      <tr key={r.insumo_id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2 font-semibold text-[#0D1B2A]">
                          {r.descripcion}
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className="text-[10px]">
                            {r.rubro}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold">
                          {formatNum(r.stock_actual)} {r.unidad}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-500">
                          {formatNum(r.stock_minimo)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[#0F7E73]">
                          {formatNum(r.presupuestado)} {r.unidad}
                        </td>
                        <td className="px-4 py-2 text-right font-mono font-bold">
                          {deficit > 0 ? (
                            <span className="text-red-600">
                              Faltan {formatNum(deficit)} {r.unidad}
                            </span>
                          ) : (
                            <span className="text-amber-600">Bajo mínimo</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* SUB-VISTA 5: CONTRASTE POR RUBRO */}
      {subTab === "contraste" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Contraste Consolidado por Rubro de Materia Prima
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Rubro / Categoría</th>
                  <th className="px-3 py-2.5 text-center">Insumos</th>
                  <th className="px-3 py-2.5 text-right">Presupuestado</th>
                  <th className="px-3 py-2.5 text-right">Ingresado</th>
                  <th className="px-3 py-2.5 text-right">Consumido</th>
                  <th className="px-4 py-2.5 text-right">Stock Actual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contrasteRubro.map((r) => (
                  <tr key={r.categoria} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-[#0D1B2A]">
                      {r.label}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-slate-500">
                      {r.insumosCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatNum(r.presupuestado)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-700">
                      {formatNum(r.ingresado)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                      {formatNum(r.consumido)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-[#0D1B2A]">
                      {formatNum(r.stockActual)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Dialog Movimiento */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Registrar movimiento de logística / stock</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Tipo de movimiento *</Label>
                <select
                  value={form.tipo}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      tipo: e.target.value as FrpTipoMovimiento,
                    }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  {Object.entries(FRP_TIPO_MOV_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Fecha</Label>
                <Input
                  type="date"
                  value={form.fecha}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, fecha: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Proyecto (opcional)</Label>
                <select
                  value={form.proyecto_id}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, proyecto_id: e.target.value }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  <option value="">General / Planta</option>
                  {data.proyectos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} — {p.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {form.tipo !== "despacho" && (
                <div className="space-y-1">
                  <Label>Insumo (actualiza stock)</Label>
                  <select
                    value={form.insumo_id}
                    onChange={(e) => {
                      const ins = data.insumos.find(
                        (i) => i.id === e.target.value
                      );
                      setForm((prev) => ({
                        ...prev,
                        insumo_id: e.target.value,
                        descripcion: ins?.descripcion ?? prev.descripcion,
                        unidad: ins?.unidad ?? prev.unidad,
                      }));
                    }}
                    className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                  >
                    <option value="">Sin vincular a catálogo</option>
                    {data.insumos.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.descripcion}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label>Descripción *</Label>
              <Input
                required
                placeholder={
                  form.tipo === "despacho"
                    ? "Ej. Despacho 2 Cubiertas FRP en camión plano"
                    : "Ej. Consumo laminado Estanque T-101"
                }
                value={form.descripcion}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, descripcion: e.target.value }))
                }
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Cantidad *</Label>
                <Input
                  type="number"
                  step="any"
                  required
                  value={form.cantidad}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      cantidad: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Unidad</Label>
                <Input
                  value={form.unidad}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, unidad: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Guía / Factura</Label>
                <Input
                  placeholder="GD-4521"
                  value={form.documento_ref}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      documento_ref: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            {form.tipo === "despacho" && (
              <div className="space-y-1">
                <Label>Destino / Faena</Label>
                <Input
                  placeholder="Ej. Faena Antofagasta — Bodega Norte"
                  value={form.destino}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, destino: e.target.value }))
                  }
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar movimiento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
