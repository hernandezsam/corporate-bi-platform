"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Clock,
  Download,
  Edit3,
  Grid3X3,
  List,
  Loader2,
  Percent,
  Save,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import type { Profile } from "@/types/database";
import type {
  FrpBootstrapData,
  FrpHhPatron,
  FrpTrabajador,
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

interface HhDiariasViewProps {
  moduleId: string;
  data: FrpBootstrapData;
  selectedProyectoId: string;
  currentUser: Pick<Profile, "id" | "full_name" | "email" | "role">;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

type HhSubTab = "grilla" | "lista" | "trabajadores" | "patron";
type HhInputMode = "horas" | "porcentaje";

interface DayItem {
  fecha: string;
  dow: number;
  label: string;
  dayName: string;
  weekKey: string;
}

function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - offset);
  return copy;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getIsoWeekNumber(iso: string): number {
  const d = new Date(`${iso}T00:00:00`);
  const target = new Date(d.valueOf());
  const offset = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - offset + 3);
  const firstThu = new Date(target.getFullYear(), 0, 4);
  return 1 + Math.round((target.getTime() - firstThu.getTime()) / (7 * 86400000));
}

const SHORT_DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function buildDaysRange(
  desde: string,
  hasta: string,
  includeWeekend: boolean
): DayItem[] {
  if (!desde || !hasta || desde > hasta) return [];
  const start = new Date(`${desde}T00:00:00`);
  const end = new Date(`${hasta}T00:00:00`);
  const days: DayItem[] = [];
  const cur = new Date(start);
  let guard = 0;

  while (cur <= end && guard < 45) {
    guard++;
    const dow = cur.getDay();
    if (includeWeekend || (dow !== 0 && dow !== 6)) {
      const fecha = toIsoDate(cur);
      const mon = getMondayOfWeek(cur);
      days.push({
        fecha,
        dow,
        dayName: SHORT_DAYS[dow],
        label: `${String(cur.getDate()).padStart(2, "0")}/${String(cur.getMonth() + 1).padStart(2, "0")}`,
        weekKey: toIsoDate(mon),
      });
    }
    cur.setDate(cur.getDate() + 1);
  }
  return days;
}

function formatWeekLabel(weekDays: DayItem[]): string {
  if (weekDays.length === 0) return "";
  const first = new Date(`${weekDays[0].fecha}T00:00:00`);
  const last = new Date(`${weekDays[weekDays.length - 1].fecha}T00:00:00`);
  const m1 = first
    .toLocaleDateString("es-CL", { month: "short" })
    .replace(".", "")
    .toUpperCase();
  const m2 = last
    .toLocaleDateString("es-CL", { month: "short" })
    .replace(".", "")
    .toUpperCase();
  const range =
    m1 === m2
      ? `${first.getDate()}-${last.getDate()} ${m1}`
      : `${first.getDate()} ${m1}-${last.getDate()} ${m2}`;
  return `SEM ${getIsoWeekNumber(weekDays[0].fecha)} · ${range}`;
}

export function HhDiariasView({
  moduleId,
  data,
  selectedProyectoId,
  currentUser,
  onRefresh,
  onNotify,
}: HhDiariasViewProps) {
  const canManageTeam =
    currentUser.role === "ADMIN" || currentUser.role === "ORG_ADMIN";
  const activeUserName =
    currentUser.full_name.trim() || currentUser.email;
  const activeUserLower = activeUserName.toLowerCase();

  const [subTab, setSubTab] = useState<HhSubTab>("grilla");
  const [inputMode, setInputMode] = useState<HhInputMode>("porcentaje");

  const defaultRange = useMemo(() => {
    const mon = getMondayOfWeek(new Date());
    const fri2 = new Date(mon);
    fri2.setDate(mon.getDate() + 11);
    return { desde: toIsoDate(mon), hasta: toIsoDate(fri2) };
  }, []);

  const [desde, setDesde] = useState(defaultRange.desde);
  const [hasta, setHasta] = useState(defaultRange.hasta);
  const [incluirFinde, setIncluirFinde] = useState(false);

  // Patrón de horas por cada día de la semana (persistido por empresa en Supabase)
  const [patron, setPatron] = useState<FrpHhPatron>(data.hhPatron);
  const [savingPatron, setSavingPatron] = useState(false);

  useEffect(() => {
    setPatron(data.hhPatron);
  }, [data.hhPatron]);

  const patronForDow = useCallback(
    (dow: number): number => {
      switch (dow) {
        case 0:
          return patron.domingo;
        case 1:
          return patron.lunes;
        case 2:
          return patron.martes;
        case 3:
          return patron.miercoles;
        case 4:
          return patron.jueves;
        case 5:
          return patron.viernes;
        case 6:
          return patron.sabado;
        default:
          return 9;
      }
    },
    [patron]
  );

  const patronForIsoDate = useCallback(
    (iso: string): number => {
      const d = new Date(`${iso}T00:00:00`);
      return Number.isNaN(d.getTime()) ? patron.lunes : patronForDow(d.getDay());
    },
    [patron.lunes, patronForDow]
  );

  const totalSemanalPatron =
    patron.lunes +
    patron.martes +
    patron.miercoles +
    patron.jueves +
    patron.viernes +
    patron.sabado +
    patron.domingo;

  async function handleSavePatron(e: React.FormEvent) {
    e.preventDefault();
    setSavingPatron(true);
    try {
      await frpFetch(moduleId, "/api/frp/hh", {
        method: "POST",
        body: JSON.stringify({ action: "save_patron", ...patron }),
      });
      onNotify(
        "success",
        `Patrón semanal guardado (${formatNum(totalSemanalPatron)} HH/semana).`
      );
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo guardar el patrón."
      );
    } finally {
      setSavingPatron(false);
    }
  }

  const allWorkers = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string | null;
        nombre: string;
        cargo: string;
        activo: boolean;
        isCurrentUser: boolean;
      }
    >();

    // Asegura que el usuario activo siempre esté primero en la lista (aunque aún no esté en nómina)
    const matchedActive = data.trabajadores.find(
      (w) => w.nombre.trim().toLowerCase() === activeUserLower
    );
    map.set(activeUserLower, {
      id: matchedActive?.id ?? null,
      nombre: activeUserName,
      cargo: matchedActive?.cargo || "Usuario activo",
      activo: true,
      isCurrentUser: true,
    });

    for (const w of data.trabajadores) {
      const key = w.nombre.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: w.id,
          nombre: w.nombre,
          cargo: w.cargo,
          activo: w.activo,
          isCurrentUser: false,
        });
      }
    }
    for (const h of data.hhDiarias) {
      const key = h.trabajador_nombre.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: h.trabajador_id,
          nombre: h.trabajador_nombre,
          cargo: "Especialista",
          activo: true,
          isCurrentUser: false,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.isCurrentUser && !b.isCurrentUser) return -1;
      if (!a.isCurrentUser && b.isCurrentUser) return 1;
      return a.nombre.localeCompare(b.nombre);
    });
  }, [data.trabajadores, data.hhDiarias, activeUserName, activeUserLower]);

  const activeWorkerEntry = useMemo(
    () => allWorkers.find((w) => w.isCurrentUser) ?? allWorkers[0],
    [allWorkers]
  );

  // Por defecto se preselecciona únicamente al usuario activo para registrar sus HH al instante
  const [selectedWorkers, setSelectedWorkers] = useState<string[]>([
    activeUserName,
  ]);
  const [workerPickerOpen, setWorkerPickerOpen] = useState(false);
  const [workerSearch, setWorkerSearch] = useState("");

  useEffect(() => {
    if (!canManageTeam) {
      setSelectedWorkers([activeUserName]);
    }
  }, [canManageTeam, activeUserName]);

  const gridProyectos = useMemo(
    () =>
      selectedProyectoId === "ALL"
        ? data.proyectos.filter((p) => p.etapa !== "cerrado")
        : data.proyectos.filter((p) => p.id === selectedProyectoId),
    [data.proyectos, selectedProyectoId]
  );

  const dias = useMemo(
    () => buildDaysRange(desde, hasta, incluirFinde),
    [desde, hasta, incluirFinde]
  );

  const semanas = useMemo(() => {
    const map = new Map<string, DayItem[]>();
    for (const d of dias) {
      const arr = map.get(d.weekKey) ?? [];
      arr.push(d);
      map.set(d.weekKey, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([lunes, weekDays]) => ({
        lunes,
        dias: weekDays,
        label: formatWeekLabel(weekDays),
      }));
  }, [dias]);

  // Celdas de la grilla (normalCells guarda HH exactas; pctCells guarda % editable)
  const [normalCells, setNormalCells] = useState<Record<string, string>>({});
  const [pctCells, setPctCells] = useState<Record<string, string>>({});
  const [extraCells, setExtraCells] = useState<Record<string, string>>({});
  const [dirtyGrid, setDirtyGrid] = useState(false);
  const [savingGrid, setSavingGrid] = useState(false);

  const buildPctMapFromHours = useCallback(
    (hoursMap: Record<string, string>): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, rawH] of Object.entries(hoursMap)) {
        const h = Number(String(rawH).replace(",", "."));
        if (!Number.isFinite(h) || h <= 0) continue;
        const fecha = k.split("||")[2];
        const expected = patronForIsoDate(fecha);
        if (expected > 0) {
          const pct = Math.round((h / expected) * 1000) / 10;
          out[k] = String(pct);
        }
      }
      return out;
    },
    [patronForIsoDate]
  );

  useEffect(() => {
    const nextNormal: Record<string, number> = {};
    const nextExtra: Record<string, number> = {};

    for (const h of data.hhDiarias) {
      if (h.fecha < desde || h.fecha > hasta) continue;
      const canonicalName =
        h.trabajador_nombre.trim().toLowerCase() === activeUserLower
          ? activeUserName
          : h.trabajador_nombre;
      const nKey = `${canonicalName}||${h.proyecto_id}||${h.fecha}`;
      nextNormal[nKey] = (nextNormal[nKey] ?? 0) + h.horas_normales;
      if (h.horas_extras > 0) {
        const eKey = `${canonicalName}||${h.fecha}`;
        nextExtra[eKey] = (nextExtra[eKey] ?? 0) + h.horas_extras;
      }
    }

    const nStr: Record<string, string> = {};
    for (const [k, v] of Object.entries(nextNormal)) {
      if (v > 0) nStr[k] = String(Math.round(v * 100) / 100);
    }
    const eStr: Record<string, string> = {};
    for (const [k, v] of Object.entries(nextExtra)) {
      if (v > 0) eStr[k] = String(Math.round(v * 100) / 100);
    }

    setNormalCells(nStr);
    setPctCells(buildPctMapFromHours(nStr));
    setExtraCells(eStr);
    setDirtyGrid(false);
  }, [data.hhDiarias, desde, hasta, buildPctMapFromHours, activeUserLower, activeUserName]);

  function switchInputMode(next: HhInputMode) {
    if (next === "porcentaje") {
      setPctCells(buildPctMapFromHours(normalCells));
    }
    setInputMode(next);
  }

  function getNum(raw: string | undefined): number {
    const n = Number(String(raw ?? "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function handleChangeHoursCell(key: string, value: string, dow: number) {
    setNormalCells((prev) => ({ ...prev, [key]: value }));
    const h = getNum(value);
    const expected = patronForDow(dow);
    setPctCells((prev) => ({
      ...prev,
      [key]:
        h > 0 && expected > 0
          ? String(Math.round((h / expected) * 1000) / 10)
          : "",
    }));
    setDirtyGrid(true);
  }

  function handleChangePctCell(key: string, value: string, dow: number) {
    setPctCells((prev) => ({ ...prev, [key]: value }));
    const pct = getNum(value);
    const expected = patronForDow(dow);
    const hours =
      pct > 0 && expected > 0
        ? Math.round((pct / 100) * expected * 100) / 100
        : 0;
    setNormalCells((prev) => ({
      ...prev,
      [key]: hours > 0 ? String(hours) : "",
    }));
    setDirtyGrid(true);
  }

  function workerDayNormal(workerName: string, fecha: string): number {
    return gridProyectos.reduce(
      (sum, p) => sum + getNum(normalCells[`${workerName}||${p.id}||${fecha}`]),
      0
    );
  }

  function workerDayPct(workerName: string, fecha: string, dow: number): number {
    if (inputMode === "porcentaje") {
      return gridProyectos.reduce(
        (sum, p) => sum + getNum(pctCells[`${workerName}||${p.id}||${fecha}`]),
        0
      );
    }
    const exp = patronForDow(dow);
    if (exp <= 0) return 0;
    return Math.round((workerDayNormal(workerName, fecha) / exp) * 1000) / 10;
  }

  function workerDayExtra(workerName: string, fecha: string): number {
    return getNum(extraCells[`${workerName}||${fecha}`]);
  }

  function workerWeekTotal(workerName: string, weekDays: DayItem[]): number {
    return weekDays.reduce(
      (sum, d) =>
        sum +
        workerDayNormal(workerName, d.fecha) +
        workerDayExtra(workerName, d.fecha),
      0
    );
  }

  function workerTotalNormal(workerName: string): number {
    return dias.reduce((sum, d) => sum + workerDayNormal(workerName, d.fecha), 0);
  }

  function workerTotalExtra(workerName: string): number {
    return dias.reduce((sum, d) => sum + workerDayExtra(workerName, d.fecha), 0);
  }

  const activeGridWorkers = useMemo(
    () =>
      canManageTeam
        ? allWorkers.filter((w) => selectedWorkers.includes(w.nombre))
        : allWorkers.filter((w) => w.isCurrentUser),
    [allWorkers, selectedWorkers, canManageTeam]
  );

  async function handleSaveGrid() {
    if (activeGridWorkers.length === 0 || gridProyectos.length === 0) return;
    setSavingGrid(true);
    try {
      const cells: {
        fecha: string;
        proyecto_id: string;
        trabajador_id: string | null;
        trabajador_nombre: string;
        horas_normales: number;
        horas_extras: number;
      }[] = [];

      const fallbackProyId = gridProyectos[0].id;

      for (const w of activeGridWorkers) {
        for (const d of dias) {
          const extraDay = workerDayExtra(w.nombre, d.fecha);
          let extraAssigned = false;

          for (const p of gridProyectos) {
            const hn = getNum(normalCells[`${w.nombre}||${p.id}||${d.fecha}`]);
            if (hn > 0) {
              const he = !extraAssigned && extraDay > 0 ? extraDay : 0;
              if (he > 0) extraAssigned = true;
              cells.push({
                fecha: d.fecha,
                proyecto_id: p.id,
                trabajador_id: w.id,
                trabajador_nombre: w.nombre,
                horas_normales: hn,
                horas_extras: he,
              });
            }
          }

          if (!extraAssigned && extraDay > 0) {
            cells.push({
              fecha: d.fecha,
              proyecto_id: fallbackProyId,
              trabajador_id: w.id,
              trabajador_nombre: w.nombre,
              horas_normales: 0,
              horas_extras: extraDay,
            });
          }
        }
      }

      const res = await frpFetch<{ saved_cells: number }>(
        moduleId,
        "/api/frp/hh",
        {
          method: "POST",
          body: JSON.stringify({
            action: "save_grid",
            desde,
            hasta,
            trabajador_nombres: activeGridWorkers.map((w) => w.nombre),
            proyecto_ids: gridProyectos.map((p) => p.id),
            cells,
          }),
        }
      );

      setDirtyGrid(false);
      onNotify(
        "success",
        `Grilla HH guardada (${res.saved_cells} registros en el rango ${desde} → ${hasta}).`
      );
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo guardar la grilla HH."
      );
    } finally {
      setSavingGrid(false);
    }
  }

  function handleExportCsvRange() {
    const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));
    const rows = [
      [
        "Fecha",
        "Trabajador",
        "Proyecto",
        "HH Normales",
        "% Jornada",
        "HH Extras",
        "Total HH",
        "Actividad",
      ],
      ...data.hhDiarias
        .filter((h) => {
          const inDate = h.fecha >= desde && h.fecha <= hasta;
          if (!inDate) return false;
          if (!canManageTeam) {
            return (
              h.trabajador_nombre.trim().toLowerCase() === activeUserLower
            );
          }
          return true;
        })
        .map((h) => {
          const exp = patronForIsoDate(h.fecha);
          const pct =
            exp > 0 ? Math.round((h.horas_normales / exp) * 1000) / 10 : 0;
          return [
            h.fecha,
            h.trabajador_nombre,
            proyMap.get(h.proyecto_id) ?? "",
            String(h.horas_normales),
            `${pct}%`,
            String(h.horas_extras),
            String(h.horas_normales + h.horas_extras),
            h.actividad.replace(/"/g, '""'),
          ];
        }),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(";")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `HH_Diarias_${desde}_a_${hasta}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Modales Lista / Trabajadores
  const effectiveProjectId =
    selectedProyectoId !== "ALL"
      ? selectedProyectoId
      : data.proyectos[0]?.id ?? "";

  const [hhOpen, setHhOpen] = useState(false);
  const [modalMode, setModalMode] = useState<HhInputMode>("porcentaje");
  const [modalPct, setModalPct] = useState<number>(100);
  const [workerOpen, setWorkerOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<FrpTrabajador | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  const [hhForm, setHhForm] = useState({
    fecha: new Date().toISOString().slice(0, 10),
    proyecto_id: effectiveProjectId,
    trabajador_id: activeWorkerEntry?.id ?? "",
    trabajador_nombre: activeUserName,
    horas_normales: 9,
    horas_extras: 0,
    actividad: "",
  });

  const [workerForm, setWorkerForm] = useState({
    nombre: "",
    rut: "",
    cargo: "Especialista",
    planta: "Sede Principal",
    activo: true,
  });

  function openNewWorker() {
    setEditingWorker(null);
    setWorkerForm({
      nombre: "",
      rut: "",
      cargo: "Especialista",
      planta: "Sede Principal",
      activo: true,
    });
    setWorkerOpen(true);
  }

  function openEditWorker(w: FrpTrabajador) {
    setEditingWorker(w);
    setWorkerForm({
      nombre: w.nombre,
      rut: w.rut,
      cargo: w.cargo,
      planta: w.planta,
      activo: w.activo,
    });
    setWorkerOpen(true);
  }

  async function handleSaveWorker(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingWorker) {
        await frpFetch(moduleId, "/api/frp/hh", {
          method: "POST",
          body: JSON.stringify({
            action: "update_trabajador",
            id: editingWorker.id,
            ...workerForm,
          }),
        });
        onNotify("success", `Trabajador "${workerForm.nombre}" actualizado.`);
      } else {
        await frpFetch(moduleId, "/api/frp/hh", {
          method: "POST",
          body: JSON.stringify({ action: "create_trabajador", ...workerForm }),
        });
        setSelectedWorkers((prev) =>
          Array.from(new Set([...prev, workerForm.nombre.trim()]))
        );
        onNotify("success", `Trabajador "${workerForm.nombre}" agregado.`);
      }
      setWorkerOpen(false);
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

  async function handleSaveHh(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const expectedDay = patronForIsoDate(hhForm.fecha);
    const resolvedHours =
      modalMode === "porcentaje"
        ? Math.round((modalPct / 100) * expectedDay * 100) / 100
        : hhForm.horas_normales;

    try {
      await frpFetch(moduleId, "/api/frp/hh", {
        method: "POST",
        body: JSON.stringify({
          action: "create_hh",
          ...hhForm,
          trabajador_nombre: canManageTeam
            ? hhForm.trabajador_nombre.trim() || activeUserName
            : activeUserName,
          horas_normales: resolvedHours,
          proyecto_id: hhForm.proyecto_id || effectiveProjectId,
          trabajador_id: canManageTeam
            ? hhForm.trabajador_id || null
            : activeWorkerEntry?.id ?? null,
        }),
      });
      setHhOpen(false);
      onNotify("success", "Registro de HH guardado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo registrar HH."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteHh(id: string) {
    if (!window.confirm("¿Eliminar este registro de HH?")) return;
    try {
      await frpFetch(moduleId, `/api/frp/hh/${id}`, { method: "DELETE" });
      onNotify("success", "Registro eliminado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo eliminar."
      );
    }
  }

  async function handleUpdateProjectHhBudget(
    proyectoId: string,
    hhPresup: number
  ) {
    try {
      await frpFetch(moduleId, `/api/frp/proyectos/${proyectoId}`, {
        method: "PATCH",
        body: JSON.stringify({ hh_presupuestadas: hhPresup }),
      });
      onNotify("success", "HH presupuestadas actualizadas.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al actualizar."
      );
    }
  }

  const hhListFiltered = useMemo(
    () =>
      data.hhDiarias.filter((h) => {
        const matchProy =
          selectedProyectoId === "ALL" || h.proyecto_id === selectedProyectoId;
        const matchDate = h.fecha >= desde && h.fecha <= hasta;
        const matchUser =
          canManageTeam ||
          h.trabajador_nombre.trim().toLowerCase() === activeUserLower;
        return matchProy && matchDate && matchUser;
      }),
    [
      data.hhDiarias,
      selectedProyectoId,
      desde,
      hasta,
      canManageTeam,
      activeUserLower,
    ]
  );

  const proyMap = new Map(data.proyectos.map((p) => [p.id, p.codigo]));

  const grandTotalGrid = activeGridWorkers.reduce(
    (s, w) => s + workerTotalNormal(w.nombre) + workerTotalExtra(w.nombre),
    0
  );

  const isOnlyMeSelected =
    selectedWorkers.length === 1 && selectedWorkers[0] === activeUserName;

  return (
    <div className="space-y-4">
      {/* Barra de controles */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "grilla" as const, label: "Grilla HH", icon: Grid3X3, show: true },
                { id: "lista" as const, label: "Lista diaria", icon: List, show: true },
                {
                  id: "trabajadores" as const,
                  label: `Equipo (${data.trabajadores.length})`,
                  icon: Users,
                  show: canManageTeam,
                },
                {
                  id: "patron" as const,
                  label: "Patrón y jornada",
                  icon: Sliders,
                  show: true,
                },
              ]
            )
              .filter((t) => t.show)
              .map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSubTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      subTab === t.id
                        ? "bg-[#0D1B2A] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}

            <span className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-[#159F91]/30 bg-[#EBF7F5] px-2.5 py-1 text-[11px] font-medium text-[#0D1B2A]">
              <UserCheck className="h-3.5 w-3.5 text-[#159F91]" />
              <span>Usuario activo:</span>
              <strong className="text-[#0F7E73]">{activeUserName}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switcher Porcentaje (%) vs Horas (HH) */}
            {subTab === "grilla" && (
              <div className="inline-flex items-center rounded-lg border border-[#159F91]/35 bg-[#EBF7F5]/60 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => switchInputMode("porcentaje")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    inputMode === "porcentaje"
                      ? "bg-[#0D1B2A] text-white shadow-sm"
                      : "text-slate-600 hover:text-[#0D1B2A]"
                  }`}
                >
                  <Percent className="h-3 w-3" />
                  Porcentaje (%)
                </button>
                <button
                  type="button"
                  onClick={() => switchInputMode("horas")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                    inputMode === "horas"
                      ? "bg-[#0D1B2A] text-white shadow-sm"
                      : "text-slate-600 hover:text-[#0D1B2A]"
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  Horas (HH)
                </button>
              </div>
            )}

            {canManageTeam && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={openNewWorker}
              >
                <UserPlus className="h-3.5 w-3.5 text-[#159F91]" />
                Nuevo integrante
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={handleExportCsvRange}
            >
              <Download className="h-3.5 w-3.5 text-slate-600" />
              CSV rango
            </Button>
          </div>
        </div>

        {(subTab === "grilla" || subTab === "lista") && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
            <div className="flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-[#159F91]" />
              <span className="font-medium text-slate-600">Desde:</span>
              <input
                type="date"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
                className="h-8 rounded border border-slate-200 px-2 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-slate-600">Hasta:</span>
              <input
                type="date"
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
                className="h-8 rounded border border-slate-200 px-2 text-xs"
              />
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600">
              <input
                type="checkbox"
                checked={incluirFinde}
                onChange={(e) => setIncluirFinde(e.target.checked)}
                className="rounded border-slate-300"
              />
              Incluir sábados y domingos
            </label>

            {subTab === "grilla" && canManageTeam && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedWorkers([activeUserName])}
                    className={`rounded-md px-2 py-1 font-semibold transition ${
                      isOnlyMeSelected
                        ? "bg-[#0D1B2A] text-white"
                        : "text-slate-600 hover:text-[#0D1B2A]"
                    }`}
                  >
                    Mis HH
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedWorkers(
                        allWorkers.filter((w) => w.activo).map((w) => w.nombre)
                      )
                    }
                    className={`rounded-md px-2 py-1 font-semibold transition ${
                      !isOnlyMeSelected && selectedWorkers.length > 1
                        ? "bg-[#0D1B2A] text-white"
                        : "text-slate-600 hover:text-[#0D1B2A]"
                    }`}
                  >
                    Todo el equipo
                  </button>
                </div>

                <div className="relative">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setWorkerPickerOpen((v) => !v)}
                  >
                    Equipo: {selectedWorkers.length} / {allWorkers.length} ▾
                  </Button>
                  {workerPickerOpen && (
                    <div className="absolute left-0 top-9 z-30 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-lg space-y-2">
                      <Input
                        placeholder="Buscar integrante..."
                        value={workerSearch}
                        onChange={(e) => setWorkerSearch(e.target.value)}
                        className="h-8 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 flex-1 text-[11px]"
                          onClick={() =>
                            setSelectedWorkers([activeUserName])
                          }
                        >
                          Solo yo
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 flex-1 text-[11px]"
                          onClick={() =>
                            setSelectedWorkers(allWorkers.map((w) => w.nombre))
                          }
                        >
                          Todos
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 flex-1 text-[11px]"
                          onClick={() => setSelectedWorkers([])}
                        >
                          Ninguno
                        </Button>
                      </div>
                      <div className="max-h-44 space-y-1 overflow-y-auto">
                        {allWorkers
                          .filter((w) =>
                            w.nombre
                              .toLowerCase()
                              .includes(workerSearch.trim().toLowerCase())
                          )
                          .map((w) => (
                            <label
                              key={w.nombre}
                              className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-50"
                            >
                              <input
                                type="checkbox"
                                checked={selectedWorkers.includes(w.nombre)}
                                onChange={(ev) =>
                                  setSelectedWorkers((prev) =>
                                    ev.target.checked
                                      ? [...prev, w.nombre]
                                      : prev.filter((n) => n !== w.nombre)
                                  )
                                }
                              />
                              <span className="truncate">{w.nombre}</span>
                              {w.isCurrentUser && (
                                <span className="ml-auto rounded bg-[#EBF7F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F7E73]">
                                  Tú
                                </span>
                              )}
                            </label>
                          ))}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 w-full bg-[#0D1B2A] text-xs"
                        onClick={() => setWorkerPickerOpen(false)}
                      >
                        Listo
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {subTab === "grilla" && (
              <div className="ml-auto flex items-center gap-2">
                <span className="text-slate-500">
                  <b>{activeGridWorkers.length}</b> pers. ·{" "}
                  <b>{dias.length}</b> días ·{" "}
                  <b className="text-[#159F91]">
                    {formatNum(grandTotalGrid)} HH
                  </b>
                </span>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    savingGrid ||
                    activeGridWorkers.length === 0 ||
                    gridProyectos.length === 0
                  }
                  onClick={handleSaveGrid}
                  className={`h-8 text-xs ${
                    dirtyGrid
                      ? "bg-[#159F91] hover:bg-[#0F7E73]"
                      : "bg-[#0D1B2A] hover:bg-[#159F91]"
                  }`}
                >
                  {savingGrid ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {dirtyGrid ? "Guardar cambios *" : "Guardar grilla"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* SUB-VISTA 1: GRILLA MATRICIAL (Porcentaje % o Horas HH)           */}
      {/* ================================================================= */}
      {subTab === "grilla" && (
        <div className="space-y-4">
          {activeGridWorkers.length === 0 || gridProyectos.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-12 text-center text-sm text-slate-500 space-y-2">
                <p>
                  {gridProyectos.length === 0
                    ? "Primero crea al menos un proyecto activo en Portafolio Proyectos para cargar HH en la grilla."
                    : "Agrega al menos un integrante en Equipo o selecciónalo arriba para habilitar la grilla diaria."}
                </p>
                {allWorkers.length === 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={openNewWorker}
                    className="bg-[#0D1B2A]"
                  >
                    <UserPlus className="h-4 w-4" />
                    Agregar primer integrante
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              {inputMode === "porcentaje" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/65 px-3.5 py-2 text-xs text-[#0D1B2A]">
                  <span>
                    <strong>Modo Porcentaje (%):</strong> ingresa la distribución
                    diaria por proyecto (ej. 50% + 50% = 100%). El sistema
                    convierte automáticamente cada celda a HH según el patrón de
                    ese día de la semana (puedes cambiar a <strong>Horas (HH)</strong>{" "}
                    en cualquier momento).
                  </span>
                </div>
              )}

              {/* Resumen semanal */}
              <Card className="border-slate-200/90 overflow-hidden">
                <CardHeader className="py-2.5 bg-slate-50 border-b border-slate-200">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Resumen Semanal Equivalente en HH ({desde} → {hasta})
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-2">Integrante</th>
                        {semanas.map((s) => (
                          <th
                            key={s.lunes}
                            className="px-3 py-2 text-right font-mono text-[10px]"
                          >
                            {s.label}
                          </th>
                        ))}
                        <th className="px-3 py-2 text-right">Normal (HH)</th>
                        <th className="px-3 py-2 text-right text-[#D99A55]">
                          Extras (HH)
                        </th>
                        <th className="px-4 py-2 text-right font-bold text-[#0D1B2A]">
                          Total HH
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeGridWorkers.map((w) => {
                        const norm = workerTotalNormal(w.nombre);
                        const ext = workerTotalExtra(w.nombre);
                        return (
                          <tr key={w.nombre} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                              {w.nombre}
                              {w.isCurrentUser && (
                                <span className="ml-1.5 rounded bg-[#EBF7F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F7E73]">
                                  Tú
                                </span>
                              )}
                            </td>
                            {semanas.map((s) => (
                              <td
                                key={s.lunes}
                                className="px-3 py-2 text-right font-mono text-slate-600"
                              >
                                {formatNum(workerWeekTotal(w.nombre, s.dias))}
                              </td>
                            ))}
                            <td className="px-3 py-2 text-right font-mono">
                              {formatNum(norm)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[#D99A55]">
                              {formatNum(ext)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono font-bold text-[#0F7E73]">
                              {formatNum(norm + ext)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              {/* Grilla matricial editable */}
              <Card className="border-slate-200/90 overflow-hidden">
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0D1B2A] text-white">
                        <th
                          rowSpan={2}
                          className="sticky left-0 z-20 min-w-[210px] border-r border-white/15 bg-[#0D1B2A] px-3 py-2 text-left font-semibold"
                        >
                          Integrante / Proyecto{" "}
                          <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-[#5EEAD4]">
                            {inputMode === "porcentaje" ? "%" : "HH"}
                          </span>
                        </th>
                        {semanas.map((s) => (
                          <th
                            key={s.lunes}
                            colSpan={s.dias.length}
                            className="border-r border-white/15 px-2 py-1.5 text-center font-mono text-[10px] font-semibold text-[#5EEAD4]"
                          >
                            {s.label}
                          </th>
                        ))}
                        <th
                          rowSpan={2}
                          className="min-w-[74px] px-2 py-2 text-right font-semibold"
                        >
                          Total HH
                        </th>
                      </tr>
                      <tr className="border-b border-slate-200 bg-slate-100 text-[10px] font-semibold text-slate-600">
                        {dias.map((d) => {
                          const expH = patronForDow(d.dow);
                          return (
                            <th
                              key={d.fecha}
                              title={`Patrón ${d.dayName}: ${formatNum(expH)}h`}
                              className={`min-w-[58px] border-r border-slate-200 px-1 py-1.5 text-center ${
                                d.dow === 0 || d.dow === 6 ? "bg-amber-50/70" : ""
                              }`}
                            >
                              <div>
                                {d.dayName}{" "}
                                <span className="font-normal text-[#0F7E73]">
                                  {formatNum(expH)}h
                                </span>
                              </div>
                              <div className="font-mono text-[9px] text-slate-400">
                                {d.label}
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>

                    <tbody>
                      {activeGridWorkers.map((w) => {
                        const wTotal =
                          workerTotalNormal(w.nombre) +
                          workerTotalExtra(w.nombre);
                        return (
                          <Fragment key={w.nombre}>
                            {/* Fila cabecera del integrante */}
                            <tr className="border-t-2 border-slate-300 bg-[#EBF7F5]/75">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-[#EBF7F5] px-3 py-2 font-bold text-[#0D1B2A]">
                                {w.nombre}
                                {w.isCurrentUser && (
                                  <span className="ml-1.5 rounded bg-[#159F91] px-1.5 py-0.5 text-[9px] font-semibold text-white">
                                    Tú
                                  </span>
                                )}
                                <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                                  ({w.cargo})
                                </span>
                              </td>
                              {dias.map((d) => {
                                const daySumH = workerDayNormal(
                                  w.nombre,
                                  d.fecha
                                );
                                const daySumPct = workerDayPct(
                                  w.nombre,
                                  d.fecha,
                                  d.dow
                                );
                                const expectedDay = patronForDow(d.dow);
                                const diffWarn =
                                  inputMode === "porcentaje"
                                    ? daySumPct > 0 &&
                                      Math.abs(daySumPct - 100) > 0.5
                                    : daySumH > 0 &&
                                      Math.abs(daySumH - expectedDay) > 0.01;
                                return (
                                  <td
                                    key={d.fecha}
                                    title={
                                      inputMode === "porcentaje"
                                        ? `${formatNum(daySumPct)}% = ${formatNum(daySumH)} HH (patrón ${d.dayName}: ${formatNum(expectedDay)}h)`
                                        : `${formatNum(daySumH)} HH (patrón ${d.dayName}: ${formatNum(expectedDay)}h)`
                                    }
                                    className={`border-r border-slate-200 px-1 py-1.5 text-center font-mono text-[11px] font-bold ${
                                      diffWarn
                                        ? "bg-amber-100/80 text-amber-800"
                                        : "text-[#0F7E73]"
                                    }`}
                                  >
                                    {inputMode === "porcentaje"
                                      ? daySumPct > 0
                                        ? `${formatNum(daySumPct)}%`
                                        : "—"
                                      : daySumH > 0
                                        ? formatNum(daySumH)
                                        : "—"}
                                  </td>
                                );
                              })}
                              <td className="px-2 py-1.5 text-right font-mono font-bold text-[#0D1B2A]">
                                {formatNum(wTotal)}
                              </td>
                            </tr>

                            {/* Filas por proyecto */}
                            {gridProyectos.map((p) => {
                              const proyRowSumH = dias.reduce(
                                (s, d) =>
                                  s +
                                  getNum(
                                    normalCells[
                                      `${w.nombre}||${p.id}||${d.fecha}`
                                    ]
                                  ),
                                0
                              );
                              return (
                                <tr
                                  key={`${w.nombre}-${p.id}`}
                                  className="border-b border-slate-100 hover:bg-slate-50/70"
                                >
                                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-1 pl-6 text-slate-700">
                                    <span className="font-mono text-[10px] font-semibold text-[#159F91]">
                                      {p.codigo}
                                    </span>{" "}
                                    <span className="truncate">{p.nombre}</span>
                                  </td>
                                  {dias.map((d) => {
                                    const key = `${w.nombre}||${p.id}||${d.fecha}`;
                                    const expH = patronForDow(d.dow);
                                    const disabledPctDay =
                                      inputMode === "porcentaje" && expH <= 0;
                                    const cellHours = getNum(normalCells[key]);
                                    return (
                                      <td
                                        key={d.fecha}
                                        title={
                                          disabledPctDay
                                            ? `${d.dayName} tiene patrón 0h. Cambia a modo Horas o ajusta el patrón semanal.`
                                            : inputMode === "porcentaje" &&
                                                cellHours > 0
                                              ? `Equivale a ${formatNum(cellHours)} HH`
                                              : undefined
                                        }
                                        className="border-r border-slate-100 p-0.5 text-center"
                                      >
                                        <input
                                          type="number"
                                          min={0}
                                          max={
                                            inputMode === "porcentaje"
                                              ? 200
                                              : 24
                                          }
                                          step={
                                            inputMode === "porcentaje"
                                              ? "5"
                                              : "0.5"
                                          }
                                          disabled={disabledPctDay}
                                          value={
                                            inputMode === "porcentaje"
                                              ? (pctCells[key] ?? "")
                                              : (normalCells[key] ?? "")
                                          }
                                          onChange={(ev) =>
                                            inputMode === "porcentaje"
                                              ? handleChangePctCell(
                                                  key,
                                                  ev.target.value,
                                                  d.dow
                                                )
                                              : handleChangeHoursCell(
                                                  key,
                                                  ev.target.value,
                                                  d.dow
                                                )
                                          }
                                          placeholder={
                                            disabledPctDay
                                              ? "0h"
                                              : inputMode === "porcentaje"
                                                ? "%"
                                                : "·"
                                          }
                                          className="h-7 w-14 rounded border border-transparent bg-transparent text-center font-mono text-xs text-[#0D1B2A] hover:border-slate-200 focus:border-[#159F91] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="px-2 py-1 text-right font-mono text-slate-600">
                                    {proyRowSumH > 0
                                      ? formatNum(proyRowSumH)
                                      : "—"}
                                  </td>
                                </tr>
                              );
                            })}

                            {/* Fila Horas Extras (siempre en HH) */}
                            <tr className="border-b border-slate-200 bg-amber-50/30">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-amber-50/50 px-3 py-1 pl-6 text-[11px] font-semibold text-[#B97A35]">
                                + Horas extras (HH)
                              </td>
                              {dias.map((d) => {
                                const key = `${w.nombre}||${d.fecha}`;
                                return (
                                  <td
                                    key={d.fecha}
                                    className="border-r border-slate-100 p-0.5 text-center"
                                  >
                                    <input
                                      type="number"
                                      min={0}
                                      max={24}
                                      step="0.5"
                                      value={extraCells[key] ?? ""}
                                      onChange={(ev) => {
                                        setExtraCells((prev) => ({
                                          ...prev,
                                          [key]: ev.target.value,
                                        }));
                                        setDirtyGrid(true);
                                      }}
                                      placeholder="·"
                                      className="h-7 w-14 rounded border border-transparent bg-transparent text-center font-mono text-xs text-[#B97A35] hover:border-amber-200 focus:border-[#D99A55] focus:bg-white focus:outline-none"
                                    />
                                  </td>
                                );
                              })}
                              <td className="px-2 py-1 text-right font-mono font-semibold text-[#B97A35]">
                                {workerTotalExtra(w.nombre) > 0
                                  ? formatNum(workerTotalExtra(w.nombre))
                                  : "—"}
                              </td>
                            </tr>
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VISTA 2: LISTA DIARIA                                         */}
      {/* ================================================================= */}
      {subTab === "lista" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between py-3">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Registros Diarios ({hhListFiltered.length})
            </CardTitle>
            <Button
              type="button"
              size="sm"
              disabled={data.proyectos.length === 0}
              className="h-8 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
              onClick={() => {
                const todayIso = new Date().toISOString().slice(0, 10);
                setModalMode(inputMode);
                setModalPct(100);
                setHhForm({
                  fecha: todayIso,
                  proyecto_id: effectiveProjectId,
                  trabajador_id: activeWorkerEntry?.id ?? "",
                  trabajador_nombre: activeUserName,
                  horas_normales: patronForIsoDate(todayIso),
                  horas_extras: 0,
                  actividad: "",
                });
                setHhOpen(true);
              }}
            >
              <Clock className="h-3.5 w-3.5" />
              Registrar HH manual
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {hhListFiltered.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Sin registros en el rango seleccionado ({desde} → {hasta}).
              </p>
            ) : (
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Proyecto</th>
                    <th className="px-3 py-2.5">Integrante</th>
                    <th className="px-3 py-2.5 text-right">Normales (HH)</th>
                    <th className="px-3 py-2.5 text-right">% Día</th>
                    <th className="px-3 py-2.5 text-right">Extras</th>
                    <th className="px-3 py-2.5">Actividad</th>
                    <th className="px-4 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hhListFiltered.map((h) => {
                    const exp = patronForIsoDate(h.fecha);
                    const pct =
                      exp > 0
                        ? Math.round((h.horas_normales / exp) * 1000) / 10
                        : 0;
                    return (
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
                        <td className="px-3 py-2 text-right font-mono text-[#0F7E73]">
                          {exp > 0 ? `${formatNum(pct)}%` : "—"}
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
                    );
                  })}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* ================================================================= */}
      {/* SUB-VISTA 3: EQUIPO / NÓMINA                                      */}
      {/* ================================================================= */}
      {subTab === "trabajadores" && canManageTeam && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Nómina del Equipo ({data.trabajadores.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {data.trabajadores.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                No hay integrantes registrados aún. Usa el botón &quot;Nuevo integrante&quot;.
              </p>
            ) : (
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Nombre</th>
                    <th className="px-3 py-2.5">RUT / ID</th>
                    <th className="px-3 py-2.5">Cargo / Rol</th>
                    <th className="px-3 py-2.5">Sede / Área</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.trabajadores.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-[#0D1B2A]">
                        {w.nombre}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-500">
                        {w.rut || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{w.cargo}</td>
                      <td className="px-3 py-2.5 text-slate-600">{w.planta}</td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant="outline"
                          className={
                            w.activo
                              ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                              : "border-slate-200 bg-slate-50 text-[10px] text-slate-500"
                          }
                        >
                          {w.activo ? "Activo" : "Inactivo"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => openEditWorker(w)}
                          title="Editar integrante"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* ================================================================= */}
      {/* SUB-VISTA 4: PATRÓN DE JORNADA POR DÍA DE LA SEMANA + PRESUPUESTO */}
      {/* ================================================================= */}
      {subTab === "patron" && (
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="border-slate-200/90 lg:col-span-5">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm font-semibold text-[#0D1B2A]">
                <span>Patrón de Jornada por Día</span>
                <Badge
                  variant="outline"
                  className="border-[#159F91]/40 bg-[#EBF7F5] font-mono text-xs text-[#0F7E73]"
                >
                  {formatNum(totalSemanalPatron)} HH / sem
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSavePatron} className="space-y-4">
                <p className="text-xs text-slate-500">
                  Define las horas normales esperadas (100% de la jornada) para
                  cada día de la semana. Se usa tanto para convertir los
                  ingresos en <strong>%</strong> a <strong>HH</strong> como para
                  validar la grilla.
                </p>

                {canManageTeam ? (
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() =>
                        setPatron({
                          lunes: 9,
                          martes: 9,
                          miercoles: 9,
                          jueves: 9,
                          viernes: 8,
                          sabado: 0,
                          domingo: 0,
                        })
                      }
                    >
                      44h (L–J 9h · V 8h)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() =>
                        setPatron({
                          lunes: 8,
                          martes: 8,
                          miercoles: 8,
                          jueves: 8,
                          viernes: 8,
                          sabado: 0,
                          domingo: 0,
                        })
                      }
                    >
                      40h (L–V 8h)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() =>
                        setPatron({
                          lunes: 9,
                          martes: 9,
                          miercoles: 9,
                          jueves: 9,
                          viernes: 9,
                          sabado: 0,
                          domingo: 0,
                        })
                      }
                    >
                      45h (L–V 9h)
                    </Button>
                  </div>
                ) : (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                    Este patrón es configurado por el administrador de tu
                    empresa y se aplica automáticamente a tu registro de HH.
                  </p>
                )}

                <div className="space-y-2">
                  {(
                    [
                      { key: "lunes", label: "Lunes" },
                      { key: "martes", label: "Martes" },
                      { key: "miercoles", label: "Miércoles" },
                      { key: "jueves", label: "Jueves" },
                      { key: "viernes", label: "Viernes" },
                      { key: "sabado", label: "Sábado" },
                      { key: "domingo", label: "Domingo" },
                    ] as const
                  ).map((day) => (
                    <div
                      key={day.key}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                        day.key === "sabado" || day.key === "domingo"
                          ? "border-amber-200/70 bg-amber-50/40"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <Label
                        htmlFor={`patron-${day.key}`}
                        className="text-xs font-semibold text-[#0D1B2A]"
                      >
                        {day.label}
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id={`patron-${day.key}`}
                          type="number"
                          min={0}
                          max={24}
                          step="0.5"
                          disabled={!canManageTeam}
                          value={patron[day.key]}
                          onChange={(e) =>
                            setPatron((prev) => ({
                              ...prev,
                              [day.key]: Math.max(
                                0,
                                Math.min(24, Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="h-8 w-20 text-right font-mono text-xs disabled:opacity-75"
                        />
                        <span className="w-6 text-[11px] text-slate-400">
                          HH
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {canManageTeam && (
                  <Button
                    type="submit"
                    disabled={savingPatron}
                    className="w-full bg-[#0D1B2A] hover:bg-[#159F91]"
                  >
                    {savingPatron ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Guardar patrón semanal
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>

          <Card className="border-slate-200/90 lg:col-span-7">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                Presupuesto HH por Proyecto (Control de Desviación)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Proyecto</th>
                    <th className="px-3 py-2.5 text-right">HH Ejecutadas</th>
                    <th className="px-3 py-2.5 text-right">HH Presupuestadas</th>
                    <th className="px-4 py-2.5 text-right">Consumo %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.proyectos.map((p) => {
                    const ejec = data.hhDiarias
                      .filter((h) => h.proyecto_id === p.id)
                      .reduce((s, h) => s + h.horas_normales + h.horas_extras, 0);
                    const pct =
                      p.hh_presupuestadas > 0
                        ? Math.round((ejec / p.hh_presupuestadas) * 100)
                        : 0;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2 font-medium text-[#0D1B2A]">
                          <span className="font-mono text-[#159F91]">
                            {p.codigo}
                          </span>{" "}
                          — {p.nombre}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {formatNum(ejec)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canManageTeam ? (
                            <input
                              type="number"
                              min={0}
                              defaultValue={p.hh_presupuestadas}
                              key={`${p.id}-${p.hh_presupuestadas}`}
                              onBlur={(ev) => {
                                const nextVal = Number(ev.target.value) || 0;
                                if (nextVal !== p.hh_presupuestadas) {
                                  handleUpdateProjectHhBudget(p.id, nextVal);
                                }
                              }}
                              className="h-7 w-24 rounded border border-slate-200 px-2 text-right font-mono text-xs"
                            />
                          ) : (
                            <span className="font-mono text-slate-700">
                              {formatNum(p.hh_presupuestadas)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right font-mono font-semibold">
                          <span
                            className={
                              pct > 100
                                ? "text-red-600"
                                : pct > 80
                                  ? "text-amber-600"
                                  : "text-emerald-700"
                            }
                          >
                            {pct}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Dialog Registro Manual HH (con modo % o Horas) */}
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
                    setHhForm((prev) => ({
                      ...prev,
                      fecha: e.target.value,
                      horas_normales: patronForIsoDate(e.target.value),
                    }))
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

            <div className="space-y-1">
              <Label>Integrante *</Label>
              {canManageTeam ? (
                <>
                  <Input
                    required
                    list="frp-workers-datalist"
                    value={hhForm.trabajador_nombre}
                    onChange={(e) => {
                      const found = allWorkers.find(
                        (t) =>
                          t.nombre.trim().toLowerCase() ===
                          e.target.value.trim().toLowerCase()
                      );
                      setHhForm((prev) => ({
                        ...prev,
                        trabajador_nombre: e.target.value,
                        trabajador_id: found?.id ?? "",
                      }));
                    }}
                  />
                  <datalist id="frp-workers-datalist">
                    {allWorkers.map((t) => (
                      <option key={t.nombre} value={t.nombre} />
                    ))}
                  </datalist>
                </>
              ) : (
                <>
                  <Input
                    readOnly
                    value={activeUserName}
                    className="bg-slate-50 font-medium text-[#0D1B2A]"
                  />
                  <p className="text-[11px] text-[#0F7E73]">
                    Registrado automáticamente con tu usuario activo.
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="font-medium text-slate-700">
                Ingresar dedicación en:
              </span>
              <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setModalMode("porcentaje")}
                  className={`rounded px-2 py-0.5 font-semibold ${
                    modalMode === "porcentaje"
                      ? "bg-[#0D1B2A] text-white"
                      : "text-slate-600"
                  }`}
                >
                  Porcentaje (%)
                </button>
                <button
                  type="button"
                  onClick={() => setModalMode("horas")}
                  className={`rounded px-2 py-0.5 font-semibold ${
                    modalMode === "horas"
                      ? "bg-[#0D1B2A] text-white"
                      : "text-slate-600"
                  }`}
                >
                  Horas (HH)
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {modalMode === "porcentaje" ? (
                <div className="space-y-1">
                  <Label>% de la jornada *</Label>
                  <Input
                    type="number"
                    min={0}
                    max={200}
                    step="5"
                    required
                    value={modalPct}
                    onChange={(e) => setModalPct(Number(e.target.value) || 0)}
                  />
                  <p className="text-[11px] text-[#0F7E73]">
                    = {formatNum((modalPct / 100) * patronForIsoDate(hhForm.fecha))}{" "}
                    HH (patrón del día: {formatNum(patronForIsoDate(hhForm.fecha))}h)
                  </p>
                </div>
              ) : (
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
              )}
              <div className="space-y-1">
                <Label>Horas extras (HH)</Label>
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
              <Label>Actividad</Label>
              <Input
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

      {/* Dialog Crear / Editar Integrante */}
      <Dialog open={workerOpen} onOpenChange={setWorkerOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingWorker ? "Editar integrante" : "Nuevo integrante del equipo"}
            </DialogTitle>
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
                <Label>RUT / ID</Label>
                <Input
                  placeholder="12.345.678-9"
                  value={workerForm.rut}
                  onChange={(e) =>
                    setWorkerForm((prev) => ({ ...prev, rut: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Cargo / Especialidad</Label>
                <Input
                  placeholder="Ej. Ingeniero, Técnico, Consultor"
                  value={workerForm.cargo}
                  onChange={(e) =>
                    setWorkerForm((prev) => ({ ...prev, cargo: e.target.value }))
                  }
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Sede / Área</Label>
                <Input
                  placeholder="Ej. Sede Principal, Obra Norte"
                  value={workerForm.planta}
                  onChange={(e) =>
                    setWorkerForm((prev) => ({
                      ...prev,
                      planta: e.target.value,
                    }))
                  }
                />
              </div>
              {editingWorker && (
                <div className="flex items-end">
                  <label className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-3 text-xs">
                    <input
                      type="checkbox"
                      checked={workerForm.activo}
                      onChange={(e) =>
                        setWorkerForm((prev) => ({
                          ...prev,
                          activo: e.target.checked,
                        }))
                      }
                    />
                    Integrante activo
                  </label>
                </div>
              )}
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
                {editingWorker ? "Guardar cambios" : "Agregar integrante"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
