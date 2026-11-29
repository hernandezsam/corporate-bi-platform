"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Download,
  FileText,
  Globe,
  History,
  Loader2,
  Mail,
  Paperclip,
  Phone,
  Plus,
  StickyNote,
  Target,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import type { CrmBootstrapData, CrmCompany360Data } from "@/types/crm";
import {
  formatCrmMoney,
  formatSantiagoDate,
  formatSantiagoDateTime,
} from "@/lib/crm/datetime";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface CompanyDetail360Props {
  companyId: string;
  bootstrap: CrmBootstrapData;
  onBack: () => void;
  onEditCompany: (company: CrmCompany360Data["company"]) => void;
}

export function CompanyDetail360({
  companyId,
  bootstrap,
  onBack,
  onEditCompany,
}: CompanyDetail360Props) {
  const [data, setData] = useState<CrmCompany360Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Formularios rápidos dentro de la Ficha 360°
  const [actForm, setActForm] = useState({
    activity_type_code: "llamada",
    subject: "",
    description: "",
    outcome: "",
  });
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [noteText, setNoteText] = useState("");
  const [contactQuick, setContactQuick] = useState({
    first_name: "",
    last_name: "",
    job_title: "",
    email: "",
    phone: "",
  });

  const load360 = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/crm/companies/${companyId}`);
      if (res.ok) {
        setData((await res.json()) as CrmCompany360Data);
      }
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void load360();
  }, [load360]);

  const userName = (id: string | null | undefined) =>
    bootstrap.users.find((u) => u.id === id)?.full_name || "Sin asignar";
  const stageById = (id: string) =>
    bootstrap.stages.find((s) => s.id === id);

  async function handleQuickActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!actForm.subject.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/crm/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...actForm, company_id: companyId }),
      });
      if (res.ok) {
        setActForm({
          activity_type_code: "llamada",
          subject: "",
          description: "",
          outcome: "",
        });
        await load360();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/crm/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskTitle,
          due_date: taskDue ? new Date(`${taskDue}T18:00:00`).toISOString() : null,
          company_id: companyId,
        }),
      });
      if (res.ok) {
        setTaskTitle("");
        setTaskDue("");
        await load360();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickContact(e: React.FormEvent) {
    e.preventDefault();
    if (!contactQuick.first_name.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/crm/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...contactQuick, company_id: companyId }),
      });
      if (res.ok) {
        setContactQuick({
          first_name: "",
          last_name: "",
          job_title: "",
          email: "",
          phone: "",
        });
        await load360();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteText.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/crm/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: noteText, company_id: companyId }),
      });
      if (res.ok) {
        setNoteText("");
        await load360();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadAttachment(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("company_id", companyId);
      const res = await fetch("/api/crm/attachments", {
        method: "POST",
        body: fd,
      });
      if (res.ok) await load360();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAttachment(id: string) {
    if (!window.confirm("¿Eliminar este documento adjunto?")) return;
    await fetch(`/api/crm/attachments/${id}`, { method: "DELETE" });
    await load360();
  }

  async function handleToggleTaskDone(id: string, done: boolean) {
    await fetch(`/api/crm/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: done ? "completada" : "pendiente" }),
    });
    await load360();
  }

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#159F91]" />
        Cargando Ficha 360° del cliente...
      </div>
    );
  }

  const { company, summary } = data;

  return (
    <div className="space-y-5">
      {/* Cabecera Ficha 360° */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <Button variant="outline" size="icon" onClick={onBack} className="h-8 w-8">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[#0D1B2A]">
                {company.legal_name}
              </h2>
              <Badge variant="outline" className="text-[11px]">
                {company.commercial_status}
              </Badge>
              {company.rut && (
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {company.rut}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {company.trade_name ? `${company.trade_name} · ` : ""}
              {company.industry || "Sin industria"} · Responsable:{" "}
              <strong className="text-slate-700">
                {userName(company.assigned_to)}
              </strong>
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => onEditCompany(company)}>
          Editar empresa
        </Button>
      </div>

      {/* KPIs rápidos 360° */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Pipeline Abierto
            </p>
            <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
              {formatCrmMoney(summary.openPipelineClp, "CLP")}
            </p>
            <p className="text-[11px] text-slate-500">
              {summary.opportunitiesCount} oportunidades totales
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Ventas Ganadas
            </p>
            <p className="mt-1 text-xl font-bold text-[#0F7E73]">
              {formatCrmMoney(summary.wonSalesClp, "CLP")}
            </p>
            <p className="text-[11px] text-slate-500">
              {summary.wonCount} negocios cerrados
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Última Interacción
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-800">
              {formatSantiagoDateTime(summary.lastInteractionAt)}
            </p>
            <p className="text-[11px] text-slate-500">
              {data.activities.length} actividades registradas
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase text-slate-500">
              Próximo Compromiso
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-[#B97A35]">
              {summary.nextCommitmentTitle || "Sin compromisos próximos"}
            </p>
            <p className="text-[11px] text-slate-500">
              {summary.nextCommitmentAt
                ? formatSantiagoDateTime(summary.nextCommitmentAt)
                : "Agende una reunión o tarea"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 9 Pestañas 360° */}
      <Tabs defaultValue="resumen" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-slate-100 p-1">
          <TabsTrigger value="resumen" className="text-xs">Resumen</TabsTrigger>
          <TabsTrigger value="info" className="text-xs">Información general</TabsTrigger>
          <TabsTrigger value="contactos" className="text-xs">
            Contactos ({data.contacts.length})
          </TabsTrigger>
          <TabsTrigger value="oportunidades" className="text-xs">
            Oportunidades ({data.opportunities.length})
          </TabsTrigger>
          <TabsTrigger value="actividades" className="text-xs">
            Actividades ({data.activities.length})
          </TabsTrigger>
          <TabsTrigger value="tareas" className="text-xs">
            Tareas ({data.tasks.length})
          </TabsTrigger>
          <TabsTrigger value="calendario" className="text-xs">
            Calendario ({data.events.length})
          </TabsTrigger>
          <TabsTrigger value="documentos" className="text-xs">
            Documentos ({data.attachments.length})
          </TabsTrigger>
          <TabsTrigger value="historial" className="text-xs">
            Historial ({data.history.length + data.notes.length})
          </TabsTrigger>
        </TabsList>

        {/* 1. RESUMEN */}
        <TabsContent value="resumen">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Users className="h-4 w-4 text-[#159F91]" />
                  Contactos Principales
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.contacts.length === 0 ? (
                  <p className="text-slate-500">Sin contactos registrados aún.</p>
                ) : (
                  data.contacts.slice(0, 5).map((ct) => (
                    <div
                      key={ct.id}
                      className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50/70 px-3 py-2"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {ct.first_name} {ct.last_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {ct.job_title || "Sin cargo"} {ct.email ? `· ${ct.email}` : ""}
                        </p>
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {ct.mobile_phone || ct.phone}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Target className="h-4 w-4 text-[#D99A55]" />
                  Oportunidades Activas
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.opportunities.length === 0 ? (
                  <p className="text-slate-500">Sin oportunidades vinculadas.</p>
                ) : (
                  data.opportunities.slice(0, 5).map((opp) => {
                    const st = stageById(opp.stage_id);
                    return (
                      <div
                        key={opp.id}
                        className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50/70 px-3 py-2"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{opp.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {st?.name || "Etapa"} · Prob. {opp.probability}%
                          </p>
                        </div>
                        <span className="font-semibold text-[#0D1B2A]">
                          {formatCrmMoney(opp.estimated_value, opp.currency)}
                        </span>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* 2. INFORMACIÓN GENERAL */}
        <TabsContent value="info">
          <Card>
            <CardContent className="grid gap-4 p-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div><p className="text-slate-400">Razón social</p><p className="font-medium text-slate-900">{company.legal_name}</p></div>
              <div><p className="text-slate-400">Nombre de fantasía</p><p className="font-medium text-slate-900">{company.trade_name || "—"}</p></div>
              <div><p className="text-slate-400">RUT</p><p className="font-mono font-medium text-slate-900">{company.rut || "—"}</p></div>
              <div><p className="text-slate-400">Giro</p><p className="font-medium text-slate-900">{company.business_activity || "—"}</p></div>
              <div><p className="text-slate-400">Industria</p><p className="font-medium text-slate-900">{company.industry || "—"}</p></div>
              <div><p className="text-slate-400">Dirección</p><p className="font-medium text-slate-900">{[company.address, company.commune, company.city, company.region, company.country].filter(Boolean).join(", ") || "—"}</p></div>
              <div className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 text-slate-400" /><span>{company.email || "—"}</span></div>
              <div className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-slate-400" /><span>{company.phone || "—"}</span></div>
              <div className="flex items-center gap-1.5"><Globe className="h-3.5 w-3.5 text-slate-400" /><span>{company.website || "—"}</span></div>
              <div className="sm:col-span-2 lg:col-span-3">
                <p className="text-slate-400">Observaciones</p>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-700">{company.notes || "Sin observaciones."}</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. CONTACTOS */}
        <TabsContent value="contactos" className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Agregar contacto a {company.legal_name}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleQuickContact} className="grid gap-2 sm:grid-cols-6">
                <Input placeholder="Nombre *" required value={contactQuick.first_name} onChange={(e) => setContactQuick({ ...contactQuick, first_name: e.target.value })} />
                <Input placeholder="Apellido" value={contactQuick.last_name} onChange={(e) => setContactQuick({ ...contactQuick, last_name: e.target.value })} />
                <Input placeholder="Cargo" value={contactQuick.job_title} onChange={(e) => setContactQuick({ ...contactQuick, job_title: e.target.value })} />
                <Input placeholder="Correo" type="email" value={contactQuick.email} onChange={(e) => setContactQuick({ ...contactQuick, email: e.target.value })} />
                <Input placeholder="Teléfono" value={contactQuick.phone} onChange={(e) => setContactQuick({ ...contactQuick, phone: e.target.value })} />
                <Button type="submit" size="sm" disabled={busy}><Plus className="h-4 w-4" />Guardar</Button>
              </form>
            </CardContent>
          </Card>
          <div className="grid gap-3 sm:grid-cols-2">
            {data.contacts.map((ct) => (
              <Card key={ct.id}>
                <CardContent className="p-4 text-xs space-y-1">
                  <p className="font-semibold text-slate-900">{ct.first_name} {ct.last_name}</p>
                  <p className="text-slate-500">{ct.job_title || "Sin cargo"} {ct.department ? `· ${ct.department}` : ""}</p>
                  <p className="text-slate-600">{ct.email || "—"} · {ct.mobile_phone || ct.phone || "—"}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* 4. OPORTUNIDADES */}
        <TabsContent value="oportunidades">
          <div className="space-y-2">
            {data.opportunities.length === 0 ? (
              <Card><CardContent className="py-8 text-center text-xs text-slate-500">Sin oportunidades registradas para esta empresa.</CardContent></Card>
            ) : (
              data.opportunities.map((opp) => {
                const st = stageById(opp.stage_id);
                return (
                  <Card key={opp.id}>
                    <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs">
                      <div>
                        <p className="font-semibold text-[#0D1B2A]">{opp.title}</p>
                        <p className="text-slate-500">
                          {opp.service_name || "Servicio"} · Cierre est.: {formatSantiagoDate(opp.expected_close_date)} · {userName(opp.assigned_to)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant="outline">{st?.name || "Etapa"}</Badge>
                        <div className="text-right">
                          <p className="font-bold text-slate-900">{formatCrmMoney(opp.estimated_value, opp.currency)}</p>
                          <p className="text-[10px] text-slate-500">Ponderado: {formatCrmMoney(opp.weighted_value, opp.currency)}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </TabsContent>

        {/* 5. ACTIVIDADES */}
        <TabsContent value="actividades" className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Registrar nueva interacción</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleQuickActivity} className="space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Select value={actForm.activity_type_code} onValueChange={(v) => setActForm({ ...actForm, activity_type_code: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {bootstrap.activityTypes.filter((t) => t.active).map((t) => (
                        <SelectItem key={t.code} value={t.code}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input className="sm:col-span-2" required placeholder="Asunto de la actividad *" value={actForm.subject} onChange={(e) => setActForm({ ...actForm, subject: e.target.value })} />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input placeholder="Resultado" value={actForm.outcome} onChange={(e) => setActForm({ ...actForm, outcome: e.target.value })} />
                  <Input placeholder="Detalle / notas breves" value={actForm.description} onChange={(e) => setActForm({ ...actForm, description: e.target.value })} />
                </div>
                <Button type="submit" size="sm" disabled={busy}><Activity className="h-4 w-4" />Registrar actividad</Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {data.activities.map((a) => (
              <Card key={a.id}>
                <CardContent className="flex flex-wrap items-start justify-between gap-2 p-3.5 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] uppercase">{a.activity_type_code}</Badge>
                      <span className="font-semibold text-slate-900">{a.subject}</span>
                    </div>
                    {a.description && <p className="mt-1 text-slate-600">{a.description}</p>}
                    {a.outcome && <p className="mt-1 text-[11px] text-[#0F7E73]">Resultado: {a.outcome}</p>}
                  </div>
                  <div className="text-right text-[11px] text-slate-400">
                    <p>{formatSantiagoDateTime(a.activity_date)}</p>
                    <p>{userName(a.assigned_to)}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* 6. TAREAS */}
        <TabsContent value="tareas" className="space-y-4">
          <Card>
            <CardContent className="p-4">
              <form onSubmit={handleQuickTask} className="flex flex-wrap gap-2">
                <Input className="flex-1" required placeholder="Nueva tarea para esta empresa..." value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
                <Input type="date" className="w-44" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
                <Button type="submit" size="sm" disabled={busy}><CheckSquare className="h-4 w-4" />Agregar tarea</Button>
              </form>
            </CardContent>
          </Card>
          <div className="space-y-2">
            {data.tasks.map((t) => (
              <Card key={t.id}>
                <CardContent className="flex items-center justify-between gap-3 p-3.5 text-xs">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleTaskDone(t.id, t.status !== "completada")}
                      className="text-slate-400 hover:text-[#159F91]"
                      title="Marcar completada / pendiente"
                    >
                      <CheckCircle2 className={t.status === "completada" ? "h-4 w-4 text-[#159F91]" : "h-4 w-4"} />
                    </button>
                    <div>
                      <p className={t.status === "completada" ? "line-through text-slate-400" : "font-medium text-slate-900"}>{t.title}</p>
                      <p className="text-[11px] text-slate-500">Vence: {formatSantiagoDate(t.due_date)} · {userName(t.assigned_to)}</p>
                    </div>
                  </div>
                  <Badge variant={t.priority === "urgente" ? "destructive" : "outline"} className="text-[10px]">{t.priority}</Badge>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* 7. CALENDARIO */}
        <TabsContent value="calendario">
          <div className="space-y-2">
            {data.events.length === 0 ? (
              <Card><CardContent className="py-8 text-center text-xs text-slate-500">Sin eventos agendados con esta empresa.</CardContent></Card>
            ) : (
              data.events.map((ev) => (
                <Card key={ev.id}>
                  <CardContent className="flex items-center justify-between gap-2 p-3.5 text-xs">
                    <div className="flex items-center gap-2.5">
                      <CalendarDays className="h-4 w-4 text-[#159F91]" />
                      <div>
                        <p className="font-semibold text-slate-900">{ev.title}</p>
                        <p className="text-[11px] text-slate-500">{formatSantiagoDateTime(ev.start_at)} · {ev.modality} {ev.location ? `· ${ev.location}` : ""}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[10px]">{ev.status}</Badge>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        {/* 8. DOCUMENTOS */}
        <TabsContent value="documentos" className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Paperclip className="h-4 w-4 text-[#159F91]" />
                <span>Adjunte propuestas, cotizaciones o documentos (PDF, XLSX, DOCX, PNG/JPG, máx. 15 MB, Storage privado).</span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#0D1B2A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#159F91]">
                <Upload className="h-3.5 w-3.5" />
                Subir archivo
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadAttachment(f);
                  }}
                />
              </label>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {data.attachments.map((att) => (
              <Card key={att.id}>
                <CardContent className="flex items-center justify-between gap-2 p-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 shrink-0 text-[#D99A55]" />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{att.file_name}</p>
                      <p className="text-[11px] text-slate-400">
                        {(att.file_size / 1024).toFixed(1)} KB · {formatSantiagoDate(att.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                      <a href={`/api/crm/attachments/${att.id}`} download>
                        <Download className="h-3.5 w-3.5" />
                        Descargar
                      </a>
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => handleDeleteAttachment(att.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* 9. HISTORIAL Y NOTAS */}
        <TabsContent value="historial" className="space-y-4">
          <Card>
            <CardContent className="p-4">
              <form onSubmit={handleAddNote} className="space-y-2">
                <Label className="text-xs">Agregar nota interna</Label>
                <Textarea rows={2} placeholder="Escriba una nota interna sobre este cliente..." value={noteText} onChange={(e) => setNoteText(e.target.value)} />
                <Button type="submit" size="sm" disabled={busy}><StickyNote className="h-3.5 w-3.5" />Guardar nota</Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <StickyNote className="h-4 w-4 text-[#D99A55]" />
                  Notas Internas ({data.notes.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.notes.length === 0 ? (
                  <p className="text-slate-500">Sin notas registradas.</p>
                ) : (
                  data.notes.map((n) => (
                    <div key={n.id} className="rounded-md border border-slate-100 bg-slate-50 p-3">
                      <p className="whitespace-pre-wrap text-slate-800">{n.content}</p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {userName(n.created_by)} · {formatSantiagoDateTime(n.created_at)}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <History className="h-4 w-4 text-[#159F91]" />
                  Historial de Etapas ({data.history.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.history.length === 0 ? (
                  <p className="text-slate-500">Sin cambios de etapa registrados.</p>
                ) : (
                  data.history.map((h) => (
                    <div key={h.id} className="rounded-md border border-slate-100 bg-white p-2.5">
                      <p className="font-semibold text-slate-900">{h.title}</p>
                      <p className="text-slate-600">{h.detail}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {userName(h.actorId)} · {formatSantiagoDateTime(h.date)}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
