"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Users,
  Video,
  CheckSquare,
} from "lucide-react";
import type {
  CrmBootstrapData,
  CrmCompany,
  CrmContact,
  CrmEvent,
  CrmEventModality,
  CrmEventStatus,
  CrmEventType,
  CrmOpportunity,
} from "@/types/crm";
import {
  formatSantiagoDate,
  formatSantiagoDateTime,
  formatSantiagoTime,
  toLocalDateTimeInputValue,
  toSantiagoDateKey,
} from "@/lib/crm/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type CalendarViewMode = "month" | "week" | "day" | "agenda";

interface CalendarTaskItem {
  id: string;
  title: string;
  priority: string;
  status: string;
  due_date: string;
  assigned_to: string | null;
  company_id: string | null;
  company_name: string | null;
}

interface CalendarViewProps {
  bootstrap: CrmBootstrapData;
  onOpenCompany360: (companyId: string) => void;
  onAlertsChanged?: () => void;
}

const EVENT_TYPE_META: Record<
  CrmEventType,
  { label: string; color: string; bg: string }
> = {
  reunion: { label: "Reunión", color: "#0D1B2A", bg: "bg-[#0D1B2A]/10 text-[#0D1B2A] border-[#0D1B2A]/20" },
  llamada: { label: "Llamada", color: "#159F91", bg: "bg-[#EBF7F5] text-[#0F7E73] border-[#159F91]/30" },
  visita: { label: "Visita", color: "#D99A55", bg: "bg-amber-50 text-amber-800 border-amber-200" },
  videoconferencia: { label: "Videoconferencia", color: "#0EA5E9", bg: "bg-sky-50 text-sky-800 border-sky-200" },
  presentacion: { label: "Presentación", color: "#7C3AED", bg: "bg-violet-50 text-violet-800 border-violet-200" },
  seguimiento: { label: "Seguimiento", color: "#0F766E", bg: "bg-teal-50 text-teal-800 border-teal-200" },
  tarea: { label: "Hito / Tarea", color: "#475569", bg: "bg-slate-100 text-slate-700 border-slate-300" },
  otro: { label: "Otro", color: "#64748B", bg: "bg-slate-100 text-slate-700 border-slate-200" },
};

const WEEKDAYS_CL = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function startOfWeekMonday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function formatDateKeyLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function CalendarView({
  bootstrap,
  onOpenCompany360,
  onAlertsChanged,
}: CalendarViewProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [scope, setScope] = useState<"general" | "personal">("general");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [cursorDate, setCursorDate] = useState(() => new Date());

  const [events, setEvents] = useState<CrmEvent[]>([]);
  const [tasks, setTasks] = useState<CalendarTaskItem[]>([]);
  const [companies, setCompanies] = useState<CrmCompany[]>([]);
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [opportunities, setOpportunities] = useState<CrmOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dragEventId, setDragEventId] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  // Modal crear/editar
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CrmEvent | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventType, setEventType] = useState<CrmEventType>("reunion");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [modality, setModality] = useState<CrmEventModality>("online");
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState<CrmEventStatus>("programado");
  const [reminderMinutes, setReminderMinutes] = useState("30");
  const [isPrivate, setIsPrivate] = useState(false);
  const [companyId, setCompanyId] = useState("");
  const [contactId, setContactId] = useState("");
  const [opportunityId, setOpportunityId] = useState("");
  const [assignedTo, setAssignedTo] = useState(bootstrap.currentUser.id);
  const [attendeeIds, setAttendeeIds] = useState<string[]>([]);

  const userMap = useMemo(
    () => new Map(bootstrap.users.map((u) => [u.id, u])),
    [bootstrap.users]
  );

  // Rango consultado según vista
  const range = useMemo(() => {
    if (viewMode === "month") {
      const firstOfMonth = new Date(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        1
      );
      const gridStart = startOfWeekMonday(firstOfMonth);
      const gridEnd = addDays(gridStart, 41);
      gridEnd.setHours(23, 59, 59, 999);
      return { start: gridStart, end: gridEnd };
    }
    if (viewMode === "week") {
      const start = startOfWeekMonday(cursorDate);
      const end = addDays(start, 6);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
    if (viewMode === "day") {
      const start = new Date(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        cursorDate.getDate(),
        0,
        0,
        0
      );
      const end = new Date(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        cursorDate.getDate(),
        23,
        59,
        59,
        999
      );
      return { start, end };
    }
    // agenda: próximos 30 días desde inicio del día actual del cursor
    const start = new Date(
      cursorDate.getFullYear(),
      cursorDate.getMonth(),
      cursorDate.getDate(),
      0,
      0,
      0
    );
    const end = addDays(start, 30);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }, [cursorDate, viewMode]);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: range.start.toISOString(),
        to: range.end.toISOString(),
        scope,
      });
      if (ownerFilter !== "ALL") params.set("owner_id", ownerFilter);
      if (typeFilter !== "ALL") params.set("type", typeFilter);

      const res = await fetch(`/api/crm/events?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No se pudo cargar el calendario.");
        return;
      }
      setEvents(json.events ?? []);
      setTasks(json.tasks ?? []);
    } catch {
      setError("Error de red al consultar el calendario.");
    } finally {
      setLoading(false);
    }
  }, [ownerFilter, range.end, range.start, scope, typeFilter]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    // Cargar catálogos de relaciones para el modal
    Promise.all([
      fetch("/api/crm/companies").then((r) => (r.ok ? r.json() : { items: [] })),
      fetch("/api/crm/contacts").then((r) => (r.ok ? r.json() : { items: [] })),
      fetch("/api/crm/opportunities").then((r) =>
        r.ok ? r.json() : { items: [] }
      ),
    ])
      .then(([comp, cont, opp]) => {
        setCompanies(comp.items ?? []);
        setContacts(cont.items ?? []);
        setOpportunities(opp.items ?? []);
      })
      .catch(() => {});
  }, []);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CrmEvent[]>();
    for (const ev of events) {
      const key = toSantiagoDateKey(ev.start_at);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [events]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, CalendarTaskItem[]>();
    for (const t of tasks) {
      if (!t.due_date) continue;
      const key = toSantiagoDateKey(t.due_date);
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    return map;
  }, [tasks]);

  function navigatePeriod(delta: number) {
    setCursorDate((prev) => {
      if (viewMode === "month") {
        return new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
      }
      if (viewMode === "week") {
        return addDays(prev, delta * 7);
      }
      if (viewMode === "day") {
        return addDays(prev, delta);
      }
      return addDays(prev, delta * 30);
    });
  }

  function openCreateModal(baseDate?: Date) {
    const start = baseDate
      ? new Date(
          baseDate.getFullYear(),
          baseDate.getMonth(),
          baseDate.getDate(),
          10,
          0
        )
      : new Date(Date.now() + 3600_000);
    const end = new Date(start.getTime() + 3600_000);

    setEditing(null);
    setTitle("");
    setDescription("");
    setEventType("reunion");
    setStartAt(toLocalDateTimeInputValue(start.toISOString()));
    setEndAt(toLocalDateTimeInputValue(end.toISOString()));
    setAllDay(false);
    setModality("online");
    setLocation("");
    setStatus("programado");
    setReminderMinutes("30");
    setIsPrivate(false);
    setCompanyId("");
    setContactId("");
    setOpportunityId("");
    setAssignedTo(bootstrap.currentUser.id);
    setAttendeeIds([]);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(ev: CrmEvent) {
    setEditing(ev);
    setTitle(ev.title);
    setDescription(ev.description || "");
    setEventType(ev.event_type);
    setStartAt(toLocalDateTimeInputValue(ev.start_at));
    setEndAt(toLocalDateTimeInputValue(ev.end_at));
    setAllDay(ev.all_day);
    setModality(ev.modality);
    setLocation(ev.location || "");
    setStatus(ev.status);
    setReminderMinutes(String(ev.reminder_minutes ?? 30));
    setIsPrivate(ev.is_private);
    setCompanyId(ev.company_id || "");
    setContactId(ev.contact_id || "");
    setOpportunityId(ev.opportunity_id || "");
    setAssignedTo(ev.assigned_to || bootstrap.currentUser.id);
    setAttendeeIds(
      (ev.attendees ?? [])
        .map((a) => a.user_id)
        .filter((id): id is string => Boolean(id))
    );
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!startAt || !endAt) {
      setFormError("Debe indicar fecha y hora de inicio y término.");
      return;
    }

    const startDate = new Date(startAt);
    const endDate = new Date(endAt);
    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      endDate.getTime() < startDate.getTime()
    ) {
      setFormError("La fecha de término debe ser igual o posterior al inicio.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        event_type: eventType,
        start_at: startDate.toISOString(),
        end_at: endDate.toISOString(),
        all_day: allDay,
        modality,
        location: location.trim(),
        status,
        reminder_minutes: Number(reminderMinutes) || 0,
        is_private: isPrivate,
        company_id: companyId || null,
        contact_id: contactId || null,
        opportunity_id: opportunityId || null,
        assigned_to: assignedTo || bootstrap.currentUser.id,
        attendee_user_ids: attendeeIds,
      };

      const url = editing
        ? `/api/crm/events/${editing.id}`
        : "/api/crm/events";
      const method = editing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "No fue posible guardar el evento.");
        return;
      }

      setModalOpen(false);
      await loadCalendar();
      onAlertsChanged?.();
    } catch {
      setFormError("Error de conexión al guardar el evento.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteEvent(id: string) {
    if (!window.confirm("¿Desea eliminar este evento del calendario?")) return;
    const res = await fetch(`/api/crm/events/${id}`, { method: "DELETE" });
    if (res.ok) {
      setModalOpen(false);
      await loadCalendar();
      onAlertsChanged?.();
    }
  }

  async function handleDropOnDay(targetDay: Date) {
    setDropTargetKey(null);
    if (!dragEventId) return;
    const ev = events.find((x) => x.id === dragEventId);
    setDragEventId(null);
    if (!ev) return;

    const oldStart = new Date(ev.start_at);
    const oldEnd = new Date(ev.end_at);
    const durationMs = Math.max(0, oldEnd.getTime() - oldStart.getTime());

    const newStart = new Date(oldStart.getTime());
    newStart.setFullYear(
      targetDay.getFullYear(),
      targetDay.getMonth(),
      targetDay.getDate()
    );
    const newEnd = new Date(newStart.getTime() + durationMs);

    // Optimistic update
    setEvents((prev) =>
      prev.map((item) =>
        item.id === ev.id
          ? {
              ...item,
              start_at: newStart.toISOString(),
              end_at: newEnd.toISOString(),
            }
          : item
      )
    );

    const res = await fetch(`/api/crm/events/${ev.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        start_at: newStart.toISOString(),
        end_at: newEnd.toISOString(),
      }),
    });

    if (!res.ok) {
      await loadCalendar();
    } else {
      onAlertsChanged?.();
    }
  }

  function toggleAttendee(uid: string) {
    setAttendeeIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  const todayKey = toSantiagoDateKey(new Date());

  const monthDays = useMemo(() => {
    const first = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const start = startOfWeekMonday(first);
    return Array.from({ length: 42 }, (_, idx) => addDays(start, idx));
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const start = startOfWeekMonday(cursorDate);
    return Array.from({ length: 7 }, (_, idx) => addDays(start, idx));
  }, [cursorDate]);

  const headerTitle = useMemo(() => {
    if (viewMode === "month") {
      return new Intl.DateTimeFormat("es-CL", {
        month: "long",
        year: "numeric",
      }).format(cursorDate);
    }
    if (viewMode === "week") {
      const start = startOfWeekMonday(cursorDate);
      const end = addDays(start, 6);
      return `${formatSantiagoDate(start)} — ${formatSantiagoDate(end)}`;
    }
    if (viewMode === "day") {
      return new Intl.DateTimeFormat("es-CL", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(cursorDate);
    }
    return `Agenda (30 días desde ${formatSantiagoDate(cursorDate)})`;
  }, [cursorDate, viewMode]);

  return (
    <div className="space-y-4">
      {/* Barra superior de controles */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope("general")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                scope === "general"
                  ? "bg-[#0D1B2A] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Calendario general
            </button>
            <button
              type="button"
              onClick={() => setScope("personal")}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                scope === "personal"
                  ? "bg-[#159F91] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Mi calendario
            </button>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2"
              onClick={() => navigatePeriod(-1)}
              aria-label="Período anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => setCursorDate(new Date())}
            >
              Hoy
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2"
              onClick={() => navigatePeriod(1)}
              aria-label="Período siguiente"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <h3 className="ml-1 text-sm font-semibold capitalize text-[#0D1B2A]">
            {headerTitle}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scope === "general" && (
            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
            >
              <option value="ALL">Todos los responsables</option>
              {bootstrap.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          )}

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todos los tipos</option>
            {Object.entries(EVENT_TYPE_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>

          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                ["month", "Mes"],
                ["week", "Semana"],
                ["day", "Día"],
                ["agenda", "Agenda"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  viewMode === m
                    ? "bg-white text-[#0D1B2A] shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            onClick={() => openCreateModal()}
            className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Nuevo evento
          </Button>
        </div>
      </div>

      {/* Nota de zona horaria e integración futura */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
        <span className="flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 text-[#159F91]" />
          Zona horaria oficial: <strong>America/Santiago</strong> · Arrastra un
          evento a otro día en vista Mes o Semana para reprogramarlo.
        </span>
        <span className="text-slate-500">
          Arquitectura preparada para futura integración con correo y Google
          Calendar.
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
        </div>
      ) : viewMode === "month" ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
            {WEEKDAYS_CL.map((d) => (
              <div
                key={d}
                className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
            {monthDays.map((day) => {
              const key = formatDateKeyLocal(day);
              const isCurrentMonth = day.getMonth() === cursorDate.getMonth();
              const isToday = key === todayKey;
              const dayEvents = eventsByDay.get(key) ?? [];
              const dayTasks = tasksByDay.get(key) ?? [];
              const isDropTarget = dropTargetKey === key;

              return (
                <div
                  key={key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetKey(key);
                  }}
                  onDragLeave={() => {
                    if (dropTargetKey === key) setDropTargetKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOnDay(day);
                  }}
                  className={`min-h-[112px] p-1.5 transition-colors ${
                    isDropTarget
                      ? "bg-[#EBF7F5] ring-2 ring-inset ring-[#159F91]"
                      : isCurrentMonth
                        ? "bg-white"
                        : "bg-slate-50/70"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => openCreateModal(day)}
                      title="Agendar evento en este día"
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                        isToday
                          ? "bg-[#159F91] text-white"
                          : isCurrentMonth
                            ? "text-slate-700 hover:bg-slate-100"
                            : "text-slate-400 hover:bg-slate-100"
                      }`}
                    >
                      {day.getDate()}
                    </button>
                    {dayEvents.length + dayTasks.length > 0 && (
                      <span className="text-[10px] text-slate-400">
                        {dayEvents.length + dayTasks.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {dayEvents.slice(0, 3).map((ev) => {
                      const meta = EVENT_TYPE_META[ev.event_type] ?? EVENT_TYPE_META.otro;
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          draggable
                          onDragStart={() => setDragEventId(ev.id)}
                          onDragEnd={() => {
                            setDragEventId(null);
                            setDropTargetKey(null);
                          }}
                          onClick={() => openEditModal(ev)}
                          className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[10px] font-medium transition-opacity hover:opacity-85 ${meta.bg} ${
                            ev.status === "cancelado" ? "line-through opacity-55" : ""
                          }`}
                        >
                          <span className="mr-1 font-semibold">
                            {ev.all_day ? "Todo el día" : formatSantiagoTime(ev.start_at)}
                          </span>
                          {ev.title}
                        </button>
                      );
                    })}
                    {dayTasks.slice(0, 2).map((t) => (
                      <div
                        key={t.id}
                        title={`Tarea: ${t.title}`}
                        className="flex items-center gap-1 truncate rounded border border-amber-200 bg-amber-50/80 px-1.5 py-0.5 text-[10px] text-amber-900"
                      >
                        <CheckSquare className="h-2.5 w-2.5 shrink-0 text-[#D99A55]" />
                        <span className="truncate">{t.title}</span>
                      </div>
                    ))}
                    {dayEvents.length > 3 && (
                      <p className="px-1 text-[10px] font-medium text-slate-500">
                        +{dayEvents.length - 3} eventos más
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === "week" ? (
        <div className="grid gap-2.5 md:grid-cols-7">
          {weekDays.map((day) => {
            const key = formatDateKeyLocal(day);
            const isToday = key === todayKey;
            const dayEvents = eventsByDay.get(key) ?? [];
            const dayTasks = tasksByDay.get(key) ?? [];
            const isDropTarget = dropTargetKey === key;

            return (
              <div
                key={key}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetKey(key);
                }}
                onDragLeave={() => {
                  if (dropTargetKey === key) setDropTargetKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnDay(day);
                }}
                className={`flex min-h-[340px] flex-col rounded-xl border bg-white p-2.5 shadow-sm transition-colors ${
                  isDropTarget
                    ? "border-[#159F91] bg-[#EBF7F5]"
                    : isToday
                      ? "border-[#159F91]"
                      : "border-slate-200"
                }`}
              >
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-slate-400">
                      {new Intl.DateTimeFormat("es-CL", { weekday: "short" }).format(day)}
                    </p>
                    <p
                      className={`text-sm font-bold ${
                        isToday ? "text-[#159F91]" : "text-[#0D1B2A]"
                      }`}
                    >
                      {day.getDate()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreateModal(day)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#159F91]"
                    title="Agregar evento"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex-1 space-y-1.5">
                  {dayEvents.map((ev) => {
                    const meta = EVENT_TYPE_META[ev.event_type] ?? EVENT_TYPE_META.otro;
                    return (
                      <div
                        key={ev.id}
                        draggable
                        onDragStart={() => setDragEventId(ev.id)}
                        onDragEnd={() => {
                          setDragEventId(null);
                          setDropTargetKey(null);
                        }}
                        onClick={() => openEditModal(ev)}
                        className={`cursor-pointer rounded-lg border p-2 text-[11px] ${meta.bg}`}
                      >
                        <p className="font-semibold">
                          {ev.all_day
                            ? "Todo el día"
                            : `${formatSantiagoTime(ev.start_at)} - ${formatSantiagoTime(ev.end_at)}`}
                        </p>
                        <p className="mt-0.5 font-medium leading-snug">{ev.title}</p>
                        {ev.company_name && (
                          <p className="mt-0.5 truncate text-[10px] opacity-80">
                            {ev.company_name}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {dayTasks.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900"
                    >
                      <p className="flex items-center gap-1 font-semibold">
                        <CheckSquare className="h-3 w-3 text-[#D99A55]" />
                        Vence tarea
                      </p>
                      <p className="mt-0.5">{t.title}</p>
                    </div>
                  ))}
                  {dayEvents.length === 0 && dayTasks.length === 0 && (
                    <p className="pt-8 text-center text-[11px] text-slate-400">
                      Sin eventos
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === "day" ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          {(() => {
            const key = formatDateKeyLocal(cursorDate);
            const dayEvents = eventsByDay.get(key) ?? [];
            const dayTasks = tasksByDay.get(key) ?? [];
            if (dayEvents.length === 0 && dayTasks.length === 0) {
              return (
                <div className="py-12 text-center">
                  <CalendarIcon className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-700">
                    No hay eventos ni tareas venciendo este día
                  </p>
                  <Button
                    size="sm"
                    onClick={() => openCreateModal(cursorDate)}
                    className="mt-3 bg-[#159F91] text-white hover:bg-[#12877B]"
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Agendar compromiso
                  </Button>
                </div>
              );
            }
            return (
              <div className="space-y-3">
                {dayEvents.map((ev) => {
                  const meta = EVENT_TYPE_META[ev.event_type] ?? EVENT_TYPE_META.otro;
                  const owner = ev.assigned_to ? userMap.get(ev.assigned_to) : null;
                  return (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-200 p-3.5 hover:border-[#159F91]/40"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge className={`border text-[10px] ${meta.bg}`}>
                            {meta.label}
                          </Badge>
                          <span className="flex items-center gap-1 text-xs font-semibold text-[#0D1B2A]">
                            <Clock className="h-3.5 w-3.5 text-[#159F91]" />
                            {ev.all_day
                              ? "Todo el día"
                              : `${formatSantiagoTime(ev.start_at)} – ${formatSantiagoTime(ev.end_at)}`}
                          </span>
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {ev.status}
                          </Badge>
                        </div>
                        <h4 className="text-sm font-semibold text-[#0D1B2A]">
                          {ev.title}
                        </h4>
                        {ev.description && (
                          <p className="text-xs text-slate-600">{ev.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                          {ev.company_id && ev.company_name && (
                            <button
                              type="button"
                              onClick={() => onOpenCompany360(ev.company_id!)}
                              className="font-medium text-[#159F91] hover:underline"
                            >
                              {ev.company_name}
                            </button>
                          )}
                          {ev.location && (
                            <span className="flex items-center gap-1">
                              {ev.modality === "online" ? (
                                <Video className="h-3 w-3" />
                              ) : (
                                <MapPin className="h-3 w-3" />
                              )}
                              {ev.location}
                            </span>
                          )}
                          {owner && (
                            <span className="flex items-center gap-1">
                              <Users className="h-3 w-3" />
                              {owner.full_name}
                            </span>
                          )}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => openEditModal(ev)}
                      >
                        <Pencil className="mr-1 h-3 w-3" />
                        Editar
                      </Button>
                    </div>
                  );
                })}
                {dayTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-amber-950">
                        Tarea por vencer: {t.title}
                      </p>
                      <p className="text-[11px] text-amber-800">
                        {t.company_name ? `${t.company_name} · ` : ""}
                        Prioridad {t.priority} · {formatSantiagoDateTime(t.due_date)}
                      </p>
                    </div>
                    <Badge variant="outline" className="border-amber-300 text-amber-900">
                      {t.status}
                    </Badge>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      ) : (
        /* Vista Agenda */
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          {events.length === 0 && tasks.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No hay eventos ni tareas programadas en los próximos 30 días.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {events.map((ev) => {
                const meta = EVENT_TYPE_META[ev.event_type] ?? EVENT_TYPE_META.otro;
                const owner = ev.assigned_to ? userMap.get(ev.assigned_to) : null;
                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-32 shrink-0 text-xs">
                        <p className="font-semibold text-[#0D1B2A]">
                          {formatSantiagoDate(ev.start_at)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {ev.all_day
                            ? "Todo el día"
                            : `${formatSantiagoTime(ev.start_at)} – ${formatSantiagoTime(ev.end_at)}`}
                        </p>
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge className={`border text-[10px] ${meta.bg}`}>
                            {meta.label}
                          </Badge>
                          <span className="text-xs font-semibold text-[#0D1B2A]">
                            {ev.title}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500">
                          {ev.company_id && ev.company_name && (
                            <button
                              type="button"
                              onClick={() => onOpenCompany360(ev.company_id!)}
                              className="font-medium text-[#159F91] hover:underline"
                            >
                              {ev.company_name}
                            </button>
                          )}
                          {ev.location && <span>{ev.location}</span>}
                          {owner && <span>Resp: {owner.full_name}</span>}
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => openEditModal(ev)}
                    >
                      Detalle
                    </Button>
                  </div>
                );
              })}
              {tasks.map((t) => (
                <div
                  key={`task-${t.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 bg-amber-50/30 px-4 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-32 shrink-0 text-xs font-medium text-amber-900">
                      {formatSantiagoDate(t.due_date)}
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <CheckSquare className="h-3.5 w-3.5 text-[#D99A55]" />
                      <span className="font-medium text-slate-800">{t.title}</span>
                      {t.company_name && (
                        <span className="text-[11px] text-slate-500">
                          · {t.company_name}
                        </span>
                      )}
                    </div>
                  </div>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    Tarea ({t.priority})
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Crear / Editar Evento */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0D1B2A]">
              {editing ? "Editar evento comercial" : "Nuevo evento en calendario"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveEvent} className="space-y-3.5 text-xs">
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                {formError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Label className="text-xs">Título del evento *</Label>
                <Input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej: Reunión de presentación propuesta ERP"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Tipo</Label>
                <select
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as CrmEventType)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  {Object.entries(EVENT_TYPE_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs">Inicio (America/Santiago) *</Label>
                <Input
                  type="datetime-local"
                  required
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Término (America/Santiago) *</Label>
                <Input
                  type="datetime-local"
                  required
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <Label className="text-xs">Modalidad</Label>
                <select
                  value={modality}
                  onChange={(e) =>
                    setModality(e.target.value as CrmEventModality)
                  }
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="online">Online</option>
                  <option value="presencial">Presencial</option>
                  <option value="telefonica">Telefónica</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Estado</Label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CrmEventStatus)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="programado">Programado</option>
                  <option value="confirmado">Confirmado</option>
                  <option value="completado">Completado</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Recordatorio (min)</Label>
                <Input
                  type="number"
                  min={0}
                  max={10080}
                  value={reminderMinutes}
                  onChange={(e) => setReminderMinutes(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Responsable</Label>
                <select
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  {bootstrap.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label className="text-xs">Ubicación o enlace de reunión</Label>
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Oficina cliente / Enlace Meet o Teams"
                className="mt-1 h-8 text-xs"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="text-xs">Empresa vinculada</Label>
                <select
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="">— Ninguna —</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.legal_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Contacto</Label>
                <select
                  value={contactId}
                  onChange={(e) => setContactId(e.target.value)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="">— Ninguno —</option>
                  {contacts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.first_name} {ct.last_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Oportunidad</Label>
                <select
                  value={opportunityId}
                  onChange={(e) => setOpportunityId(e.target.value)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="">— Ninguna —</option>
                  {opportunities.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {bootstrap.users.length > 1 && (
              <div>
                <Label className="text-xs">Participantes internos de Findex</Label>
                <div className="mt-1.5 flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                  {bootstrap.users.map((u) => {
                    const checked = attendeeIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] ${
                          checked
                            ? "border-[#159F91] bg-[#EBF7F5] text-[#0F7E73]"
                            : "border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAttendee(u.id)}
                          className="h-3 w-3 accent-[#159F91]"
                        />
                        {u.full_name}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => setAllDay(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#159F91]"
                />
                Todo el día
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#159F91]"
                />
                Evento privado (solo responsable, participantes y administradores)
              </label>
            </div>

            <div>
              <Label className="text-xs">Descripción / Agenda</Label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Objetivos de la reunión, temas a tratar..."
                className="mt-1 text-xs"
              />
            </div>

            <DialogFooter className="flex items-center justify-between gap-2 pt-2">
              <div>
                {editing && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleDeleteEvent(editing.id)}
                    className="border-red-200 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Eliminar
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setModalOpen(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="bg-[#159F91] text-white hover:bg-[#12877B]"
                >
                  {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  {editing ? "Guardar cambios" : "Crear evento"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
