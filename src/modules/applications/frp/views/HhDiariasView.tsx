"use client";

import { useMemo, useState } from "react";
import { Clock, Loader2, Trash2, UserPlus } from "lucide-react";
import type { FrpBootstrapData } from "@/types/frp";
import { formatNum, frpFetch } from "../frp-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface HhDiariasViewProps {
  moduleId: string;
  data: FrpBootstrapData;
  selectedProyectoId: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

export function HhDiariasView({
  moduleId,
  data,
  selectedProyectoId,
  onRefresh,
  onNotify,
}: HhDiariasViewProps) {
  const effectiveProjectId =
    selectedProyectoId !== "ALL"
      ? selectedProyectoId
      : data.proyectos[0]?.id ?? "";

  const hhList = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.hhDiarias
        : data.hhDiarias.filter((h) => h.proyecto_id === selectedProyectoId),
    [data.hhDiarias, selectedProyectoId]
  );

  const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));

  const summaryByWorker = useMemo(() => {
    const map = new Map<
      string,
      { nombre: string; normales: number; extras: number; total: number }
    >();
    for (const h of hhList) {
      const cur = map.get(h.trabajador_nombre) ?? {
        nombre: h.trabajador_nombre,
        normales: 0,
        extras: 0,
        total: 0,
      };
      cur.normales += h.horas_normales;
      cur.extras += h.horas_extras;
      cur.total += h.horas_normales + h.horas_extras;
      map.set(h.trabajador_nombre, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [hhList]);

  const [hhOpen, setHhOpen] = useState(false);
  const [workerOpen, setWorkerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [hhForm, setHhForm] = useState({
    fecha: new Date().toISOString().slice(0, 10),
    proyecto_id: effectiveProjectId,
    trabajador_id: data.trabajadores[0]?.id ?? "",
    trabajador_nombre: data.trabajadores[0]?.nombre ?? "",
    horas_normales: 9,
    horas_extras: 0,
    actividad: "",
  });

  const [workerForm, setWorkerForm] = useState({
    nombre: "",
    rut: "",
    cargo: "Operador FRP",
    planta: "Planta Principal",
  });

  async function handleSaveHh(e: React.FormEvent) {
    e.preventDefault();
    const pid = hhForm.proyecto_id || effectiveProjectId;
    if (!pid) {
      onNotify("error", "Primero crea un proyecto.");
      return;
    }
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/hh", {
        method: "POST",
        body: JSON.stringify({
          action: "create_hh",
          ...hhForm,
          proyecto_id: pid,
          trabajador_id: hhForm.trabajador_id || null,
        }),
      });
      setHhOpen(false);
      onNotify("success", "Jornada de HH registrada correctamente.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo registrar las HH."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveWorker(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await frpFetch(moduleId, "/api/frp/hh", {
        method: "POST",
        body: JSON.stringify({ action: "create_trabajador", ...workerForm }),
      });
      setWorkerOpen(false);
      setWorkerForm({
        nombre: "",
        rut: "",
        cargo: "Operador FRP",
        planta: "Planta Principal",
      });
      onNotify("success", "Trabajador agregado a la nómina.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo agregar."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteHh(id: string) {
    if (!window.confirm("¿Eliminar este registro de HH?")) return;
    try {
      await frpFetch(moduleId, `/api/frp/hh/${id}`, { method: "DELETE" });
      onNotify("success", "Registro de HH eliminado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar."
      );
    }
  }

  const totalNormales = hhList.reduce((s, h) => s + h.horas_normales, 0);
  const totalExtras = hhList.reduce((s, h) => s + h.horas_extras, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span>
            Normales:{" "}
            <strong className="font-mono text-[#0D1B2A]">
              {formatNum(totalNormales)} HH
            </strong>
          </span>
          <span>
            Extras:{" "}
            <strong className="font-mono text-[#D99A55]">
              {formatNum(totalExtras)} HH
            </strong>
          </span>
          <span>
            Total:{" "}
            <strong className="font-mono text-[#159F91]">
              {formatNum(totalNormales + totalExtras)} HH
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWorkerOpen(true)}
          >
            <UserPlus className="h-4 w-4 text-[#159F91]" />
            Nuevo trabajador ({data.trabajadores.length})
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={data.proyectos.length === 0}
            className="bg-[#0D1B2A] hover:bg-[#159F91]"
            onClick={() => {
              const firstW = data.trabajadores[0];
              setHhForm({
                fecha: new Date().toISOString().slice(0, 10),
                proyecto_id: effectiveProjectId,
                trabajador_id: firstW?.id ?? "",
                trabajador_nombre: firstW?.nombre ?? "",
                horas_normales: 9,
                horas_extras: 0,
                actividad: "",
              });
              setHhOpen(true);
            }}
          >
            <Clock className="h-4 w-4" />
            Registrar HH diarias
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Resumen por trabajador */}
        <Card className="border-slate-200/90 lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Consolidado por Trabajador
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {summaryByWorker.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Sin jornadas registradas.
              </p>
            ) : (
              summaryByWorker.map((w) => (
                <div
                  key={w.nombre}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-[#0D1B2A]">{w.nombre}</span>
                  <span className="font-mono font-semibold text-[#0F7E73]">
                    {formatNum(w.total)} HH
                    {w.extras > 0 && (
                      <span className="ml-1 text-[10px] text-[#D99A55]">
                        (+{formatNum(w.extras)} ext)
                      </span>
                    )}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Tabla detallada */}
        <Card className="border-slate-200/90 overflow-hidden lg:col-span-8">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Registro Diario de Jornadas ({hhList.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {hhList.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Registra jornadas diarias para controlar el consumo de HH contra el presupuesto de cada proyecto.
              </p>
            ) : (
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Proyecto</th>
                    <th className="px-3 py-2.5">Trabajador</th>
                    <th className="px-3 py-2.5 text-right">Normales</th>
                    <th className="px-3 py-2.5 text-right">Extras</th>
                    <th className="px-3 py-2.5">Actividad</th>
                    <th className="px-4 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hhList.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono text-slate-500">
                        {h.fecha}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#159F91]">
                        {proyMap.get(h.proyecto_id)}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#0D1B2A]">
                        {h.trabajador_nombre}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNum(h.horas_normales)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[#D99A55]">
                        {formatNum(h.horas_extras)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {h.actividad || "—"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => handleDeleteHh(h.id)}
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

      {/* Dialog Registrar HH */}
      <Dialog open={hhOpen} onOpenChange={setHhOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar HH diarias</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveHh} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Fecha *</Label>
                <Input
                  type="date"
                  required
                  value={hhForm.fecha}
                  onChange={(e) =>
                    setHhForm((prev) => ({ ...prev, fecha: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Proyecto *</Label>
                <select
                  required
                  value={hhForm.proyecto_id}
                  onChange={(e) =>
                    setHhForm((prev) => ({
                      ...prev,
                      proyecto_id: e.target.value,
                    }))
                  }
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  {data.proyectos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo} — {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {data.trabajadores.length > 0 && (
              <div className="space-y-1">
                <Label>Seleccionar de nómina</Label>
                <select
                  value={hhForm.trabajador_id}
                  onChange={(e) => {
                    const w = data.trabajadores.find(
                      (t) => t.id === e.target.value
                    );
                    setHhForm((prev) => ({
                      ...prev,
                      trabajador_id: e.target.value,
                      trabajador_nombre: w?.nombre ?? prev.trabajador_nombre,
                    }));
                  }}
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                >
                  <option value="">Escribir nombre manualmente</option>
                  {data.trabajadores.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre} ({t.cargo})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <Label>Nombre del trabajador *</Label>
              <Input
                required
                placeholder="Ej. Juan Pérez"
                value={hhForm.trabajador_nombre}
                onChange={(e) =>
                  setHhForm((prev) => ({
                    ...prev,
                    trabajador_nombre: e.target.value,
                  }))
                }
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Horas normales *</Label>
                <Input
                  type="number"
                  min={0}
                  max={24}
                  step="0.5"
                  required
                  value={hhForm.horas_normales}
                  onChange={(e) =>
                    setHhForm((prev) => ({
                      ...prev,
                      horas_normales: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Horas extras</Label>
                <Input
                  type="number"
                  min={0}
                  max={24}
                  step="0.5"
                  value={hhForm.horas_extras}
                  onChange={(e) =>
                    setHhForm((prev) => ({
                      ...prev,
                      horas_extras: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Actividad realizada</Label>
              <Input
                placeholder="Ej. Laminado manual cuerpo tanque"
                value={hhForm.actividad}
                onChange={(e) =>
                  setHhForm((prev) => ({ ...prev, actividad: e.target.value }))
                }
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setHhOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar HH
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Nuevo Trabajador */}
      <Dialog open={workerOpen} onOpenChange={setWorkerOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Agregar trabajador a nómina</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveWorker} className="space-y-3.5">
            <div className="space-y-1">
              <Label>Nombre completo *</Label>
              <Input
                required
                value={workerForm.nombre}
                onChange={(e) =>
                  setWorkerForm((prev) => ({ ...prev, nombre: e.target.value }))
                }
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>RUT</Label>
                <Input
                  placeholder="12.345.678-9"
                  value={workerForm.rut}
                  onChange={(e) =>
                    setWorkerForm((prev) => ({ ...prev, rut: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Cargo</Label>
                <Input
                  value={workerForm.cargo}
                  onChange={(e) =>
                    setWorkerForm((prev) => ({ ...prev, cargo: e.target.value }))
                  }
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setWorkerOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Agregar trabajador
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
