"use client";

import { useMemo, useRef, useState } from "react";
import { FileUp, GanttChart, Layers, Loader2, Plus, Trash2 } from "lucide-react";
import type {
  FrpComponente,
  FrpEstadoComponente,
  FrpProyecto,
  FrpTipoHito,
} from "@/types/frp";
import { FRP_ETAPA_LABELS } from "@/types/frp";
import { frpFetch } from "../frp-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface GanttViewProps {
  moduleId: string;
  proyectos: FrpProyecto[];
  componentes: FrpComponente[];
  selectedProyectoId: string;
  onSelectProyecto: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

const ESTADO_BAR_COLOR: Record<FrpEstadoComponente, string> = {
  Pendiente: "bg-slate-400",
  "En Fabricación": "bg-[#159F91]",
  Retrasado: "bg-red-500",
  Finalizado: "bg-emerald-600",
};

const ESTADO_BADGE: Record<FrpEstadoComponente, string> = {
  Pendiente: "border-slate-200 bg-slate-50 text-slate-600",
  "En Fabricación": "border-[#159F91]/40 bg-[#EBF7F5] text-[#0F7E73]",
  Retrasado: "border-red-200 bg-red-50 text-red-700",
  Finalizado: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

function toTime(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

export function GanttView({
  moduleId,
  proyectos,
  componentes,
  selectedProyectoId,
  onSelectProyecto,
  onRefresh,
  onNotify,
}: GanttViewProps) {
  const [subTab, setSubTab] = useState<"general" | "detalle">(
    selectedProyectoId === "ALL" ? "general" : "detalle"
  );
  const [escala, setEscala] = useState<"dia" | "semana" | "mes">("semana");

  const effectiveProjectId =
    selectedProyectoId !== "ALL" ? selectedProyectoId : proyectos[0]?.id ?? "";

  const scopedComps = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? componentes
        : componentes.filter((c) => c.proyecto_id === selectedProyectoId),
    [componentes, selectedProyectoId]
  );

  // Rango temporal unificado para General o Detalle
  const timeline = useMemo(() => {
    const times: number[] = [];
    if (subTab === "general") {
      for (const p of proyectos) {
        const s = toTime(p.fecha_inicio);
        const e = toTime(p.fecha_fin);
        if (s !== null) times.push(s);
        if (e !== null) times.push(e);
      }
    } else {
      for (const c of scopedComps) {
        const s = toTime(c.fecha_inicio);
        const e = toTime(c.fecha_fin);
        if (s !== null) times.push(s);
        if (e !== null) times.push(e);
      }
    }
    const now = Date.now();
    const min = times.length > 0 ? Math.min(...times) : now;
    const max =
      times.length > 0
        ? Math.max(...times, min + 14 * 86400000)
        : now + 30 * 86400000;
    const span = Math.max(7 * 86400000, max - min);

    const tickCount = escala === "dia" ? 10 : escala === "semana" ? 6 : 4;
    const ticks: { label: string }[] = [];
    for (let i = 0; i <= tickCount; i++) {
      const t = min + (span * i) / tickCount;
      const d = new Date(t);
      ticks.push({
        label:
          escala === "mes"
            ? d.toLocaleDateString("es-CL", {
                month: "short",
                year: "2-digit",
                timeZone: "UTC",
              })
            : d.toLocaleDateString("es-CL", {
                day: "2-digit",
                month: "short",
                timeZone: "UTC",
              }),
      });
    }
    return { min, max, span, ticks };
  }, [subTab, proyectos, scopedComps, escala]);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [replaceOnImport, setReplaceOnImport] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    proyecto_id: effectiveProjectId,
    descripcion: "",
    cantidad: "",
    tipo_hito: "fabricacion" as FrpTipoHito,
    fecha_inicio: new Date().toISOString().slice(0, 10),
    fecha_fin: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    porcentaje: 0,
    hh_estimadas: 0,
  });

  const proyMap = new Map(proyectos.map((p) => [p.id, p.codigo]));

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const pid = form.proyecto_id || effectiveProjectId;
    if (!pid) {
      onNotify("error", "Primero crea un proyecto en la pestaña Proyectos.");
      return;
    }
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/componentes", {
        method: "POST",
        body: JSON.stringify({ ...form, proyecto_id: pid }),
      });
      setCreateOpen(false);
      setForm((prev) => ({
        ...prev,
        descripcion: "",
        cantidad: "",
        porcentaje: 0,
      }));
      setSubTab("detalle");
      onNotify("success", "Tarea agregada al cronograma Gantt.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo crear la tarea."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickProgress(comp: FrpComponente, nextPct: number) {
    try {
      await frpFetch(moduleId, `/api/frp/componentes/${comp.id}`, {
        method: "PATCH",
        body: JSON.stringify({ porcentaje: nextPct }),
      });
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al actualizar avance."
      );
    }
  }

  async function handleDelete(comp: FrpComponente) {
    if (!window.confirm(`¿Eliminar la tarea "${comp.descripcion}"?`)) return;
    try {
      await frpFetch(moduleId, `/api/frp/componentes/${comp.id}`, {
        method: "DELETE",
      });
      onNotify("success", "Tarea eliminada del Gantt.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar."
      );
    }
  }

  async function handleXmlSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!effectiveProjectId) {
      onNotify("error", "Selecciona un proyecto antes de importar un XML.");
      return;
    }

    setImporting(true);
    try {
      const xmlText = await file.text();
      const res = await frpFetch<{ imported_count: number }>(
        moduleId,
        "/api/frp/componentes/import-xml",
        {
          method: "POST",
          body: JSON.stringify({
            proyecto_id: effectiveProjectId,
            xml: xmlText,
            reemplazar: replaceOnImport,
          }),
        }
      );
      onNotify(
        "success",
        `Se importaron ${res.imported_count} tareas desde MS Project XML.`
      );
      if (selectedProyectoId === "ALL") {
        onSelectProyecto(effectiveProjectId);
      }
      setSubTab("detalle");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al importar XML."
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Barra superior con sub-vistas General / Detalle + Escala Día/Semana/Mes + XML */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSubTab("general")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === "general"
                  ? "bg-[#0D1B2A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Gantt General ({proyectos.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("detalle")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === "detalle"
                  ? "bg-[#0D1B2A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <GanttChart className="h-3.5 w-3.5" />
              Gantt Detalle ({scopedComps.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
              {(["dia", "semana", "mes"] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setEscala(sc)}
                  className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                    escala === sc
                      ? "bg-white text-[#0D1B2A] shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {sc === "dia" ? "Día" : sc === "semana" ? "Semana" : "Mes"}
                </button>
              ))}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              className="hidden"
              onChange={handleXmlSelected}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={importing || proyectos.length === 0}
              onClick={() => fileInputRef.current?.click()}
            >
              {importing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileUp className="h-3.5 w-3.5 text-[#159F91]" />
              )}
              Importar MS Project (.xml)
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
              disabled={proyectos.length === 0}
              onClick={() => {
                setForm((prev) => ({ ...prev, proyecto_id: effectiveProjectId }));
                setCreateOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Nueva tarea
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
          <span>
            Modo importación XML:{" "}
            <label className="ml-1 inline-flex cursor-pointer items-center gap-1">
              <input
                type="radio"
                name="xml-mode"
                checked={replaceOnImport}
                onChange={() => setReplaceOnImport(true)}
              />
              Reemplazar tareas
            </label>
            <label className="ml-3 inline-flex cursor-pointer items-center gap-1">
              <input
                type="radio"
                name="xml-mode"
                checked={!replaceOnImport}
                onChange={() => setReplaceOnImport(false)}
              />
              Fusionar (agregar)
            </label>
          </span>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" /> Pendiente
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#159F91]" /> En Fabricación
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Retrasado
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" /> Finalizado
            </span>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SUB-VISTA 1: GANTT GENERAL (MULTI-PROYECTO)                       */}
      {/* ================================================================= */}
      {subTab === "general" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            {proyectos.length === 0 ? (
              <div className="py-14 text-center text-sm text-slate-500">
                Crea proyectos con fechas de inicio y término para visualizar el Gantt General de planta.
              </div>
            ) : (
              <div className="min-w-[820px]">
                <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] font-semibold text-slate-500">
                  <div className="col-span-4">Proyecto / Cliente</div>
                  <div className="col-span-2 text-center">Etapa · Avance</div>
                  <div className="col-span-6">
                    <div className="flex justify-between">
                      {timeline.ticks.map((tk, idx) => (
                        <span key={idx} className="font-mono text-[10px]">
                          {tk.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {proyectos.map((p) => {
                    const s = toTime(p.fecha_inicio);
                    const e = toTime(p.fecha_fin);
                    let leftPct = 0;
                    let widthPct = 10;
                    if (s !== null) {
                      leftPct = Math.max(
                        0,
                        Math.min(95, ((s - timeline.min) / timeline.span) * 100)
                      );
                      const endTime = e !== null && e > s ? e : s + 7 * 86400000;
                      widthPct = Math.max(
                        4,
                        Math.min(
                          100 - leftPct,
                          ((endTime - s) / timeline.span) * 100
                        )
                      );
                    }
                    const hasDelay = componentes.some(
                      (c) => c.proyecto_id === p.id && c.estado === "Retrasado"
                    );
                    const barColor =
                      p.etapa === "cerrado"
                        ? "bg-emerald-600"
                        : hasDelay
                          ? "bg-red-500"
                          : "bg-[#0D1B2A]";

                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          onSelectProyecto(p.id);
                          setSubTab("detalle");
                        }}
                        className="grid cursor-pointer grid-cols-12 items-center px-4 py-3 text-xs hover:bg-slate-50"
                      >
                        <div className="col-span-4 pr-3 min-w-0">
                          <p className="truncate font-semibold text-[#0D1B2A]">
                            <span className="font-mono text-[#159F91]">
                              {p.codigo}
                            </span>{" "}
                            — {p.nombre}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {p.cliente || "Sin cliente"} · {p.fecha_inicio || "S/F"}{" "}
                            → {p.fecha_fin || "S/F"}
                          </p>
                        </div>
                        <div className="col-span-2 flex items-center justify-center gap-1.5">
                          <Badge variant="outline" className="text-[10px]">
                            {FRP_ETAPA_LABELS[p.etapa]}
                          </Badge>
                          <span className="font-mono text-[11px] font-bold text-[#0D1B2A]">
                            {p.avance_pct}%
                          </span>
                        </div>
                        <div className="col-span-6 px-2">
                          <div className="relative h-6 w-full rounded bg-slate-100">
                            {s !== null && (
                              <div
                                className={`absolute top-0.5 bottom-0.5 rounded ${barColor}`}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                }}
                              >
                                <div
                                  className="h-full rounded-l bg-[#159F91]"
                                  style={{
                                    width: `${Math.min(100, p.avance_pct)}%`,
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ================================================================= */}
      {/* SUB-VISTA 2: GANTT DETALLE (COMPONENTES / TAREAS)                 */}
      {/* ================================================================= */}
      {subTab === "detalle" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            {scopedComps.length === 0 ? (
              <div className="py-14 text-center text-sm text-slate-500">
                No hay tareas en el cronograma. Agrega una tarea manual o importa un XML desde MS Project.
              </div>
            ) : (
              <div className="min-w-[820px]">
                <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] font-semibold text-slate-500">
                  <div className="col-span-4">Componente / Tarea</div>
                  <div className="col-span-2 text-center">Estado · Avance</div>
                  <div className="col-span-5">
                    <div className="flex justify-between">
                      {timeline.ticks.map((tk, idx) => (
                        <span key={idx} className="font-mono text-[10px]">
                          {tk.label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="col-span-1 text-right">Acción</div>
                </div>

                <div className="divide-y divide-slate-100">
                  {scopedComps.map((c) => {
                    const s = toTime(c.fecha_inicio);
                    const e = toTime(c.fecha_fin);
                    let leftPct = 0;
                    let widthPct = 10;
                    if (s !== null) {
                      leftPct = Math.max(
                        0,
                        Math.min(95, ((s - timeline.min) / timeline.span) * 100)
                      );
                      const endTime = e !== null && e > s ? e : s + 3 * 86400000;
                      widthPct = Math.max(
                        3,
                        Math.min(
                          100 - leftPct,
                          ((endTime - s) / timeline.span) * 100
                        )
                      );
                    }

                    return (
                      <div
                        key={c.id}
                        className="grid grid-cols-12 items-center px-4 py-2.5 text-xs hover:bg-slate-50/70"
                      >
                        <div className="col-span-4 pr-3 min-w-0">
                          <p className="truncate font-medium text-[#0D1B2A]">
                            {selectedProyectoId === "ALL" && (
                              <span className="mr-1.5 font-mono text-[10px] text-[#159F91]">
                                [{proyMap.get(c.proyecto_id)}]
                              </span>
                            )}
                            {c.descripcion}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {c.fecha_inicio || "S/F"} → {c.fecha_fin || "S/F"}
                            {c.cantidad ? ` · ${c.cantidad}` : ""}
                            {c.hh_estimadas > 0 ? ` · ${c.hh_estimadas} HH` : ""}
                          </p>
                        </div>

                        <div className="col-span-2 flex items-center justify-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${ESTADO_BADGE[c.estado]}`}
                          >
                            {c.estado}
                          </Badge>
                          <select
                            aria-label={`Avance de ${c.descripcion}`}
                            value={Math.round(c.porcentaje / 10) * 10}
                            onChange={(ev) =>
                              handleQuickProgress(c, Number(ev.target.value))
                            }
                            className="h-6 rounded border border-slate-200 bg-white px-1 text-[10px] font-semibold text-slate-700"
                          >
                            {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(
                              (v) => (
                                <option key={v} value={v}>
                                  {v}%
                                </option>
                              )
                            )}
                          </select>
                        </div>

                        <div className="col-span-5 px-2">
                          <div className="relative h-5 w-full rounded bg-slate-100">
                            {s !== null && (
                              <div
                                title={`${c.descripcion}: ${c.fecha_inicio} → ${c.fecha_fin} (${c.porcentaje}%)`}
                                className={`absolute top-0.5 bottom-0.5 rounded ${ESTADO_BAR_COLOR[c.estado]} opacity-90`}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                }}
                              >
                                <div
                                  className="h-full rounded-l bg-black/20"
                                  style={{
                                    width: `${Math.min(100, c.porcentaje)}%`,
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="col-span-1 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => handleDelete(c)}
                            title="Eliminar tarea"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Agregar componente / tarea al Gantt</DialogTitle>
            <DialogDescription>
              El avance del proyecto se recalcula automáticamente al actualizar sus tareas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3.5">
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
                {proyectos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo} — {p.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Descripción de la tarea *</Label>
              <Input
                required
                placeholder="Ej. Diseño, Ejecución o Entrega Fase 1"
                value={form.descripcion}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, descripcion: e.target.value }))
                }
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Cantidad / Alcance</Label>
                <Input
                  placeholder="Ej. 2 unidades / Fase 1"
                  value={form.cantidad}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, cantidad: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Tipo de hito</Label>
                <select
                  value={form.tipo_hito}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      tipo_hito: e.target.value as FrpTipoHito,
                    }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  <option value="fabricacion">Ejecución / Producción</option>
                  <option value="despacho">Despacho / Entrega</option>
                  <option value="ambos">Ambos</option>
                  <option value="general">General</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">HH Estimadas</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.hh_estimadas}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      hh_estimadas: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Fecha inicio</Label>
                <Input
                  type="date"
                  value={form.fecha_inicio}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, fecha_inicio: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fecha término</Label>
                <Input
                  type="date"
                  value={form.fecha_fin}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, fecha_fin: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Avance (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={form.porcentaje}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      porcentaje: Number(e.target.value) || 0,
                    }))
                  }
                />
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
                Agregar tarea
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
