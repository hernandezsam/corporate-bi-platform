"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  GripVertical,
  Kanban,
  Loader2,
  Pencil,
  Plus,
  Search,
  Table2,
  Trophy,
  XCircle,
} from "lucide-react";
import type {
  CrmBootstrapData,
  CrmCompany,
  CrmContact,
  CrmCurrency,
  CrmOpportunity,
  CrmPipelineStage,
} from "@/types/crm";
import {
  convertToClp,
  formatCrmMoney,
  formatSantiagoDate,
  formatSantiagoDateTime,
} from "@/lib/crm/datetime";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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

interface OpportunitiesViewProps {
  bootstrap: CrmBootstrapData;
  onOpenCompany360: (companyId: string) => void;
}

const EMPTY_OPP = {
  title: "",
  company_id: "",
  contact_id: "",
  product_id: "",
  service_name: "",
  description: "",
  estimated_value: 0,
  currency: "CLP" as CrmCurrency,
  probability: 15,
  stage_id: "",
  expected_close_date: "",
  source_id: "",
  competitor: "",
  loss_reason: "",
  notes: "",
  assigned_to: "",
};

export function OpportunitiesView({
  bootstrap,
  onOpenCompany360,
}: OpportunitiesViewProps) {
  const [items, setItems] = useState<CrmOpportunity[]>([]);
  const [companies, setCompanies] = useState<CrmCompany[]>([]);
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const [search, setSearch] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_OPP);
  const [saving, setSaving] = useState(false);

  const [lossPrompt, setLossPrompt] = useState<{
    oppId: string;
    stageId: string;
    reason: string;
  } | null>(null);

  const [detailOpp, setDetailOpp] = useState<{
    opportunity: CrmOpportunity;
    stageHistory: Array<{ id: string; from_stage_id: string | null; to_stage_id: string; changed_at: string; changed_by: string | null }>;
    activities: Array<{ id: string; subject: string; activity_type_code: string; activity_date: string }>;
  } | null>(null);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const activeStages = useMemo(
    () =>
      bootstrap.stages
        .filter((s) => s.active)
        .sort((a, b) => a.sort_order - b.sort_order),
    [bootstrap.stages]
  );

  const lossReasons = bootstrap.catalogs.filter(
    (c) => c.catalog_type === "loss_reason" && c.active
  );
  const ufRate = Number(bootstrap.settings.uf_reference_clp || "38500") || 38500;
  const usdRate = Number(bootstrap.settings.usd_reference_clp || "960") || 960;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ owner_id: ownerFilter });
      if (search.trim()) params.set("q", search.trim());
      const [resO, resC, resCt] = await Promise.all([
        fetch(`/api/crm/opportunities?${params.toString()}`),
        fetch("/api/crm/companies?pageSize=100"),
        fetch("/api/crm/contacts?pageSize=100"),
      ]);
      if (resO.ok) setItems((await resO.json()).items ?? []);
      if (resC.ok) setCompanies((await resC.json()).items ?? []);
      if (resCt.ok) setContacts((await resCt.json()).items ?? []);
    } finally {
      setLoading(false);
    }
  }, [search, ownerFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const userName = (id: string | null) =>
    bootstrap.users.find((u) => u.id === id)?.full_name || "Sin asignar";
  const stageName = (id: string | null) =>
    bootstrap.stages.find((s) => s.id === id)?.name || "—";

  function openCreate(stageId?: string) {
    const st =
      activeStages.find((s) => s.id === stageId) || activeStages[0];
    setEditingId(null);
    setForm({
      ...EMPTY_OPP,
      stage_id: st?.id || "",
      probability: st?.default_probability ?? 15,
      currency: (bootstrap.settings.default_currency as CrmCurrency) || "CLP",
      assigned_to: bootstrap.currentUser.id,
    });
    setDialogOpen(true);
  }

  function openEdit(opp: CrmOpportunity) {
    setEditingId(opp.id);
    setForm({
      title: opp.title,
      company_id: opp.company_id || "",
      contact_id: opp.contact_id || "",
      product_id: opp.product_id || "",
      service_name: opp.service_name || "",
      description: opp.description || "",
      estimated_value: Number(opp.estimated_value || 0),
      currency: opp.currency,
      probability: opp.probability,
      stage_id: opp.stage_id,
      expected_close_date: opp.expected_close_date || "",
      source_id: opp.source_id || "",
      competitor: opp.competitor || "",
      loss_reason: opp.loss_reason || "",
      notes: opp.notes || "",
      assigned_to: opp.assigned_to || bootstrap.currentUser.id,
    });
    setDialogOpen(true);
  }

  async function openDetail(id: string) {
    const res = await fetch(`/api/crm/opportunities/${id}`);
    if (res.ok) setDetailOpp(await res.json());
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const url = editingId
        ? `/api/crm/opportunities/${editingId}`
        : "/api/crm/opportunities";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          company_id: form.company_id || null,
          contact_id: form.contact_id || null,
          product_id: form.product_id || null,
          source_id: form.source_id || null,
          expected_close_date: form.expected_close_date || null,
          assigned_to: form.assigned_to || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Error al guardar." });
        return;
      }
      setDialogOpen(false);
      setFeedback({ type: "success", text: "Oportunidad guardada correctamente." });
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function moveStage(
    oppId: string,
    targetStage: CrmPipelineStage,
    lossReason?: string
  ) {
    if (targetStage.is_lost && lossReason === undefined) {
      setLossPrompt({
        oppId,
        stageId: targetStage.id,
        reason: lossReasons[0]?.label || "Precio / Presupuesto",
      });
      return;
    }

    const previous = items;
    setItems((prev) =>
      prev.map((o) =>
        o.id === oppId
          ? {
              ...o,
              stage_id: targetStage.id,
              probability: targetStage.default_probability,
              weighted_value:
                Math.round(
                  ((o.estimated_value * targetStage.default_probability) / 100) *
                    100
                ) / 100,
            }
          : o
      )
    );

    const res = await fetch(`/api/crm/opportunities/${oppId}/stage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stage_id: targetStage.id,
        probability: targetStage.default_probability,
        loss_reason: lossReason,
      }),
    });

    if (!res.ok) {
      setItems(previous);
      setFeedback({ type: "error", text: "No fue posible cambiar la etapa." });
      return;
    }

    setFeedback({
      type: "success",
      text: targetStage.is_won
        ? "¡Oportunidad marcada como GANADA y cliente actualizado!"
        : `Etapa actualizada a "${targetStage.name}".`,
    });
    await loadData();
  }

  const weightedPreview = Math.round(
    (Number(form.estimated_value || 0) * Number(form.probability || 0)) / 100
  );

  const wonStage = activeStages.find((s) => s.is_won);
  const lostStage = activeStages.find((s) => s.is_lost);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#0D1B2A]">
            Pipeline de Oportunidades
          </h3>
          <p className="text-xs text-slate-500">
            Arrastre tarjetas entre etapas para actualizar probabilidades,
            valor ponderado y auditoría de cierres.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("kanban")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium",
                viewMode === "kanban"
                  ? "bg-[#0D1B2A] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              )}
            >
              <Kanban className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium",
                viewMode === "table"
                  ? "bg-[#0D1B2A] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              Tabla
            </button>
          </div>
          <Button size="sm" onClick={() => openCreate()}>
            <Plus className="h-4 w-4" />
            Nueva oportunidad
          </Button>
        </div>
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

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar oportunidad o servicio..."
            className="pl-8 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="w-52 text-xs">
            <SelectValue placeholder="Responsable" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos los responsables</SelectItem>
            {bootstrap.users.map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
        </div>
      ) : viewMode === "kanban" ? (
        /* TABLERO KANBAN DRAG & DROP */
        <div className="flex gap-3 overflow-x-auto pb-4">
          {activeStages.map((stage) => {
            const stageOpps = items.filter((o) => o.stage_id === stage.id);
            const colTotalClp = stageOpps.reduce(
              (acc, o) =>
                acc + convertToClp(o.estimated_value, o.currency, ufRate, usdRate),
              0
            );
            const colWeightedClp = stageOpps.reduce(
              (acc, o) =>
                acc + convertToClp(o.weighted_value, o.currency, ufRate, usdRate),
              0
            );

            return (
              <div
                key={stage.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverStageId(stage.id);
                }}
                onDragLeave={() => setDragOverStageId(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStageId(null);
                  const oppId = e.dataTransfer.getData("text/plain") || draggedId;
                  if (oppId) {
                    const current = items.find((o) => o.id === oppId);
                    if (current && current.stage_id !== stage.id) {
                      void moveStage(oppId, stage);
                    }
                  }
                  setDraggedId(null);
                }}
                className={cn(
                  "flex w-72 shrink-0 flex-col rounded-xl border bg-slate-100/70 transition-colors",
                  dragOverStageId === stage.id
                    ? "border-[#159F91] bg-[#EBF7F5]/60"
                    : "border-slate-200"
                )}
              >
                {/* Header columna */}
                <div
                  className="rounded-t-xl border-b border-slate-200 bg-white p-3"
                  style={{ borderTop: `3px solid ${stage.color}` }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-bold text-[#0D1B2A]">
                      {stage.name}
                    </p>
                    <Badge variant="secondary" className="text-[10px]">
                      {stageOpps.length}
                    </Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{formatCrmMoney(colTotalClp, "CLP")}</span>
                    <span className="text-[10px] text-[#0F7E73]">
                      Pond: {formatCrmMoney(colWeightedClp, "CLP")}
                    </span>
                  </div>
                </div>

                {/* Tarjetas */}
                <div className="flex-1 space-y-2 p-2 min-h-[260px]">
                  {stageOpps.map((opp) => (
                    <div
                      key={opp.id}
                      draggable
                      onDragStart={(e) => {
                        setDraggedId(opp.id);
                        e.dataTransfer.setData("text/plain", opp.id);
                      }}
                      className="cursor-grab rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md active:cursor-grabbing"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetail(opp.id)}
                          className="text-left text-xs font-semibold text-[#0D1B2A] hover:text-[#159F91]"
                        >
                          {opp.title}
                        </button>
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                      </div>

                      {opp.company_name && opp.company_id && (
                        <button
                          type="button"
                          onClick={() => onOpenCompany360(opp.company_id!)}
                          className="mt-0.5 block truncate text-[11px] font-medium text-[#159F91] hover:underline"
                        >
                          {opp.company_name}
                        </button>
                      )}

                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-900">
                          {formatCrmMoney(opp.estimated_value, opp.currency)}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {opp.probability}%
                        </Badge>
                      </div>

                      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-400">
                        <span className="truncate">{userName(opp.assigned_to)}</span>
                        <span>{formatSantiagoDate(opp.expected_close_date)}</span>
                      </div>

                      <div className="mt-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(opp)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Editar"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        {!stage.is_won && wonStage && (
                          <button
                            type="button"
                            onClick={() => moveStage(opp.id, wonStage)}
                            className="rounded p-1 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600"
                            title="Marcar Ganada"
                          >
                            <Trophy className="h-3 w-3" />
                          </button>
                        )}
                        {!stage.is_lost && lostStage && (
                          <button
                            type="button"
                            onClick={() => moveStage(opp.id, lostStage)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title="Marcar Perdida"
                          >
                            <XCircle className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {!stage.is_won && !stage.is_lost && (
                    <button
                      type="button"
                      onClick={() => openCreate(stage.id)}
                      className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 py-2 text-[11px] font-medium text-slate-500 hover:border-[#159F91] hover:text-[#0F7E73]"
                    >
                      <Plus className="h-3 w-3" />
                      Agregar aquí
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VISTA TABLA */
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Oportunidad</TableHead>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Etapa</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead>Ponderado</TableHead>
                  <TableHead>Cierre est.</TableHead>
                  <TableHead>Responsable</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((opp) => (
                  <TableRow key={opp.id}>
                    <TableCell className="font-medium text-[#0D1B2A]">
                      <button type="button" onClick={() => openDetail(opp.id)} className="hover:text-[#159F91]">
                        {opp.title}
                      </button>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">{opp.company_name || "—"}</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{stageName(opp.stage_id)}</Badge></TableCell>
                    <TableCell className="text-xs font-semibold">{formatCrmMoney(opp.estimated_value, opp.currency)}</TableCell>
                    <TableCell className="text-xs text-[#0F7E73]">{formatCrmMoney(opp.weighted_value, opp.currency)} ({opp.probability}%)</TableCell>
                    <TableCell className="text-xs text-slate-500">{formatSantiagoDate(opp.expected_close_date)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{userName(opp.assigned_to)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(opp)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Modal Crear / Editar Oportunidad */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Editar oportunidad" : "Nueva oportunidad comercial"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Nombre de la oportunidad *</Label>
              <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Empresa</Label>
                <Select value={form.company_id || "NONE"} onValueChange={(v) => setForm({ ...form, company_id: v === "NONE" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="Seleccione empresa" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Sin empresa</SelectItem>
                    {companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.legal_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Contacto principal</Label>
                <Select value={form.contact_id || "NONE"} onValueChange={(v) => setForm({ ...form, contact_id: v === "NONE" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="Seleccione contacto" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Sin contacto</SelectItem>
                    {contacts
                      .filter((ct) => !form.company_id || ct.company_id === form.company_id)
                      .map((ct) => (
                        <SelectItem key={ct.id} value={ct.id}>
                          {ct.first_name} {ct.last_name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Producto / Servicio</Label>
                <Select
                  value={form.product_id || "NONE"}
                  onValueChange={(v) => {
                    const prod = bootstrap.products.find((p) => p.id === v);
                    setForm({
                      ...form,
                      product_id: v === "NONE" ? "" : v,
                      service_name: prod?.name || form.service_name,
                    });
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Seleccione servicio" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Personalizado</SelectItem>
                    {bootstrap.products.filter((p) => p.active).map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Etapa *</Label>
                <Select
                  value={form.stage_id}
                  onValueChange={(v) => {
                    const st = activeStages.find((s) => s.id === v);
                    setForm({
                      ...form,
                      stage_id: v,
                      probability: st?.default_probability ?? form.probability,
                    });
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {activeStages.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name} ({s.default_probability}%)</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/50 p-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Valor estimado</Label>
                <Input type="number" min={0} value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: Number(e.target.value) || 0 })} className="bg-white" />
              </div>
              <div className="space-y-1">
                <Label>Moneda</Label>
                <Select value={form.currency} onValueChange={(v) => setForm({ ...form, currency: v as CrmCurrency })}>
                  <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CLP">CLP ($)</SelectItem>
                    <SelectItem value="UF">UF</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Probabilidad (%)</Label>
                <Input type="number" min={0} max={100} value={form.probability} onChange={(e) => setForm({ ...form, probability: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} className="bg-white" />
              </div>
              <div className="flex flex-col justify-end">
                <span className="text-[10px] font-medium uppercase text-slate-500">Valor ponderado</span>
                <span className="text-sm font-bold text-[#0F7E73]">
                  {formatCrmMoney(weightedPreview, form.currency)}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Fecha estimada cierre</Label>
                <Input type="date" value={form.expected_close_date} onChange={(e) => setForm({ ...form, expected_close_date: e.target.value })} />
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
              <div className="space-y-1">
                <Label>Competidor (opcional)</Label>
                <Input value={form.competitor} onChange={(e) => setForm({ ...form, competitor: e.target.value })} />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Descripción / Observaciones</Label>
              <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar oportunidad
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Motivo de Pérdida */}
      <Dialog open={Boolean(lossPrompt)} onOpenChange={(v) => !v && setLossPrompt(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar motivo de pérdida</DialogTitle>
          </DialogHeader>
          {lossPrompt && (
            <div className="space-y-3 text-xs">
              <Label>Seleccione el motivo principal</Label>
              <Select
                value={lossPrompt.reason}
                onValueChange={(v) => setLossPrompt({ ...lossPrompt, reason: v })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {lossReasons.map((r) => (
                    <SelectItem key={r.id} value={r.label}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <DialogFooter>
                <Button variant="outline" onClick={() => setLossPrompt(null)}>Cancelar</Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    const st = activeStages.find((s) => s.id === lossPrompt.stageId);
                    if (st) void moveStage(lossPrompt.oppId, st, lossPrompt.reason);
                    setLossPrompt(null);
                  }}
                >
                  Confirmar pérdida
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Detalle e Historial de Etapa */}
      <Dialog open={Boolean(detailOpp)} onOpenChange={(v) => !v && setDetailOpp(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          {detailOpp && (
            <>
              <DialogHeader>
                <DialogTitle>{detailOpp.opportunity.title}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 text-xs">
                <div className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
                  <p><strong>Valor:</strong> {formatCrmMoney(detailOpp.opportunity.estimated_value, detailOpp.opportunity.currency)}</p>
                  <p><strong>Probabilidad:</strong> {detailOpp.opportunity.probability}%</p>
                  <p><strong>Ponderado:</strong> {formatCrmMoney(detailOpp.opportunity.weighted_value, detailOpp.opportunity.currency)}</p>
                </div>
                <div>
                  <p className="mb-1.5 font-semibold text-slate-900">Historial de Etapas</p>
                  <div className="space-y-1.5">
                    {detailOpp.stageHistory.map((h) => (
                      <div key={h.id} className="flex justify-between rounded border border-slate-100 p-2">
                        <span>
                          {h.from_stage_id ? `${stageName(h.from_stage_id)} → ` : "Inicio: "}
                          <strong>{stageName(h.to_stage_id)}</strong>
                        </span>
                        <span className="text-slate-400">
                          {userName(h.changed_by)} · {formatSantiagoDateTime(h.changed_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
