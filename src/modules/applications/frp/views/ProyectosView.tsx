"use client";

import { useState } from "react";
import {
  Calendar,
  Edit3,
  FolderPlus,
  GanttChart,
  Loader2,
  Search,
  Trash2,
} from "lucide-react";
import type {
  FrpEtapaProyecto,
  FrpProyecto,
  FrpTipoProyecto,
} from "@/types/frp";
import { FRP_ETAPA_LABELS } from "@/types/frp";
import { formatNum, frpFetch } from "../frp-client";
import { Card, CardContent } from "@/components/ui/card";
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
  proyectos: FrpProyecto[];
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
  planta: "Planta Principal",
  tipo: "Obra" as FrpTipoProyecto,
  etapa: "activado" as FrpEtapaProyecto,
  fecha_inicio: "",
  fecha_fin: "",
  avance_pct: 0,
  hh_presupuestadas: 0,
  notas: "",
};

export function ProyectosView({
  moduleId,
  proyectos,
  onRefresh,
  onOpenProjectTab,
  onNotify,
}: ProyectosViewProps) {
  const [search, setSearch] = useState("");
  const [etapaFilter, setEtapaFilter] = useState("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FrpProyecto | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const filtered = proyectos.filter((p) => {
    const term = search.trim().toLowerCase();
    const matchTerm =
      !term ||
      p.codigo.toLowerCase().includes(term) ||
      p.nombre.toLowerCase().includes(term) ||
      p.cliente.toLowerCase().includes(term) ||
      p.planta.toLowerCase().includes(term);
    const matchEtapa = etapaFilter === "ALL" || p.etapa === etapaFilter;
    return matchTerm && matchEtapa;
  });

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
      onNotify("success", `Proyecto "${p.codigo}" eliminado.`);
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
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Buscar por código, nombre o cliente..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            value={etapaFilter}
            onChange={(e) => setEtapaFilter(e.target.value)}
            className="h-10 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
          >
            <option value="ALL">Todas las etapas</option>
            {Object.entries(FRP_ETAPA_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <Button onClick={openCreate} size="sm" className="bg-[#0D1B2A] hover:bg-[#159F91]">
          <FolderPlus className="h-4 w-4" />
          Nuevo proyecto
        </Button>
      </div>

      {filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No hay proyectos registrados con estos filtros. Crea tu primer proyecto para gestionar Gantt, Materia Prima, Requisiciones y HH.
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
                    <span>HH presup: {formatNum(p.hh_presupuestadas)}</span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => onOpenProjectTab("gantt", p.id)}
                  >
                    <GanttChart className="h-3.5 w-3.5 text-[#159F91]" />
                    Abrir Gantt
                  </Button>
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Editar proyecto ${editing.codigo}` : "Nuevo proyecto FRP"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Código *</Label>
                <Input
                  required
                  placeholder="Ej. EC-F-26177"
                  value={form.codigo}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, codigo: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Cliente</Label>
                <Input
                  placeholder="Ej. SACYR / Minera..."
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
                placeholder="Ej. Cubiertas FRP y Tubería DN800"
                value={form.nombre}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, nombre: e.target.value }))
                }
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Planta</Label>
                <Input
                  value={form.planta}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, planta: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Tipo</Label>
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
                  <option value="Obra">Obra</option>
                  <option value="Planta">Planta</option>
                  <option value="Servicio">Servicio</option>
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
              <Label>Notas</Label>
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
