"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
} from "lucide-react";
import type { CrmBootstrapData, CrmCompany, CrmContact } from "@/types/crm";
import { formatSantiagoDate, formatSantiagoDateTime } from "@/lib/crm/datetime";
import { ImportWizardDialog } from "@/modules/applications/crm/components/ImportWizardDialog";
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

interface ContactsViewProps {
  bootstrap: CrmBootstrapData;
  onOpenCompany360: (companyId: string) => void;
}

const EMPTY_CONTACT = {
  company_id: "",
  first_name: "",
  last_name: "",
  job_title: "",
  department: "",
  email: "",
  phone: "",
  mobile_phone: "",
  birth_date: "",
  status: "activo" as "activo" | "inactivo",
  assigned_to: "",
  notes: "",
};

export function ContactsView({
  bootstrap,
  onOpenCompany360,
}: ContactsViewProps) {
  const [items, setItems] = useState<CrmContact[]>([]);
  const [companies, setCompanies] = useState<CrmCompany[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_CONTACT);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detailData, setDetailData] = useState<{
    contact: CrmContact;
    activities: Array<{ id: string; subject: string; activity_type_code: string; activity_date: string }>;
    tasks: Array<{ id: string; title: string; status: string; due_date: string | null }>;
    opportunities: Array<{ id: string; title: string; estimated_value: number; currency: string }>;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        company_id: companyFilter,
        owner_id: ownerFilter,
      });
      if (search.trim()) params.set("q", search.trim());
      const [resC, resComp] = await Promise.all([
        fetch(`/api/crm/contacts?${params.toString()}`),
        fetch("/api/crm/companies?pageSize=100"),
      ]);
      if (resC.ok) {
        const d = await resC.json();
        setItems(d.items ?? []);
        setTotal(d.total ?? 0);
      }
      if (resComp.ok) {
        const dc = await resComp.json();
        setCompanies(dc.items ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [page, search, companyFilter, ownerFilter]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const userName = (id: string | null) =>
    bootstrap.users.find((u) => u.id === id)?.full_name || "Sin asignar";

  function openCreate() {
    setEditingId(null);
    setForm({ ...EMPTY_CONTACT, assigned_to: bootstrap.currentUser.id });
    setDialogOpen(true);
  }

  function openEdit(ct: CrmContact) {
    setEditingId(ct.id);
    setForm({
      company_id: ct.company_id || "",
      first_name: ct.first_name,
      last_name: ct.last_name || "",
      job_title: ct.job_title || "",
      department: ct.department || "",
      email: ct.email || "",
      phone: ct.phone || "",
      mobile_phone: ct.mobile_phone || "",
      birth_date: ct.birth_date || "",
      status: ct.status,
      assigned_to: ct.assigned_to || bootstrap.currentUser.id,
      notes: ct.notes || "",
    });
    setDialogOpen(true);
  }

  async function openDetail(id: string) {
    const res = await fetch(`/api/crm/contacts/${id}`);
    if (res.ok) {
      setDetailData(await res.json());
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const url = editingId ? `/api/crm/contacts/${editingId}` : "/api/crm/contacts";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          company_id: form.company_id || null,
          birth_date: form.birth_date || null,
          assigned_to: form.assigned_to || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Error al guardar contacto." });
        return;
      }
      setDialogOpen(false);
      setFeedback({ type: "success", text: "Contacto guardado correctamente." });
      await loadContacts();
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(ct: CrmContact) {
    if (!window.confirm(`¿Archivar a "${ct.first_name} ${ct.last_name}"?`)) return;
    await fetch(`/api/crm/contacts/${ct.id}`, { method: "DELETE" });
    await loadContacts();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#0D1B2A]">Contactos</h3>
          <p className="text-xs text-slate-500">
            Personas de contacto asociadas a empresas con historial de
            interacciones y oportunidades.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <FileSpreadsheet className="h-4 w-4 text-[#159F91]" />
            Importar CSV/XLSX
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Nuevo contacto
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

      <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar nombre, correo o cargo..."
            className="pl-8 text-xs"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select value={companyFilter} onValueChange={setCompanyFilter}>
          <SelectTrigger className="text-xs">
            <SelectValue placeholder="Empresa" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todas las empresas</SelectItem>
            {companies.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.legal_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={ownerFilter} onValueChange={setOwnerFilter}>
          <SelectTrigger className="text-xs">
            <SelectValue placeholder="Responsable" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos los responsables</SelectItem>
            {bootstrap.users.map((u) => (
              <SelectItem key={u.id} value={u.id}>
                {u.full_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contacto</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Correo / Teléfonos</TableHead>
                <TableHead>Responsable</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#159F91]" />
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-xs text-slate-500">
                    No se encontraron contactos.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((ct) => (
                  <TableRow key={ct.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => openDetail(ct.id)}
                        className="text-left"
                      >
                        <p className="font-semibold text-[#0D1B2A] hover:text-[#159F91]">
                          {ct.first_name} {ct.last_name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {ct.job_title || "Sin cargo"}
                          {ct.department ? ` · ${ct.department}` : ""}
                        </p>
                      </button>
                    </TableCell>
                    <TableCell className="text-xs">
                      {ct.company_id && ct.company_name ? (
                        <button
                          type="button"
                          onClick={() => onOpenCompany360(ct.company_id!)}
                          className="font-medium text-[#159F91] hover:underline"
                        >
                          {ct.company_name}
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {ct.email && (
                        <p className="flex items-center gap-1">
                          <Mail className="h-3 w-3 text-slate-400" />
                          {ct.email}
                        </p>
                      )}
                      {(ct.mobile_phone || ct.phone) && (
                        <p className="flex items-center gap-1 text-[11px] text-slate-500">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {ct.mobile_phone || ct.phone}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {userName(ct.assigned_to)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={ct.status === "activo" ? "success" : "secondary"}
                        className="text-[10px]"
                      >
                        {ct.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openDetail(ct.id)}>
                          <Eye className="h-3.5 w-3.5 text-[#159F91]" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(ct)}>
                          <Pencil className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleArchive(ct)}>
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

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Total: {total} contactos</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
          <Button variant="outline" size="sm" disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
        </div>
      </div>

      {/* Modal Crear/Editar */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar contacto" : "Nuevo contacto"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nombre *</Label>
                <Input required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Apellido</Label>
                <Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Empresa</Label>
                <Select value={form.company_id || "NONE"} onValueChange={(v) => setForm({ ...form, company_id: v === "NONE" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="Sin empresa" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Sin empresa</SelectItem>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.legal_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Cargo</Label>
                <Input value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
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
                <Label>Teléfono móvil</Label>
                <Input value={form.mobile_phone} onChange={(e) => setForm({ ...form, mobile_phone: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Área</Label>
                <Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Fecha de nacimiento</Label>
                <Input type="date" value={form.birth_date} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} />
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

      {/* Modal Detalle de Contacto */}
      <Dialog open={Boolean(detailData)} onOpenChange={(v) => !v && setDetailData(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          {detailData && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {detailData.contact.first_name} {detailData.contact.last_name}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 text-xs">
                <div className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
                  <p><strong>Cargo:</strong> {detailData.contact.job_title || "—"}</p>
                  <p><strong>Área:</strong> {detailData.contact.department || "—"}</p>
                  <p><strong>Correo:</strong> {detailData.contact.email || "—"}</p>
                  <p><strong>Teléfonos:</strong> {detailData.contact.mobile_phone || detailData.contact.phone || "—"}</p>
                </div>
                <div>
                  <p className="mb-1.5 font-semibold text-slate-900">
                    Actividades ({detailData.activities.length})
                  </p>
                  {detailData.activities.length === 0 ? (
                    <p className="text-slate-500">Sin actividades registradas.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {detailData.activities.map((a) => (
                        <div key={a.id} className="flex justify-between rounded border border-slate-100 p-2">
                          <span><strong>[{a.activity_type_code}]</strong> {a.subject}</span>
                          <span className="text-slate-400">{formatSantiagoDateTime(a.activity_date)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <p className="mb-1.5 font-semibold text-slate-900">
                    Tareas ({detailData.tasks.length})
                  </p>
                  {detailData.tasks.length === 0 ? (
                    <p className="text-slate-500">Sin tareas vinculadas.</p>
                  ) : (
                    detailData.tasks.map((t) => (
                      <div key={t.id} className="flex justify-between rounded border border-slate-100 p-2">
                        <span>{t.title} ({t.status})</span>
                        <span className="text-slate-400">{formatSantiagoDate(t.due_date)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ImportWizardDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        entity="contacts"
        onCompleted={loadContacts}
      />
    </div>
  );
}
