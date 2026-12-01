"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  Clock,
  Edit3,
  Eye,
  FolderPlus,
  GanttChart,
  Loader2,
  Package,
  Search,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import type {
  FrpBootstrapData,
  FrpEtapaProyecto,
  FrpProyecto,
  FrpTipoProyecto,
} from "@/types/frp";
import {
  FRP_ESTADO_REQ_LABELS,
  FRP_ETAPA_LABELS,
  FRP_TIPO_PROYECTO_LABELS,
} from "@/types/frp";
import { computeFrpBalance, formatNum, frpFetch } from "../frp-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ProyectosViewProps {
  moduleId: string;
  data: FrpBootstrapData;
  onRefresh: () => Promise<void>;
  onOpenProjectTab: (tab: string, proyectoId: string) => void;
  onNotify: (type: "success" | "error", text: string) => void;
}

const ETAPA_CLASSES: Record<FrpEtapaProyecto, string> = {
  borrador: "border-slate-200 bg-slate-50 text-slate-600",
  activado: "border-sky-200 bg-sky-50 text-sky-700",
  planificado: "border-indigo-200 bg-indigo-50 text-indigo-700",
  en_ejecucion: "border-[#159F91]/40 bg-[#EBF7F5] text-[#0F7E73]",
  por_cerrar: "border-amber-200 bg-amber-50 text-amber-700",
  cerrado: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

const EMPTY_FORM = {
  codigo: "",
  nombre: "",
  cliente: "",
  planta: "Sede Principal",
  tipo: "Servicio" as FrpTipoProyecto,
  etapa: "activado" as FrpEtapaProyecto,
  fecha_inicio: "",
  fecha_fin: "",
  avance_pct: 0,
  hh_presupuestadas: 0,
  notas: "",
};

export function ProyectosView({
  moduleId,
  data,
  onRefresh,
  onOpenProjectTab,
  onNotify,
}: ProyectosViewProps) {
  const [subTab, setSubTab] = useState<"activos" | "cerrados" | "tabla">(
    "activos"
  );
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [fichaTab, setFichaTab] = useState<
    "resumen" | "gantt" | "mp" | "requisiciones" | "hh"
  >("resumen");

  const [search, setSearch] = useState("");
  const [etapaFilter, setEtapaFilter] = useState("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FrpProyecto | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const activosCount = data.proyectos.filter(
    (p) => p.etapa !== "cerrado"
  ).length;
  const cerradosCount = data.proyectos.filter(
    (p) => p.etapa === "cerrado"
  ).length;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return data.proyectos.filter((p) => {
      if (subTab === "activos" && p.etapa === "cerrado") return false;
      if (subTab === "cerrados" && p.etapa !== "cerrado") return false;
      const matchTerm =
        !term ||
        p.codigo.toLowerCase().includes(term) ||
        p.nombre.toLowerCase().includes(term) ||
        p.cliente.toLowerCase().includes(term) ||
        p.planta.toLowerCase().includes(term);
      const matchEtapa = etapaFilter === "ALL" || p.etapa === etapaFilter;
      return matchTerm && matchEtapa;
    });
  }, [data.proyectos, subTab, search, etapaFilter]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(p: FrpProyecto) {
    setEditing(p);
    setForm({
      codigo: p.codigo,
      nombre: p.nombre,
      cliente: p.cliente,
      planta: p.planta,
      tipo: p.tipo,
      etapa: p.etapa,
      fecha_inicio: p.fecha_inicio ?? "",
      fecha_fin: p.fecha_fin ?? "",
      avance_pct: p.avance_pct,
      hh_presupuestadas: p.hh_presupuestadas,
      notas: p.notas,
    });
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await frpFetch(moduleId, `/api/frp/proyectos/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        onNotify("success", `Proyecto "${form.codigo}" actualizado.`);
      } else {
        await frpFetch(moduleId, "/api/frp/proyectos", {
          method: "POST",
          body: JSON.stringify(form),
        });
        onNotify("success", `Proyecto "${form.codigo}" creado correctamente.`);
      }
      setDialogOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo guardar el proyecto."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(p: FrpProyecto) {
    if (
      !window.confirm(
        `¿Eliminar el proyecto ${p.codigo} (${p.nombre}) y todas sus tareas, proyecciones y registros asociados?`
      )
    ) {
      return;
    }
    try {
      await frpFetch(moduleId, `/api/frp/proyectos/${p.id}`, {
        method: "DELETE",
      });
      if (fichaId === p.id) setFichaId(null);
      onNotify("success", `Proyecto "${p.codigo}" eliminado.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar."
      );
    }
  }

  // =========================================================================
  // FICHA 360° DE PROYECTO
  // =========================================================================
  const fichaProyecto = fichaId
    ? data.proyectos.find((p) => p.id === fichaId) ?? null
    : null;

  const pComps = fichaProyecto
    ? data.componentes.filter((c) => c.proyecto_id === fichaProyecto.id)
    : [];
  const pReqs = fichaProyecto
    ? data.requisiciones.filter((r) => r.proyecto_id === fichaProyecto.id)
    : [];
  const pHh = fichaProyecto
    ? data.hhDiarias.filter((h) => h.proyecto_id === fichaProyecto.id)
    : [];
  const pBal = fichaProyecto
    ? computeFrpBalance(data, fichaProyecto.id).filter(
        (b) => b.presupuestado > 0 || b.solicitado > 0 || b.consumido > 0
      )
    : [];
  const totalHhEjec = pHh.reduce(
    (s, h) => s + h.horas_normales + h.horas_extras,
    0
  );

  return (
    <div className="space-y-4">
      {fichaProyecto ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFichaId(null)}
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al portafolio
            </Button>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold text-[#159F91]">
                  {fichaProyecto.codigo}
                </span>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${ETAPA_CLASSES[fichaProyecto.etapa]}`}
                >
                  {FRP_ETAPA_LABELS[fichaProyecto.etapa]}
                </Badge>
              </div>
              <h3 className="text-base font-bold text-[#0D1B2A]">
                {fichaProyecto.nombre}
              </h3>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openEdit(fichaProyecto)}
            >
              <Edit3 className="h-3.5 w-3.5" />
              Editar ficha
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-[#0D1B2A] hover:bg-[#159F91]"
              onClick={() => onOpenProjectTab("gantt", fichaProyecto.id)}
            >
              <GanttChart className="h-3.5 w-3.5" />
              Gestionar Gantt
            </Button>
          </div>
        </div>

        {/* Pestañas internas de Ficha 360° */}
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-white p-3">
          {(
            [
              { id: "resumen", label: "Resumen 360°" },
              { id: "gantt", label: `Cronograma (${pComps.length})` },
              { id: "mp", label: `Materia Prima (${pBal.length})` },
              { id: "requisiciones", label: `Requisiciones (${pReqs.length})` },
              { id: "hh", label: `HH (${formatNum(totalHhEjec)})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFichaTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                fichaTab === t.id
                  ? "bg-[#0D1B2A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {fichaTab === "resumen" && (
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">Avance físico</p>
                <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
                  {fichaProyecto.avance_pct}%
                </p>
                <p className="text-[11px] text-slate-400">
                  {fichaProyecto.fecha_inicio || "—"} →{" "}
                  {fichaProyecto.fecha_fin || "—"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">Tareas Gantt</p>
                <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
                  {pComps.length}
                </p>
                <p className="text-[11px] text-slate-400">
                  {pComps.filter((c) => c.estado === "Finalizado").length}{" "}
                  finalizadas
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">OC / Requisiciones</p>
                <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
                  {pReqs.length}
                </p>
                <p className="text-[11px] text-slate-400">
                  {pBal.length} insumos cubicados
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">HH Ejecutadas / Presup.</p>
                <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
                  {formatNum(totalHhEjec)}
                </p>
                <p className="text-[11px] text-slate-400">
                  de {formatNum(fichaProyecto.hh_presupuestadas)} HH presup.
                </p>
              </CardContent>
            </Card>

            <Card className="md:col-span-4">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  Detalles y Notas de Proyecto
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-slate-400">Cliente:</span>{" "}
                  <strong className="text-slate-800">
                    {fichaProyecto.cliente || "—"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400">Planta:</span>{" "}
                  <strong className="text-slate-800">
                    {fichaProyecto.planta}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400">Tipo:</span>{" "}
                  <strong className="text-slate-800">
                    {fichaProyecto.tipo}
                  </strong>
                </div>
                <div className="sm:col-span-3 rounded-lg bg-slate-50 p-3 text-slate-700">
                  {fichaProyecto.notas || "Sin notas registradas."}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {fichaTab === "gantt" && (
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Componente</th>
                    <th className="px-3 py-2.5">Inicio</th>
                    <th className="px-3 py-2.5">Término</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-4 py-2.5 text-right">Avance</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pComps.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2 font-medium">{c.descripcion}</td>
                      <td className="px-3 py-2 font-mono">{c.fecha_inicio || "—"}</td>
                      <td className="px-3 py-2 font-mono">{c.fecha_fin || "—"}</td>
                      <td className="px-3 py-2">{c.estado}</td>
                      <td className="px-4 py-2 text-right font-mono font-bold">
                        {c.porcentaje}%
                      </td>
                    </tr>
                  ))}
                  {pComps.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Sin tareas en el Gantt.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {fichaTab === "mp" && (
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Insumo</th>
                    <th className="px-3 py-2.5 text-right">Presupuestado</th>
                    <th className="px-3 py-2.5 text-right">Solicitado</th>
                    <th className="px-3 py-2.5 text-right">Recibido</th>
                    <th className="px-4 py-2.5 text-right">Saldo por Pedir</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pBal.map((r) => (
                    <tr key={r.insumo_id}>
                      <td className="px-4 py-2 font-medium">{r.descripcion}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNum(r.presupuestado)} {r.unidad}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNum(r.solicitado)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNum(r.recibido)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold">
                        {formatNum(r.saldo_por_pedir)} {r.unidad}
                      </td>
                    </tr>
                  ))}
                  {pBal.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Sin materia prima asignada.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {fichaTab === "requisiciones" && (
          <Card>
            <CardContent className="p-4 space-y-2">
              {pReqs.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold">{r.folio}</span> ·{" "}
                    <span>{r.proveedor || "Sin proveedor"}</span> ·{" "}
                    <span className="text-slate-400">{r.fecha_emision}</span>
                  </div>
                  <Badge variant="outline" className="text-[10px]">
                    {FRP_ESTADO_REQ_LABELS[r.estado]} ({r.items.length} ítems)
                  </Badge>
                </div>
              ))}
              {pReqs.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-400">
                  Sin requisiciones emitidas para este proyecto.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {fichaTab === "hh" && (
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Trabajador</th>
                    <th className="px-3 py-2.5 text-right">Normales</th>
                    <th className="px-3 py-2.5 text-right">Extras</th>
                    <th className="px-4 py-2.5">Actividad</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pHh.map((h) => (
                    <tr key={h.id}>
                      <td className="px-4 py-2 font-mono">{h.fecha}</td>
                      <td className="px-3 py-2 font-medium">
                        {h.trabajador_nombre}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNum(h.horas_normales)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[#D99A55]">
                        {formatNum(h.horas_extras)}
                      </td>
                      <td className="px-4 py-2">{h.actividad || "—"}</td>
                    </tr>
                  ))}
                  {pHh.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Sin jornadas HH cargadas en este proyecto.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}
      </div>
      ) : (
      <>
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "activos", label: `Activos (${activosCount})` },
              { id: "cerrados", label: `Cerrados (${cerradosCount})` },
              { id: "tabla", label: `Tabla Maestra (${data.proyectos.length})` },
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

          <Button
            onClick={openCreate}
            size="sm"
            className="bg-[#0D1B2A] hover:bg-[#159F91]"
          >
            <FolderPlus className="h-4 w-4" />
            Nuevo proyecto
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Buscar por código, nombre o cliente..."
              className="pl-9 h-9 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            value={etapaFilter}
            onChange={(e) => setEtapaFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
          >
            <option value="ALL">Todas las etapas</option>
            {Object.entries(FRP_ETAPA_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No hay proyectos en esta vista. Crea uno nuevo o cambia los filtros.
          </CardContent>
        </Card>
      ) : subTab === "tabla" ? (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Código</th>
                  <th className="px-3 py-2.5">Proyecto</th>
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Etapa</th>
                  <th className="px-3 py-2.5">Fechas</th>
                  <th className="px-3 py-2.5 text-right">Avance</th>
                  <th className="px-3 py-2.5 text-right">HH Presup.</th>
                  <th className="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-mono font-bold text-[#159F91]">
                      {p.codigo}
                    </td>
                    <td className="px-3 py-2 font-medium text-[#0D1B2A]">
                      {p.nombre}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {p.cliente || "—"}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${ETAPA_CLASSES[p.etapa]}`}
                      >
                        {FRP_ETAPA_LABELS[p.etapa]}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                      {p.fecha_inicio || "—"} → {p.fecha_fin || "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {p.avance_pct}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatNum(p.hh_presupuestadas)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() => {
                            setFichaId(p.id);
                            setFichaTab("resumen");
                          }}
                        >
                          Ficha 360°
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => openEdit(p)}
                        >
                          <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p) => (
            <Card
              key={p.id}
              className="flex flex-col justify-between border-slate-200/90 transition hover:border-[#159F91]/40 hover:shadow-sm"
            >
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#159F91]">
                        {p.codigo}
                      </span>
                      <h3 className="text-base font-semibold text-[#0D1B2A]">
                        {p.nombre}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {p.cliente || "Sin cliente"} · {p.planta} ({p.tipo})
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-semibold ${ETAPA_CLASSES[p.etapa]}`}
                    >
                      {FRP_ETAPA_LABELS[p.etapa]}
                    </Badge>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">Avance físico</span>
                      <span className="font-semibold text-[#0D1B2A]">
                        {p.avance_pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#159F91] transition-all"
                        style={{ width: `${Math.min(100, p.avance_pct)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {p.fecha_inicio || "—"} → {p.fecha_fin || "—"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatNum(p.hh_presupuestadas)} HH
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => {
                        setFichaId(p.id);
                        setFichaTab("resumen");
                      }}
                    >
                      <Eye className="h-3.5 w-3.5 text-[#159F91]" />
                      Ficha 360°
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      title="Abrir Gantt"
                      onClick={() => onOpenProjectTab("gantt", p.id)}
                    >
                      <GanttChart className="h-3.5 w-3.5 text-[#0D1B2A]" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      title="Ver Materia Prima"
                      onClick={() => onOpenProjectTab("materia-prima", p.id)}
                    >
                      <Package className="h-3.5 w-3.5 text-slate-600" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      title="Ver Requisiciones"
                      onClick={() => onOpenProjectTab("requisiciones", p.id)}
                    >
                      <ShoppingCart className="h-3.5 w-3.5 text-slate-600" />
                    </Button>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => openEdit(p)}
                      title="Editar proyecto"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => handleDelete(p)}
                      title="Eliminar proyecto"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Editar proyecto ${editing.codigo}` : "Nuevo proyecto"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Código *</Label>
                <Input
                  required
                  placeholder="Ej. PRY-2026-01"
                  value={form.codigo}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, codigo: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Cliente</Label>
                <Input
                  placeholder="Nombre del cliente o área interna"
                  value={form.cliente}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, cliente: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Nombre del proyecto *</Label>
              <Input
                required
                placeholder="Ej. Implementación / Obra / Servicio..."
                value={form.nombre}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, nombre: e.target.value }))
                }
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Sede / Área</Label>
                <Input
                  value={form.planta}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, planta: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Modalidad</Label>
                <select
                  value={form.tipo}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      tipo: e.target.value as FrpTipoProyecto,
                    }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  {(
                    Object.entries(FRP_TIPO_PROYECTO_LABELS) as [
                      FrpTipoProyecto,
                      string,
                    ][]
                  ).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Etapa</Label>
                <select
                  value={form.etapa}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      etapa: e.target.value as FrpEtapaProyecto,
                    }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  {Object.entries(FRP_ETAPA_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">Fecha inicio</Label>
                <Input
                  type="date"
                  value={form.fecha_inicio}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      fecha_inicio: e.target.value,
                    }))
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
                  value={form.avance_pct}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      avance_pct: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">HH Presup.</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.hh_presupuestadas}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      hh_presupuestadas: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Notas / Bitácora</Label>
              <Textarea
                rows={2}
                value={form.notas}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, notas: e.target.value }))
                }
              />
            </div>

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
                {editing ? "Guardar cambios" : "Crear proyecto"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
