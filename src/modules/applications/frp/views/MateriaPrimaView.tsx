"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import type { FrpBootstrapData } from "@/types/frp";
import { FRP_RUBRO_SUGERIDOS } from "@/types/frp";
import { computeFrpBalance, formatNum, frpFetch } from "../frp-client";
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

interface MateriaPrimaViewProps {
  moduleId: string;
  data: FrpBootstrapData;
  selectedProyectoId: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

function getNextWeeks(count = 6): string[] {
  const weeks: string[] = [];
  const now = new Date();
  const day = now.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + mondayOffset);
  for (let i = 0; i < count; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i * 7);
    weeks.push(d.toISOString().slice(0, 10));
  }
  return weeks;
}

export function MateriaPrimaView({
  moduleId,
  data,
  selectedProyectoId,
  onRefresh,
  onNotify,
}: MateriaPrimaViewProps) {
  const [subTab, setSubTab] = useState<
    "balance" | "proyeccion" | "consolidado" | "catalogo"
  >("balance");

  const effectiveProjectId =
    selectedProyectoId !== "ALL"
      ? selectedProyectoId
      : data.proyectos[0]?.id ?? "";

  const balance = useMemo(
    () => computeFrpBalance(data, selectedProyectoId),
    [data, selectedProyectoId]
  );

  const semanas = useMemo(() => {
    const set = new Set<string>(getNextWeeks(6));
    for (const p of data.proyecciones) {
      set.add(p.semana);
    }
    return Array.from(set).sort();
  }, [data.proyecciones]);

  const [presupOpen, setPresupOpen] = useState(false);
  const [insumoOpen, setInsumoOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [presupForm, setPresupForm] = useState({
    proyecto_id: effectiveProjectId,
    insumo_id: data.insumos[0]?.id ?? "",
    cantidad_presupuestada: 0,
    unidad: "Kg",
    notas: "",
  });

  const [insumoForm, setInsumoForm] = useState({
    codigo: "",
    descripcion: "",
    unidad: "Unid",
    rubro: "Materiales",
    stock_actual: 0,
    stock_minimo: 10,
  });
  const [seedingTemplate, setSeedingTemplate] = useState(false);

  async function handleSeedTemplate(
    template: "construccion" | "manufactura" | "servicios" | "frp"
  ) {
    setSeedingTemplate(true);
    try {
      const res = await frpFetch<{ inserted: number }>(
        moduleId,
        "/api/frp/materia-prima",
        {
          method: "POST",
          body: JSON.stringify({ action: "seed_template", template }),
        }
      );
      onNotify(
        "success",
        res.inserted > 0
          ? `Se cargaron ${res.inserted} ítems de la plantilla seleccionada.`
          : "Los ítems de esa plantilla ya existen en tu catálogo."
      );
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo cargar la plantilla."
      );
    } finally {
      setSeedingTemplate(false);
    }
  }

  async function handleSavePresupuesto(e: React.FormEvent) {
    e.preventDefault();
    const pid = presupForm.proyecto_id || effectiveProjectId;
    if (!pid || !presupForm.insumo_id) {
      onNotify("error", "Seleccione un proyecto y un insumo.");
      return;
    }
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/materia-prima", {
        method: "POST",
        body: JSON.stringify({
          action: "upsert_presupuesto",
          ...presupForm,
          proyecto_id: pid,
        }),
      });
      setPresupOpen(false);
      onNotify("success", "Cubicación / presupuesto de MP actualizado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo guardar."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveInsumo(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/materia-prima", {
        method: "POST",
        body: JSON.stringify({ action: "create_insumo", ...insumoForm }),
      });
      setInsumoOpen(false);
      setInsumoForm({
        codigo: "",
        descripcion: "",
        unidad: "Unid",
        rubro: "Materiales",
        stock_actual: 0,
        stock_minimo: 10,
      });
      onNotify("success", "Insumo agregado al catálogo.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo crear el insumo."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleProyeccionBlur(
    insumoId: string,
    semana: string,
    rawVal: string
  ) {
    if (!effectiveProjectId) return;
    const cantidad = Math.max(0, Number(rawVal) || 0);
    try {
      await frpFetch(moduleId, "/api/frp/materia-prima", {
        method: "POST",
        body: JSON.stringify({
          action: "upsert_proyeccion",
          proyecto_id: effectiveProjectId,
          insumo_id: insumoId,
          semana,
          cantidad,
        }),
      });
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al guardar proyección."
      );
    }
  }

  async function handleUpdateInsumoStock(
    id: string,
    field: "stock_actual" | "stock_minimo",
    value: number
  ) {
    try {
      await frpFetch(moduleId, "/api/frp/materia-prima", {
        method: "POST",
        body: JSON.stringify({
          action: "update_insumo",
          id,
          [field]: Math.max(0, value),
        }),
      });
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al actualizar stock."
      );
    }
  }

  async function handleDeleteInsumo(id: string, descripcion: string) {
    if (!window.confirm(`¿Eliminar "${descripcion}" del catálogo?`)) return;
    try {
      await frpFetch(moduleId, "/api/frp/materia-prima", {
        method: "POST",
        body: JSON.stringify({ action: "delete_insumo", id }),
      });
      onNotify("success", `"${descripcion}" eliminado del catálogo.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar el ítem."
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "balance", label: "Balance y Presupuesto" },
            { id: "proyeccion", label: "Matriz por Proyecto" },
            { id: "consolidado", label: "Matriz Consolidada" },
            { id: "catalogo", label: `Catálogo (${data.insumos.length})` },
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

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]">
            <Sparkles className="h-3.5 w-3.5 text-[#159F91]" />
            <select
              aria-label="Cargar plantilla de materiales por industria"
              disabled={seedingTemplate}
              defaultValue=""
              onChange={(e) => {
                const v = e.target.value as
                  | ""
                  | "construccion"
                  | "manufactura"
                  | "servicios"
                  | "frp";
                if (v) {
                  handleSeedTemplate(v);
                  e.target.value = "";
                }
              }}
              className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="">Cargar plantilla por rubro...</option>
              <option value="construccion">Construcción / Obras</option>
              <option value="manufactura">Manufactura / Industrial</option>
              <option value="servicios">Servicios / Consultoría / TI</option>
              <option value="frp">Compuestos FRP (Fibras/Resinas)</option>
            </select>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setInsumoOpen(true)}
          >
            <Plus className="h-4 w-4 text-[#159F91]" />
            Nuevo material/insumo
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={data.proyectos.length === 0 || data.insumos.length === 0}
            className="bg-[#0D1B2A] hover:bg-[#159F91]"
            onClick={() => {
              setPresupForm({
                proyecto_id: effectiveProjectId,
                insumo_id: data.insumos[0]?.id ?? "",
                cantidad_presupuestada: 0,
                unidad: data.insumos[0]?.unidad ?? "Unid",
                notas: "",
              });
              setPresupOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Presupuestar ítem
          </Button>
        </div>
      </div>

      {/* Sub-vista 1: Balance */}
      {subTab === "balance" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Insumo</th>
                  <th className="px-3 py-3">Categoría</th>
                  <th className="px-3 py-3 text-right">Presupuestado</th>
                  <th className="px-3 py-3 text-right">Proyectado</th>
                  <th className="px-3 py-3 text-right">Solicitado (OC)</th>
                  <th className="px-3 py-3 text-right">Recibido</th>
                  <th className="px-3 py-3 text-right">Stock Actual</th>
                  <th className="px-4 py-3 text-right">Saldo por Pedir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balance.map((row) => (
                  <tr key={row.insumo_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-[#0D1B2A]">
                        {row.descripcion}
                      </span>
                      {row.codigo && (
                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                          {row.codigo}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant="outline" className="text-[10px]">
                        {row.rubro}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0D1B2A]">
                      {formatNum(row.presupuestado)} {row.unidad}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                      {formatNum(row.proyectado)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#0F7E73]">
                      {formatNum(row.solicitado)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                      {formatNum(row.recibido)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      <span
                        className={
                          row.stock_minimo > 0 &&
                          row.stock_actual <= row.stock_minimo
                            ? "font-bold text-amber-600"
                            : "text-slate-700"
                        }
                      >
                        {formatNum(row.stock_actual)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold">
                      <span
                        className={
                          row.saldo_por_pedir > 0
                            ? "text-red-600"
                            : "text-emerald-600"
                        }
                      >
                        {formatNum(row.saldo_por_pedir)} {row.unidad}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Sub-vista 2: Matriz por Proyecto */}
      {subTab === "proyeccion" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-4">
            {!effectiveProjectId ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Crea o selecciona un proyecto para editar su proyección semanal.
              </p>
            ) : (
              <div className="space-y-2 overflow-x-auto">
                <p className="text-[11px] text-slate-500">
                  Editando matriz semanal del proyecto{" "}
                  <strong className="text-[#0D1B2A]">
                    {
                      data.proyectos.find((p) => p.id === effectiveProjectId)
                        ?.codigo
                    }
                  </strong>
                  . Escribe la cantidad y sal del campo para guardar.
                </p>
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5">Insumo</th>
                      {semanas.map((s) => (
                        <th key={s} className="px-2 py-2.5 text-center font-mono">
                          {s}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.insumos.map((ins) => {
                      const rowTotal = semanas.reduce((acc, sem) => {
                        const ex = data.proyecciones.find(
                          (p) =>
                            p.proyecto_id === effectiveProjectId &&
                            p.insumo_id === ins.id &&
                            p.semana === sem
                        );
                        return acc + (ex?.cantidad ?? 0);
                      }, 0);
                      return (
                        <tr key={ins.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-medium text-[#0D1B2A]">
                            {ins.descripcion}{" "}
                            <span className="text-[10px] text-slate-400">
                              ({ins.unidad})
                            </span>
                          </td>
                          {semanas.map((sem) => {
                            const existing = data.proyecciones.find(
                              (p) =>
                                p.proyecto_id === effectiveProjectId &&
                                p.insumo_id === ins.id &&
                                p.semana === sem
                            );
                            return (
                              <td key={sem} className="px-1.5 py-1.5 text-center">
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  defaultValue={existing?.cantidad ?? ""}
                                  key={`${effectiveProjectId}-${ins.id}-${sem}-${existing?.cantidad ?? 0}`}
                                  onBlur={(ev) =>
                                    handleProyeccionBlur(
                                      ins.id,
                                      sem,
                                      ev.target.value
                                    )
                                  }
                                  placeholder="0"
                                  className="h-8 w-20 rounded border border-slate-200 px-2 text-right font-mono text-xs focus:border-[#159F91] focus:outline-none"
                                />
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-right font-mono font-bold text-[#0F7E73]">
                            {formatNum(rowTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Sub-vista 3: Matriz Consolidada (Todos los proyectos sumados por semana) */}
      {subTab === "consolidado" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-[#0D1B2A] text-[11px] font-semibold text-white">
                <tr>
                  <th className="px-4 py-2.5">Material / Insumo (Consolidado)</th>
                  {semanas.map((s) => (
                    <th key={s} className="px-2 py-2.5 text-right font-mono text-[#5EEAD4]">
                      {s}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-right">Total Req.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.insumos.map((ins) => {
                  let totalRow = 0;
                  const vals = semanas.map((sem) => {
                    const sum = data.proyecciones
                      .filter((p) => p.insumo_id === ins.id && p.semana === sem)
                      .reduce((acc, p) => acc + p.cantidad, 0);
                    totalRow += sum;
                    return sum;
                  });
                  return (
                    <tr key={ins.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                        {ins.descripcion}{" "}
                        <span className="text-[10px] text-slate-400">
                          ({ins.unidad})
                        </span>
                      </td>
                      {vals.map((v, idx) => (
                        <td
                          key={semanas[idx]}
                          className={`px-2 py-2 text-right font-mono ${
                            v > 0
                              ? "font-semibold text-[#0D1B2A]"
                              : "text-slate-300"
                          }`}
                        >
                          {v > 0 ? formatNum(v) : "—"}
                        </td>
                      ))}
                      <td className="px-4 py-2 text-right font-mono font-bold text-[#0F7E73]">
                        {formatNum(totalRow)} {ins.unidad}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Sub-vista 4: Catálogo editable */}
      {subTab === "catalogo" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-3 py-3">Categoría</th>
                  <th className="px-3 py-3">Unidad</th>
                  <th className="px-3 py-3 text-right">Stock Actual</th>
                  <th className="px-3 py-3 text-right">Stock Mínimo</th>
                  <th className="px-4 py-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.insumos.map((ins) => (
                  <tr key={ins.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-mono text-slate-500">
                      {ins.codigo || "—"}
                    </td>
                    <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                      {ins.descripcion}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant="outline" className="text-[10px]">
                        {ins.rubro}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{ins.unidad}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="any"
                        defaultValue={ins.stock_actual}
                        key={`${ins.id}-sa-${ins.stock_actual}`}
                        onBlur={(ev) => {
                          const v = Number(ev.target.value) || 0;
                          if (v !== ins.stock_actual) {
                            handleUpdateInsumoStock(ins.id, "stock_actual", v);
                          }
                        }}
                        className="h-7 w-24 rounded border border-slate-200 px-2 text-right font-mono text-xs"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="any"
                        defaultValue={ins.stock_minimo}
                        key={`${ins.id}-sm-${ins.stock_minimo}`}
                        onBlur={(ev) => {
                          const v = Number(ev.target.value) || 0;
                          if (v !== ins.stock_minimo) {
                            handleUpdateInsumoStock(ins.id, "stock_minimo", v);
                          }
                        }}
                        className="h-7 w-24 rounded border border-slate-200 px-2 text-right font-mono text-xs"
                      />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() =>
                          handleDeleteInsumo(ins.id, ins.descripcion)
                        }
                        title="Eliminar del catálogo"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Dialog Presupuesto MP */}
      <Dialog open={presupOpen} onOpenChange={setPresupOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Asignar presupuesto / cubicación MP</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSavePresupuesto} className="space-y-3.5">
            <div className="space-y-1">
              <Label>Proyecto *</Label>
              <select
                required
                value={presupForm.proyecto_id}
                onChange={(e) =>
                  setPresupForm((prev) => ({ ...prev, proyecto_id: e.target.value }))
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
              <Label>Insumo *</Label>
              <select
                required
                value={presupForm.insumo_id}
                onChange={(e) => {
                  const ins = data.insumos.find((i) => i.id === e.target.value);
                  setPresupForm((prev) => ({
                    ...prev,
                    insumo_id: e.target.value,
                    unidad: ins?.unidad ?? prev.unidad,
                  }));
                }}
                className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                {data.insumos.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.descripcion} ({i.unidad})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Cantidad presupuestada *</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={presupForm.cantidad_presupuestada}
                  onChange={(e) =>
                    setPresupForm((prev) => ({
                      ...prev,
                      cantidad_presupuestada: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Unidad</Label>
                <Input
                  value={presupForm.unidad}
                  onChange={(e) =>
                    setPresupForm((prev) => ({ ...prev, unidad: e.target.value }))
                  }
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPresupOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar presupuesto
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Nuevo Material / Insumo */}
      <Dialog open={insumoOpen} onOpenChange={setInsumoOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nuevo material, insumo o equipo</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveInsumo} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Código</Label>
                <Input
                  placeholder="MAT-01"
                  value={insumoForm.codigo}
                  onChange={(e) =>
                    setInsumoForm((prev) => ({ ...prev, codigo: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Rubro / Categoría *</Label>
                <Input
                  required
                  list="frp-rubros-datalist"
                  placeholder="Materiales, Equipos, Servicios..."
                  value={insumoForm.rubro}
                  onChange={(e) =>
                    setInsumoForm((prev) => ({ ...prev, rubro: e.target.value }))
                  }
                />
                <datalist id="frp-rubros-datalist">
                  {FRP_RUBRO_SUGERIDOS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Descripción *</Label>
              <Input
                required
                placeholder="Ej. Cable estructurado Cat6 / Cemento / Licencia..."
                value={insumoForm.descripcion}
                onChange={(e) =>
                  setInsumoForm((prev) => ({
                    ...prev,
                    descripcion: e.target.value,
                  }))
                }
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Unidad</Label>
                <Input
                  value={insumoForm.unidad}
                  onChange={(e) =>
                    setInsumoForm((prev) => ({ ...prev, unidad: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Stock inicial</Label>
                <Input
                  type="number"
                  step="any"
                  value={insumoForm.stock_actual}
                  onChange={(e) =>
                    setInsumoForm((prev) => ({
                      ...prev,
                      stock_actual: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Stock mínimo</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={insumoForm.stock_minimo}
                  onChange={(e) =>
                    setInsumoForm((prev) => ({
                      ...prev,
                      stock_minimo: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setInsumoOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Crear insumo
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
