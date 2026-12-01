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
  FRP_CATEGORIA_LABELS,
  FRP_TIPO_MOV_LABELS,
} from "@/types/frp";
import { formatNum, frpFetch } from "../frp-client";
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
  const movimientos = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.movimientos
        : data.movimientos.filter((m) => m.proyecto_id === selectedProyectoId),
    [data.movimientos, selectedProyectoId]
  );

  const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));
  const insMap = new Map(data.insumos.map((i) => [i.id, i.descripcion]));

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

  function openDialog(tipo: FrpTipoMovimiento) {
    const firstIns = data.insumos[0];
    setForm({
      tipo,
      estado: tipo === "despacho" ? "en_transito" : "completado",
      fecha: new Date().toISOString().slice(0, 10),
      proyecto_id: selectedProyectoId !== "ALL" ? selectedProyectoId : "",
      insumo_id: tipo === "despacho" ? "" : firstIns?.id ?? "",
      documento_ref: "",
      descripcion:
        tipo === "despacho" ? "" : firstIns?.descripcion ?? "",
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

  return (
    <div className="space-y-5">
      {/* Acciones rápidas */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="text-xs text-slate-600">
          Control de <strong className="text-[#0D1B2A]">Stock de Planta</strong>{" "}
          (ingresos/consumos MP) y{" "}
          <strong className="text-[#0D1B2A]">Despachos a Obra</strong>.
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

      {/* Tarjetas de Stock de Planta */}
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
                      {FRP_CATEGORIA_LABELS[ins.categoria]}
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

      {/* Historial de Movimientos y Despachos */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
            Movimientos de Bodega y Despachos ({movimientos.length})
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
                    ? "Ej. Despacho 2 Cubiertas FRP Gajo A en camión plano"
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
