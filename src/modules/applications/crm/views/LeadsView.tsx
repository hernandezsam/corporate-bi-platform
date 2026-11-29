"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Archive,
  ArrowRightCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import type { CrmBootstrapData, CrmCurrency, CrmLead, CrmPriority } from "@/types/crm";
import { formatChileanRut, isValidChileanRut } from "@/lib/crm/rut";
import { formatSantiagoDate } from "@/lib/crm/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface LeadsViewProps {
  bootstrap: CrmBootstrapData;
  onOpenCompany360: (companyId: string) => void;
}

const EMPTY_LEAD = {
  lead_name: "",
  company_name: "",
  rut: "",
  contact_name: "",
  email: "",
  phone: "",
  source_id: "",
  service_interest: "",
  status: "nuevo",
  interest_level: "medio" as "bajo" | "medio" | "alto",
  priority: "media" as CrmPriority,
  next_action: "",
  notes: "",
  assigned_to: "",
};

export function LeadsView({ bootstrap, onOpenCompany360 }: LeadsViewProps) {
  const [items, setItems] = useState<CrmLead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_LEAD);
  const [saving, setSaving] = useState(false);

  // Conversión de prospecto
  const [convertingLead, setConvertingLead] = useState<CrmLead | null>(null);
  const [convertForm, setConvertForm] = useState({
    create_opportunity: true,
    opportunity_title: "",
    estimated_value: 0,
    currency: "CLP" as CrmCurrency,
    stage_id: "",
    expected_close_date: "",
  });
  const [converting, setConverting] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        owner_id: ownerFilter,
        source_id: sourceFilter,
        pageSize: "50",
      });
      if (search.trim()) params.set("q", search.trim());
      const res = await fetch(`/api/crm/leads?${params.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setItems(d.items ?? []);
        setTotal(d.total ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, ownerFilter, sourceFilter]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const leadStatuses = bootstrap.catalogs.filter(
    (c) => c.catalog_type === "lead_status" && c.active
  );
  const openStages = bootstrap.stages.filter(
    (s) => s.active && !s.is_won && !s.is_lost
  );
  const userName = (id: string | null) =>
    bootstrap.users.find((u) => u.id === id)?.full_name || "Sin asignar";
  const sourceName = (id: string | null) =>
    bootstrap.sources.find((s) => s.id === id)?.name || "—";

  function openCreate() {
    setEditingId(null);
    setForm({ ...EMPTY_LEAD, assigned_to: bootstrap.currentUser.id });
    setDialogOpen(true);
  }

  function openEdit(l: CrmLead) {
    setEditingId(l.id);
    setForm({
      lead_name: l.lead_name,
      company_name: l.company_name || "",
      rut: l.rut || "",
      contact_name: l.contact_name || "",
      email: l.email || "",
      phone: l.phone || "",
      source_id: l.source_id || "",
      service_interest: l.service_interest || "",
      status: l.status,
      interest_level: l.interest_level,
      priority: l.priority,
      next_action: l.next_action || "",
      notes: l.notes || "",
      assigned_to: l.assigned_to || bootstrap.currentUser.id,
    });
    setDialogOpen(true);
  }

  function openConvert(l: CrmLead) {
    setConvertingLead(l);
    setConvertForm({
      create_opportunity: true,
      opportunity_title: `${l.service_interest || "Propuesta comercial"} - ${l.company_name || l.lead_name}`,
      estimated_value: 0,
      currency: (bootstrap.settings.default_currency as CrmCurrency) || "CLP",
      stage_id: openStages[0]?.id || "",
      expected_close_date: "",
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (form.rut.trim() && !isValidChileanRut(form.rut)) {
      setFeedback({ type: "error", text: "RUT chileno inválido." });
      return;
    }
    setSaving(true);
    try {
      const url = editingId ? `/api/crm/leads/${editingId}` : "/api/crm/leads";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          rut: form.rut.trim() ? formatChileanRut(form.rut) : null,
          source_id: form.source_id || null,
          assigned_to: form.assigned_to || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "No se pudo guardar el prospecto." });
        return;
      }
      setDialogOpen(false);
      setFeedback({ type: "success", text: "Prospecto guardado correctamente." });
      await loadLeads();
    } finally {
      setSaving(false);
    }
  }

  async function handleConvert(e: React.FormEvent) {
    e.preventDefault();
    if (!convertingLead) return;
    setConverting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/crm/leads/${convertingLead.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...convertForm,
          stage_id: convertForm.stage_id || null,
          expected_close_date: convertForm.expected_close_date || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "No fue posible convertir el prospecto." });
        return;
      }
      setConvertingLead(null);
      setFeedback({
        type: "success",
        text: `Prospecto convertido con éxito.${data.company_reused ? " Se vinculó a la empresa existente sin duplicar." : ""}`,
      });
      await loadLeads();
    } finally {
      setConverting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#0D1B2A]">
            Prospectos (Leads)
          </h3>
          <p className="text-xs text-slate-500">
            Califique prospectos y conviértalos en Empresa, Contacto y
            Oportunidad sin generar duplicados.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Nuevo prospecto
        </Button>
      </div>

      {feedback && (
        <Alert variant={feedback.type === "success" ? "success" : "destructive"}>
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </Alert>
      )}

      <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar prospecto, empresa..."
            className="pl-8 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="text-xs"><SelectValue placeholder="Estado" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos los estados</SelectItem>
            {leadStatuses.map((s) => (
              <SelectItem key={s.id} value={s.code}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger className="text-xs"><SelectValue placeholder="Origen" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos los orígenes</SelectItem>
            {bootstrap.sources.map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="text-xs"><SelectValue placeholder="Responsable" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos los responsables</SelectItem>
            {bootstrap.users.map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Prospecto / Empresa</TableHead>
                <TableHead>Origen</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Prioridad / Interés</TableHead>
                <TableHead>Responsable</TableHead>
                <TableHead>Ingreso</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#159F91]" />
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-xs text-slate-500">
                    Sin prospectos registrados ({total}).
                  </TableCell>
                </TableRow>
              ) : (
                items.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <p className="font-semibold text-[#0D1B2A]">{l.lead_name}</p>
                      <p className="text-[11px] text-slate-500">
                        {l.company_name || "—"} {l.email ? `· ${l.email}` : ""}
                      </p>
                      {l.next_action && (
                        <p className="text-[10px] text-[#0F7E73]">
                          Próx. acción: {l.next_action}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {sourceName(l.source_id)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          l.status === "convertido"
                            ? "success"
                            : l.status === "calificado"
                              ? "info"
                              : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {leadStatuses.find((s) => s.code === l.status)?.label || l.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Badge
                          variant={
                            l.priority === "urgente"
                              ? "destructive"
                              : l.priority === "alta"
                                ? "amber"
                                : "outline"
                          }
                          className="text-[10px]"
                        >
                          {l.priority}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {l.interest_level}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {userName(l.assigned_to)}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {formatSantiagoDate(l.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {l.status !== "convertido" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px] border-[#159F91]/40 text-[#0F7E73] hover:bg-[#EBF7F5]"
                            onClick={() => openConvert(l)}
                          >
                            <ArrowRightCircle className="h-3.5 w-3.5" />
                            Convertir
                          </Button>
                        ) : (
                          l.converted_company_id && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[11px] text-[#159F91]"
                              onClick={() => onOpenCompany360(l.converted_company_id!)}
                            >
                              Ver Ficha 360°
                            </Button>
                          )
                        )}
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(l)}>
                          <Pencil className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={async () => {
                            if (!window.confirm(`¿Archivar el prospecto "${l.lead_name}"?`)) return;
                            await fetch(`/api/crm/leads/${l.id}`, { method: "DELETE" });
                            await loadLeads();
                          }}
                        >
                          <Archive className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Modal Crear / Editar Prospecto */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar prospecto" : "Nuevo prospecto"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nombre del prospecto *</Label>
                <Input required value={form.lead_name} onChange={(e) => setForm({ ...form, lead_name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Empresa</Label>
                <Input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>RUT (opcional)</Label>
                <Input placeholder="76.123.456-7" value={form.rut} onChange={(e) => setForm({ ...form, rut: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Persona de contacto</Label>
                <Input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Origen</Label>
                <Select value={form.source_id || "NONE"} onValueChange={(v) => setForm({ ...form, source_id: v === "NONE" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="Seleccione" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Sin origen</SelectItem>
                    {bootstrap.sources.filter((s) => s.active).map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Correo</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Teléfono</Label>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Servicio de interés</Label>
                <Input value={form.service_interest} onChange={(e) => setForm({ ...form, service_interest: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Estado</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {leadStatuses.map((s) => (
                      <SelectItem key={s.id} value={s.code}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Interés</Label>
                <Select value={form.interest_level} onValueChange={(v) => setForm({ ...form, interest_level: v as "bajo" | "medio" | "alto" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bajo">Bajo</SelectItem>
                    <SelectItem value="medio">Medio</SelectItem>
                    <SelectItem value="alto">Alto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Prioridad</Label>
                <Select value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v as CrmPriority })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="baja">Baja</SelectItem>
                    <SelectItem value="media">Media</SelectItem>
                    <SelectItem value="alta">Alta</SelectItem>
                    <SelectItem value="urgente">Urgente</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Responsable</Label>
                <Select value={form.assigned_to || bootstrap.currentUser.id} onValueChange={(v) => setForm({ ...form, assigned_to: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {bootstrap.users.map((u) => (
                      <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Próxima acción</Label>
              <Input value={form.next_action} onChange={(e) => setForm({ ...form, next_action: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Observaciones</Label>
              <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Conversión de Prospecto */}
      <Dialog open={Boolean(convertingLead)} onOpenChange={(v) => !v && setConvertingLead(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Convertir prospecto en cliente</DialogTitle>
            <DialogDescription>
              Se creará o vinculará automáticamente la Empresa y el Contacto sin
              duplicar registros existentes por RUT o correo.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConvert} className="space-y-3 text-xs">
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-3">
              <Checkbox
                checked={convertForm.create_opportunity}
                onCheckedChange={(v) =>
                  setConvertForm({ ...convertForm, create_opportunity: Boolean(v) })
                }
              />
              <span className="font-medium text-slate-900">
                Crear oportunidad comercial en el pipeline
              </span>
            </label>

            {convertForm.create_opportunity && (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3">
                <div className="space-y-1">
                  <Label>Nombre de la oportunidad *</Label>
                  <Input
                    required
                    value={convertForm.opportunity_title}
                    onChange={(e) =>
                      setConvertForm({ ...convertForm, opportunity_title: e.target.value })
                    }
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Valor estimado</Label>
                    <Input
                      type="number"
                      min={0}
                      value={convertForm.estimated_value}
                      onChange={(e) =>
                        setConvertForm({
                          ...convertForm,
                          estimated_value: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Moneda</Label>
                    <Select
                      value={convertForm.currency}
                      onValueChange={(v) =>
                        setConvertForm({ ...convertForm, currency: v as CrmCurrency })
                      }
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CLP">CLP ($)</SelectItem>
                        <SelectItem value="UF">UF</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Etapa inicial</Label>
                    <Select
                      value={convertForm.stage_id}
                      onValueChange={(v) => setConvertForm({ ...convertForm, stage_id: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {openStages.map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Fecha estimada de cierre</Label>
                    <Input
                      type="date"
                      value={convertForm.expected_close_date}
                      onChange={(e) =>
                        setConvertForm({ ...convertForm, expected_close_date: e.target.value })
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConvertingLead(null)}>Cancelar</Button>
              <Button type="submit" disabled={converting}>
                {converting && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar conversión
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
