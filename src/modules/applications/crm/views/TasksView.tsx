"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CheckSquare,
  Circle,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type {
  CrmBootstrapData,
  CrmCompany,
  CrmContact,
  CrmOpportunity,
  CrmPriority,
  CrmTask,
  CrmTaskStatus,
} from "@/types/crm";
import {
  formatSantiagoDateTime,
  toLocalDateTimeInputValue,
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

interface TasksViewProps {
  bootstrap: CrmBootstrapData;
  onOpenCompany360: (companyId: string) => void;
  onAlertsChanged?: () => void;
}

const PRIORITY_STYLES: Record<CrmPriority, string> = {
  baja: "bg-slate-100 text-slate-600 border-slate-200",
  media: "bg-sky-50 text-sky-700 border-sky-200",
  alta: "bg-amber-50 text-amber-800 border-amber-200",
  urgente: "bg-red-50 text-red-700 border-red-200",
};

const STATUS_LABELS: Record<CrmTaskStatus, string> = {
  pendiente: "Pendiente",
  en_progreso: "En progreso",
  completada: "Completada",
  cancelada: "Cancelada",
};

export function TasksView({
  bootstrap,
  onOpenCompany360,
  onAlertsChanged,
}: TasksViewProps) {
  const [items, setItems] = useState<CrmTask[]>([]);
  const [companies, setCompanies] = useState<CrmCompany[]>([]);
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [opportunities, setOpportunities] = useState<CrmOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Modal crear/editar tarea
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CrmTask | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<CrmPriority>("media");
  const [status, setStatus] = useState<CrmTaskStatus>("pendiente");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [contactId, setContactId] = useState("");
  const [opportunityId, setOpportunityId] = useState("");
  const [assignedTo, setAssignedTo] = useState(bootstrap.currentUser.id);

  const userMap = useMemo(
    () => new Map(bootstrap.users.map((u) => [u.id, u])),
    [bootstrap.users]
  );

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (priorityFilter !== "ALL") params.set("priority", priorityFilter);
      if (ownerFilter !== "ALL") params.set("owner_id", ownerFilter);
      if (overdueOnly) params.set("overdue", "1");
      if (q.trim()) params.set("q", q.trim());

      const res = await fetch(`/api/crm/tasks?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No fue posible cargar las tareas.");
        return;
      }
      setItems(json.items ?? []);
    } catch {
      setError("Error de red al consultar tareas.");
    } finally {
      setLoading(false);
    }
  }, [overdueOnly, ownerFilter, priorityFilter, q, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(loadTasks, 200);
    return () => window.clearTimeout(t);
  }, [loadTasks]);

  useEffect(() => {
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

  const nowIso = new Date().toISOString();

  const counters = useMemo(() => {
    let pending = 0;
    let inProgress = 0;
    let overdue = 0;
    let completed = 0;
    for (const t of items) {
      if (t.status === "pendiente") pending++;
      if (t.status === "en_progreso") inProgress++;
      if (t.status === "completada") completed++;
      if (
        (t.status === "pendiente" || t.status === "en_progreso") &&
        t.due_date &&
        t.due_date < nowIso
      ) {
        overdue++;
      }
    }
    return { pending, inProgress, overdue, completed };
  }, [items, nowIso]);

  function openCreateModal() {
    const tomorrow = new Date(Date.now() + 86400_000);
    setEditing(null);
    setTitle("");
    setDescription("");
    setPriority("media");
    setStatus("pendiente");
    setStartDate(new Date().toISOString().slice(0, 10));
    setDueDate(toLocalDateTimeInputValue(tomorrow.toISOString()));
    setCompanyId("");
    setContactId("");
    setOpportunityId("");
    setAssignedTo(bootstrap.currentUser.id);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(task: CrmTask) {
    setEditing(task);
    setTitle(task.title);
    setDescription(task.description || "");
    setPriority(task.priority);
    setStatus(task.status);
    setStartDate(task.start_date || "");
    setDueDate(toLocalDateTimeInputValue(task.due_date));
    setCompanyId(task.company_id || "");
    setContactId(task.contact_id || "");
    setOpportunityId(task.opportunity_id || "");
    setAssignedTo(task.assigned_to || bootstrap.currentUser.id);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        priority,
        status,
        start_date: startDate || null,
        due_date: dueDate ? new Date(dueDate).toISOString() : null,
        company_id: companyId || null,
        contact_id: contactId || null,
        opportunity_id: opportunityId || null,
        assigned_to: assignedTo || bootstrap.currentUser.id,
      };
      const url = editing ? `/api/crm/tasks/${editing.id}` : "/api/crm/tasks";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "No fue posible guardar la tarea.");
        return;
      }
      setModalOpen(false);
      await loadTasks();
      onAlertsChanged?.();
    } catch {
      setFormError("Error de conexión al guardar la tarea.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleComplete(task: CrmTask) {
    const nextStatus: CrmTaskStatus =
      task.status === "completada" ? "pendiente" : "completada";
    const res = await fetch(`/api/crm/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      await loadTasks();
      onAlertsChanged?.();
    }
  }

  async function updateStatus(task: CrmTask, nextStatus: CrmTaskStatus) {
    const res = await fetch(`/api/crm/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      await loadTasks();
      onAlertsChanged?.();
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("¿Desea eliminar esta tarea permanentemente?")) return;
    const res = await fetch(`/api/crm/tasks/${id}`, { method: "DELETE" });
    if (res.ok) {
      await loadTasks();
      onAlertsChanged?.();
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-medium text-slate-500">Pendientes</p>
          <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
            {counters.pending}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-medium text-slate-500">En progreso</p>
          <p className="mt-1 text-2xl font-bold text-[#159F91]">
            {counters.inProgress}
          </p>
        </div>
        <div className="rounded-xl border border-red-200/80 bg-red-50/40 p-3.5 shadow-sm">
          <p className="flex items-center gap-1 text-[11px] font-medium text-red-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            Vencidas
          </p>
          <p className="mt-1 text-2xl font-bold text-red-600">
            {counters.overdue}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-medium text-slate-500">Completadas</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">
            {counters.completed}
          </p>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar tarea..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todos los estados</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todas las prioridades</option>
            <option value="urgente">Urgente</option>
            <option value="alta">Alta</option>
            <option value="media">Media</option>
            <option value="baja">Baja</option>
          </select>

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

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
              className="h-3.5 w-3.5 accent-red-600"
            />
            Solo vencidas
          </label>
        </div>

        <Button
          size="sm"
          onClick={openCreateModal}
          className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Nueva tarea
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Lista de tareas */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center">
            <CheckSquare className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              No hay tareas que coincidan con los filtros
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3.5 py-2.5">Tarea</th>
                  <th className="px-3 py-2.5">Empresa / Relación</th>
                  <th className="px-3 py-2.5">Prioridad</th>
                  <th className="px-3 py-2.5">Vencimiento</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-3 py-2.5">Responsable</th>
                  <th className="px-3 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((task) => {
                  const isOverdue =
                    (task.status === "pendiente" ||
                      task.status === "en_progreso") &&
                    Boolean(task.due_date && task.due_date < nowIso);
                  const owner = task.assigned_to
                    ? userMap.get(task.assigned_to)
                    : null;

                  return (
                    <tr
                      key={task.id}
                      className={`transition-colors hover:bg-slate-50/80 ${
                        isOverdue ? "bg-red-50/35" : ""
                      }`}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => toggleComplete(task)}
                            className="mt-0.5 text-slate-400 hover:text-[#159F91]"
                            title={
                              task.status === "completada"
                                ? "Marcar pendiente"
                                : "Completar tarea"
                            }
                          >
                            {task.status === "completada" ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>
                          <div>
                            <p
                              className={`font-medium ${
                                task.status === "completada"
                                  ? "text-slate-400 line-through"
                                  : "text-[#0D1B2A]"
                              }`}
                            >
                              {task.title}
                            </p>
                            {task.description && (
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                                {task.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-0.5">
                          {task.company_id && task.company_name ? (
                            <button
                              type="button"
                              onClick={() => onOpenCompany360(task.company_id!)}
                              className="inline-flex items-center gap-1 font-medium text-[#159F91] hover:underline"
                            >
                              <Building2 className="h-3 w-3" />
                              {task.company_name}
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                          {task.opportunity_title && (
                            <p className="text-[10px] text-slate-500">
                              {task.opportunity_title}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant="outline"
                          className={`text-[10px] capitalize ${PRIORITY_STYLES[task.priority]}`}
                        >
                          {task.priority}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={
                            isOverdue
                              ? "font-semibold text-red-600"
                              : "text-slate-700"
                          }
                        >
                          {formatSantiagoDateTime(task.due_date)}
                        </span>
                        {isOverdue && (
                          <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-red-700">
                            Vencida
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <select
                          value={task.status}
                          onChange={(e) =>
                            updateStatus(task, e.target.value as CrmTaskStatus)
                          }
                          className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                        >
                          {Object.entries(STATUS_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        {owner ? (
                          <div>
                            <p className="font-medium text-slate-700">
                              {owner.full_name}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {owner.email}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Sin asignar</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(task)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-[#0D1B2A]"
                          title="Editar tarea"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(task.id)}
                          className="ml-1 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Eliminar tarea"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Crear / Editar Tarea */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0D1B2A]">
              {editing ? "Editar tarea comercial" : "Nueva tarea"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-3 text-xs">
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                {formError}
              </div>
            )}

            <div>
              <Label className="text-xs">Título *</Label>
              <Input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: Enviar borrador de contrato anual"
                className="mt-1 h-8 text-xs"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="text-xs">Prioridad</Label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as CrmPriority)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="baja">Baja</option>
                  <option value="media">Media</option>
                  <option value="alta">Alta</option>
                  <option value="urgente">Urgente</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Estado</Label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CrmTaskStatus)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  {Object.entries(STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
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

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs">Fecha inicio</Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Fecha y hora de vencimiento</Label>
                <Input
                  type="datetime-local"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="text-xs">Empresa</Label>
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

            <div>
              <Label className="text-xs">Descripción</Label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Instrucciones o notas de seguimiento..."
                className="mt-1 text-xs"
              />
            </div>

            <DialogFooter className="pt-2">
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
                {editing ? "Guardar cambios" : "Crear tarea"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
