"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import type {
  FrpBootstrapData,
  FrpEstadoRequisicion,
  FrpRequisicion,
} from "@/types/frp";
import { FRP_ESTADO_REQ_LABELS } from "@/types/frp";
import { formatNum, frpFetch } from "../frp-client";
import { Card, CardContent } from "@/components/ui/card";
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

interface RequisicionesViewProps {
  moduleId: string;
  data: FrpBootstrapData;
  selectedProyectoId: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

const ESTADO_CLASSES: Record<FrpEstadoRequisicion, string> = {
  borrador: "border-slate-200 bg-slate-50 text-slate-600",
  emitida: "border-sky-200 bg-sky-50 text-sky-700",
  parcial: "border-amber-200 bg-amber-50 text-amber-700",
  recibida: "border-emerald-200 bg-emerald-50 text-emerald-700",
  anulada: "border-red-200 bg-red-50 text-red-700",
};

interface DraftLine {
  insumo_id: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
}

export function RequisicionesView({
  moduleId,
  data,
  selectedProyectoId,
  onRefresh,
  onNotify,
}: RequisicionesViewProps) {
  const effectiveProjectId =
    selectedProyectoId !== "ALL"
      ? selectedProyectoId
      : data.proyectos[0]?.id ?? "";

  const requisiciones = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.requisiciones
        : data.requisiciones.filter((r) => r.proyecto_id === selectedProyectoId),
    [data.requisiciones, selectedProyectoId]
  );

  const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    proyecto_id: effectiveProjectId,
    folio: "",
    proveedor: "",
    fecha_emision: new Date().toISOString().slice(0, 10),
    fecha_esperada: "",
    observaciones: "",
  });
  const [lines, setLines] = useState<DraftLine[]>([
    { insumo_id: "", descripcion: "", cantidad: 100, unidad: "Kg" },
  ]);

  function openCreate() {
    const suggestedFolio = `REQ-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(100 + Math.random() * 899)}`;
    const firstIns = data.insumos[0];
    setForm({
      proyecto_id: effectiveProjectId,
      folio: suggestedFolio,
      proveedor: "",
      fecha_emision: new Date().toISOString().slice(0, 10),
      fecha_esperada: "",
      observaciones: "",
    });
    setLines([
      {
        insumo_id: firstIns?.id ?? "",
        descripcion: firstIns?.descripcion ?? "",
        cantidad: 100,
        unidad: firstIns?.unidad ?? "Kg",
      },
    ]);
    setCreateOpen(true);
  }

  function addLine() {
    const firstIns = data.insumos[0];
    setLines((prev) => [
      ...prev,
      {
        insumo_id: firstIns?.id ?? "",
        descripcion: firstIns?.descripcion ?? "",
        cantidad: 50,
        unidad: firstIns?.unidad ?? "Kg",
      },
    ]);
  }

  function updateLine(idx: number, patch: Partial<DraftLine>) {
    setLines((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, ...patch } : l))
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/requisiciones", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          proyecto_id: form.proyecto_id || effectiveProjectId,
          items: lines.map((l) => ({
            insumo_id: l.insumo_id || null,
            descripcion: l.descripcion.trim(),
            cantidad: Number(l.cantidad) || 0,
            unidad: l.unidad || "Kg",
          })),
        }),
      });
      setCreateOpen(false);
      onNotify("success", `Requisición ${form.folio} creada correctamente.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo crear la requisición."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkReceived(req: FrpRequisicion) {
    const addStock = window.confirm(
      `¿Marcar ${req.folio} como RECIBIDA y sumar automáticamente sus ítems al Stock de Planta?`
    );
    try {
      await frpFetch(moduleId, `/api/frp/requisiciones/${req.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          estado: "recibida",
          ingresar_a_stock: addStock,
        }),
      });
      onNotify(
        "success",
        addStock
          ? `OC ${req.folio} marcada como recibida e ingresada al stock.`
          : `OC ${req.folio} marcada como recibida.`
      );
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al actualizar OC."
      );
    }
  }

  async function handleDelete(req: FrpRequisicion) {
    if (!window.confirm(`¿Eliminar la requisición ${req.folio}?`)) return;
    try {
      await frpFetch(moduleId, `/api/frp/requisiciones/${req.id}`, {
        method: "DELETE",
      });
      onNotify("success", `Requisición ${req.folio} eliminada.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar."
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="text-xs text-slate-600">
          <strong className="text-[#0D1B2A]">{requisiciones.length}</strong>{" "}
          requisiciones / órdenes de compra registradas
        </div>
        <Button
          type="button"
          size="sm"
          disabled={data.proyectos.length === 0}
          className="bg-[#0D1B2A] hover:bg-[#159F91]"
          onClick={openCreate}
        >
          <Plus className="h-4 w-4" />
          Nueva requisición (OC)
        </Button>
      </div>

      {requisiciones.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No hay requisiciones emitidas aún. Crea una requisición multi-ítem para gestionar abastecimiento de materia prima.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requisiciones.map((req) => (
            <Card key={req.id} className="border-slate-200/90">
              <CardContent className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#0D1B2A]">
                        {req.folio}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold ${ESTADO_CLASSES[req.estado]}`}
                      >
                        {FRP_ESTADO_REQ_LABELS[req.estado]}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {proyMap.get(req.proyecto_id)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Emisión: {req.fecha_emision}
                      {req.fecha_esperada
                        ? ` · Esperada en planta: ${req.fecha_esperada}`
                        : ""}
                      {req.proveedor ? ` · Proveedor: ${req.proveedor}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {req.estado !== "recibida" && req.estado !== "anulada" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 border-emerald-300 bg-emerald-50 text-xs text-emerald-700 hover:bg-emerald-100"
                        onClick={() => handleMarkReceived(req)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Marcar recibida
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => handleDelete(req)}
                      title="Eliminar"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </div>
                </div>

                {req.items.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-100">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5">Ítem / Insumo</th>
                          <th className="px-3 py-1.5 text-right">Solicitado</th>
                          <th className="px-3 py-1.5 text-right">Recibido</th>
                          <th className="px-3 py-1.5">Unidad</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {req.items.map((it) => (
                          <tr key={it.id}>
                            <td className="px-3 py-1.5 font-medium text-slate-800">
                              {it.descripcion}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {formatNum(it.cantidad)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono text-emerald-700">
                              {formatNum(it.cantidad_recibida)}
                            </td>
                            <td className="px-3 py-1.5 text-slate-500">
                              {it.unidad}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dialog Nueva Requisición Multi-Ítem */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nueva requisición / Orden de Compra (OC)</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Proyecto *</Label>
                <select
                  required
                  value={form.proyecto_id}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, proyecto_id: e.target.value }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                >
                  {data.proyectos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} — {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Folio *</Label>
                <Input
                  required
                  value={form.folio}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, folio: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Proveedor</Label>
                <Input
                  placeholder="Ej. Polímeros Chile"
                  value={form.proveedor}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, proveedor: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fecha emisión</Label>
                <Input
                  type="date"
                  value={form.fecha_emision}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      fecha_emision: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fecha esperada en planta</Label>
                <Input
                  type="date"
                  value={form.fecha_esperada}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      fecha_esperada: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Líneas de materia prima / insumos *</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={addLine}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar línea
                </Button>
              </div>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid items-center gap-2 sm:grid-cols-12"
                  >
                    <select
                      value={line.insumo_id}
                      onChange={(e) => {
                        const ins = data.insumos.find(
                          (i) => i.id === e.target.value
                        );
                        updateLine(idx, {
                          insumo_id: e.target.value,
                          descripcion: ins?.descripcion ?? line.descripcion,
                          unidad: ins?.unidad ?? line.unidad,
                        });
                      }}
                      className="h-9 rounded border border-slate-200 bg-white px-2 text-xs sm:col-span-5"
                    >
                      <option value="">Ítem libre (sin catálogo)</option>
                      {data.insumos.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.descripcion}
                        </option>
                      ))}
                    </select>
                    <Input
                      required
                      placeholder="Descripción"
                      value={line.descripcion}
                      onChange={(e) =>
                        updateLine(idx, { descripcion: e.target.value })
                      }
                      className="h-9 text-xs sm:col-span-3"
                    />
                    <Input
                      type="number"
                      min={0.01}
                      step="any"
                      required
                      value={line.cantidad}
                      onChange={(e) =>
                        updateLine(idx, {
                          cantidad: Number(e.target.value) || 0,
                        })
                      }
                      className="h-9 text-xs sm:col-span-2"
                    />
                    <Input
                      value={line.unidad}
                      onChange={(e) =>
                        updateLine(idx, { unidad: e.target.value })
                      }
                      className="h-9 text-xs sm:col-span-1"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={lines.length === 1}
                      onClick={() =>
                        setLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="h-8 w-8 sm:col-span-1"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Emitir requisición
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
