"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Building2,
  Clock,
  Loader2,
  Plus,
  Search,
  Trash2,
  User,
} from "lucide-react";
import type {
  CrmActivity,
  CrmBootstrapData,
  CrmCompany,
  CrmContact,
  CrmOpportunity,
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

interface ActivitiesViewProps {
  bootstrap: CrmBootstrapData;
  onOpenCompany360: (companyId: string) => void;
}

export function ActivitiesView({
  bootstrap,
  onOpenCompany360,
}: ActivitiesViewProps) {
  const [items, setItems] = useState<CrmActivity[]>([]);
  const [companies, setCompanies] = useState<CrmCompany[]>([]);
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [opportunities, setOpportunities] = useState<CrmOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [companyFilter, setCompanyFilter] = useState("ALL");

  // Modal nueva actividad
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [typeCode, setTypeCode] = useState(
    bootstrap.activityTypes[0]?.code || "llamada"
  );
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [activityDate, setActivityDate] = useState(() =>
    toLocalDateTimeInputValue(new Date().toISOString())
  );
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [outcome, setOutcome] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [contactId, setContactId] = useState("");
  const [opportunityId, setOpportunityId] = useState("");
  const [assignedTo, setAssignedTo] = useState(bootstrap.currentUser.id);

  const userMap = useMemo(
    () => new Map(bootstrap.users.map((u) => [u.id, u])),
    [bootstrap.users]
  );

  const typeMap = useMemo(
    () => new Map(bootstrap.activityTypes.map((t) => [t.code, t])),
    [bootstrap.activityTypes]
  );

  const loadActivities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (typeFilter !== "ALL") params.set("type", typeFilter);
      if (ownerFilter !== "ALL") params.set("owner_id", ownerFilter);
      if (companyFilter !== "ALL") params.set("company_id", companyFilter);
      if (q.trim()) params.set("q", q.trim());

      const res = await fetch(`/api/crm/activities?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No fue posible cargar las actividades.");
        return;
      }
      setItems(json.items ?? []);
    } catch {
      setError("Error de red al consultar actividades.");
    } finally {
      setLoading(false);
    }
  }, [companyFilter, ownerFilter, q, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(loadActivities, 200);
    return () => window.clearTimeout(timer);
  }, [loadActivities]);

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

  function openCreate() {
    setTypeCode(bootstrap.activityTypes[0]?.code || "llamada");
    setSubject("");
    setDescription("");
    setActivityDate(toLocalDateTimeInputValue(new Date().toISOString()));
    setDurationMinutes("30");
    setOutcome("");
    setNextAction("");
    setCompanyId("");
    setContactId("");
    setOpportunityId("");
    setAssignedTo(bootstrap.currentUser.id);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const selectedType = typeMap.get(typeCode);
      const res = await fetch("/api/crm/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activity_type_id: selectedType?.id || null,
          activity_type_code: typeCode,
          subject: subject.trim(),
          description: description.trim(),
          activity_date: activityDate
            ? new Date(activityDate).toISOString()
            : new Date().toISOString(),
          duration_minutes: durationMinutes ? Number(durationMinutes) : null,
          outcome: outcome.trim(),
          next_action: nextAction.trim(),
          company_id: companyId || null,
          contact_id: contactId || null,
          opportunity_id: opportunityId || null,
          assigned_to: assignedTo || bootstrap.currentUser.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "No fue posible registrar la actividad.");
        return;
      }
      setModalOpen(false);
      await loadActivities();
    } catch {
      setFormError("Error de conexión al guardar la actividad.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("¿Eliminar esta actividad del historial?")) return;
    const res = await fetch(`/api/crm/activities?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadActivities();
    }
  }

  return (
    <div className="space-y-4">
      {/* Barra de filtros */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar asunto, detalle o resultado..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todos los tipos</option>
            {bootstrap.activityTypes.map((t) => (
              <option key={t.id} value={t.code}>
                {t.name}
              </option>
            ))}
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

          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="h-8 max-w-[200px] rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todas las empresas</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legal_name}
              </option>
            ))}
          </select>
        </div>

        <Button
          size="sm"
          onClick={openCreate}
          className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Registrar actividad
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Timeline cronológico */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center">
            <Activity className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              No hay actividades registradas con estos filtros
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Registra llamadas, reuniones, correos, visitas o seguimiento
              comercial para mantener el historial actualizado.
            </p>
          </div>
        ) : (
          <div className="relative space-y-4 before:absolute before:left-[15px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
            {items.map((act) => {
              const tMeta = typeMap.get(act.activity_type_code);
              const owner = act.assigned_to
                ? userMap.get(act.assigned_to)
                : null;
              return (
                <div key={act.id} className="relative pl-10">
                  <span
                    className="absolute left-2 top-2.5 h-3.5 w-3.5 rounded-full border-2 border-white shadow-sm"
                    style={{ backgroundColor: tMeta?.color || "#159F91" }}
                  />
                  <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 transition-colors hover:bg-white">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-semibold"
                            style={{
                              borderColor: `${tMeta?.color || "#159F91"}50`,
                              color: tMeta?.color || "#159F91",
                            }}
                          >
                            {tMeta?.name || act.activity_type_code}
                          </Badge>
                          <h4 className="text-xs font-semibold text-[#0D1B2A]">
                            {act.subject}
                          </h4>
                          {act.duration_minutes ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <Clock className="h-3 w-3" />
                              {act.duration_minutes} min
                            </span>
                          ) : null}
                        </div>

                        {act.description && (
                          <p className="mt-1.5 whitespace-pre-line text-xs text-slate-600">
                            {act.description}
                          </p>
                        )}

                        {(act.outcome || act.next_action) && (
                          <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
                            {act.outcome && (
                              <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-800">
                                <strong>Resultado:</strong> {act.outcome}
                              </span>
                            )}
                            {act.next_action && (
                              <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-900">
                                <strong>Próxima acción:</strong>{" "}
                                {act.next_action}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span>{formatSantiagoDateTime(act.activity_date)}</span>
                          {act.company_id && act.company_name && (
                            <button
                              type="button"
                              onClick={() => onOpenCompany360(act.company_id!)}
                              className="inline-flex items-center gap-1 font-medium text-[#159F91] hover:underline"
                            >
                              <Building2 className="h-3 w-3" />
                              {act.company_name}
                            </button>
                          )}
                          {act.contact_name && (
                            <span>Contacto: {act.contact_name}</span>
                          )}
                          {act.opportunity_title && (
                            <span>Oportunidad: {act.opportunity_title}</span>
                          )}
                          {owner && (
                            <span className="inline-flex items-center gap-1">
                              <User className="h-3 w-3" />
                              {owner.full_name}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDelete(act.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Eliminar actividad"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal registrar actividad */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0D1B2A]">
              Registrar actividad comercial
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-3 text-xs">
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                {formError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="text-xs">Tipo de actividad</Label>
                <select
                  value={typeCode}
                  onChange={(e) => setTypeCode(e.target.value)}
                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  {bootstrap.activityTypes.map((t) => (
                    <option key={t.id} value={t.code}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Asunto *</Label>
                <Input
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ej: Llamada de seguimiento propuesta contable"
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="text-xs">Fecha y hora</Label>
                <Input
                  type="datetime-local"
                  value={activityDate}
                  onChange={(e) => setActivityDate(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Duración (min)</Label>
                <Input
                  type="number"
                  min={0}
                  max={1440}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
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
              <Label className="text-xs">Detalle de la interacción</Label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Resumen de lo conversado o acordado..."
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs">Resultado obtenido</Label>
                <Input
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  placeholder="Ej: Cliente solicita cotización revisada"
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">Próxima acción</Label>
                <Input
                  value={nextAction}
                  onChange={(e) => setNextAction(e.target.value)}
                  placeholder="Ej: Enviar propuesta antes del viernes"
                  className="mt-1 h-8 text-xs"
                />
              </div>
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
                Guardar actividad
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
