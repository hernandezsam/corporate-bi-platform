"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Archive,
  Building2,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import type { CrmBootstrapData, CrmCompany } from "@/types/crm";
import { formatChileanRut, isValidChileanRut } from "@/lib/crm/rut";
import { formatSantiagoDate } from "@/lib/crm/datetime";
import { CompanyDetail360 } from "@/modules/applications/crm/components/CompanyDetail360";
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

interface CompaniesViewProps {
  bootstrap: CrmBootstrapData;
  initialSelectedCompanyId?: string | null;
  onClearInitialCompany?: () => void;
}

const EMPTY_COMPANY = {
  legal_name: "",
  trade_name: "",
  rut: "",
  business_activity: "",
  industry: "",
  address: "",
  commune: "",
  city: "",
  region: "",
  country: "Chile",
  website: "",
  phone: "",
  email: "",
  commercial_status: "prospecto",
  source_id: "",
  assigned_to: "",
  notes: "",
};

export function CompaniesView({
  bootstrap,
  initialSelectedCompanyId,
  onClearInitialCompany,
}: CompaniesViewProps) {
  const [items, setItems] = useState<CrmCompany[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [industryFilter, setIndustryFilter] = useState("ALL");
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(
    initialSelectedCompanyId ?? null
  );

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_COMPANY);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (initialSelectedCompanyId) {
      setSelectedCompanyId(initialSelectedCompanyId);
    }
  }, [initialSelectedCompanyId]);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        industry: industryFilter,
        owner_id: ownerFilter,
        status: statusFilter,
      });
      if (search.trim()) params.set("q", search.trim());

      const res = await fetch(`/api/crm/companies?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [page, search, industryFilter, ownerFilter, statusFilter]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  const industries = bootstrap.catalogs.filter(
    (c) => c.catalog_type === "industry" && c.active
  );
  const statuses = bootstrap.catalogs.filter(
    (c) => c.catalog_type === "company_status" && c.active
  );
  const userName = (id: string | null) =>
    bootstrap.users.find((u) => u.id === id)?.full_name || "Sin asignar";

  function openCreate() {
    setEditingId(null);
    setForm({ ...EMPTY_COMPANY, assigned_to: bootstrap.currentUser.id });
    setDialogOpen(true);
  }

  function openEdit(c: CrmCompany) {
    setEditingId(c.id);
    setForm({
      legal_name: c.legal_name,
      trade_name: c.trade_name || "",
      rut: c.rut || "",
      business_activity: c.business_activity || "",
      industry: c.industry || "",
      address: c.address || "",
      commune: c.commune || "",
      city: c.city || "",
      region: c.region || "",
      country: c.country || "Chile",
      website: c.website || "",
      phone: c.phone || "",
      email: c.email || "",
      commercial_status: c.commercial_status || "prospecto",
      source_id: c.source_id || "",
      assigned_to: c.assigned_to || bootstrap.currentUser.id,
      notes: c.notes || "",
    });
    setDialogOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (form.rut.trim() && !isValidChileanRut(form.rut)) {
      setFeedback({
        type: "error",
        text: "El RUT chileno ingresado no es válido.",
      });
      return;
    }

    setSaving(true);
    try {
      const url = editingId
        ? `/api/crm/companies/${editingId}`
        : "/api/crm/companies";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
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
        setFeedback({
          type: "error",
          text: data.error || "No fue posible guardar la empresa.",
        });
        return;
      }
      setDialogOpen(false);
      setFeedback({
        type: "success",
        text: editingId
          ? "Empresa actualizada correctamente."
          : "Empresa creada correctamente.",
      });
      await loadCompanies();
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(c: CrmCompany) {
    if (!window.confirm(`¿Desactivar y archivar la empresa "${c.legal_name}"?`)) {
      return;
    }
    const res = await fetch(`/api/crm/companies/${c.id}`, { method: "DELETE" });
    if (res.ok) {
      setFeedback({ type: "success", text: "Empresa archivada correctamente." });
      await loadCompanies();
    }
  }

  if (selectedCompanyId) {
    return (
      <>
        <CompanyDetail360
          companyId={selectedCompanyId}
          bootstrap={bootstrap}
          onBack={() => {
            setSelectedCompanyId(null);
            onClearInitialCompany?.();
          }}
          onEditCompany={openEdit}
        />
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Editar empresa</DialogTitle>
            </DialogHeader>
            <CompanyFormFields
              form={form}
              setForm={setForm}
              industries={industries}
              statuses={statuses}
              bootstrap={bootstrap}
              saving={saving}
              onSubmit={handleSave}
              onCancel={() => setDialogOpen(false)}
            />
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#0D1B2A]">Empresas</h3>
          <p className="text-xs text-slate-500">
            Directorio corporativo con validación de RUT chileno, prevención de
            duplicados y Ficha 360°.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
          >
            <FileSpreadsheet className="h-4 w-4 text-[#159F91]" />
            Importar CSV/XLSX
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Nueva empresa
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
      <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar razón social o RUT..."
            className="pl-8 text-xs"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select
          value={industryFilter}
          onValueChange={(v) => {
            setIndustryFilter(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="text-xs">
            <SelectValue placeholder="Industria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todas las industrias</SelectItem>
            {industries.map((i) => (
              <SelectItem key={i.id} value={i.label}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={statusFilter}
          onValueChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="text-xs">
            <SelectValue placeholder="Estado comercial" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos los estados</SelectItem>
            {statuses.map((s) => (
              <SelectItem key={s.id} value={s.code}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={ownerFilter}
          onValueChange={(v) => {
            setOwnerFilter(v);
            setPage(1);
          }}
        >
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

      {/* Tabla */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empresa</TableHead>
                <TableHead>RUT</TableHead>
                <TableHead>Industria</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Responsable</TableHead>
                <TableHead>Creada</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-xs text-slate-500">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#159F91]" />
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-xs text-slate-500">
                    No hay empresas registradas con los filtros aplicados.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setSelectedCompanyId(c.id)}
                        className="text-left group"
                      >
                        <p className="flex items-center gap-1.5 font-semibold text-[#0D1B2A] group-hover:text-[#159F91]">
                          <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          {c.legal_name}
                        </p>
                        {c.trade_name && (
                          <p className="text-[11px] text-slate-400">
                            {c.trade_name}
                          </p>
                        )}
                      </button>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-600">
                      {c.rut || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {c.industry || "—"}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          c.commercial_status === "activo"
                            ? "success"
                            : c.commercial_status === "en_negociacion"
                              ? "amber"
                              : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {statuses.find((s) => s.code === c.commercial_status)
                          ?.label || c.commercial_status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {userName(c.assigned_to)}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {formatSantiagoDate(c.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Abrir Ficha 360°"
                          onClick={() => setSelectedCompanyId(c.id)}
                        >
                          <Eye className="h-3.5 w-3.5 text-[#159F91]" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Editar"
                          onClick={() => openEdit(c)}
                        >
                          <Pencil className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Archivar"
                          onClick={() => handleArchive(c)}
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

      {/* Paginación */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Total: {total} empresas</span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span>
            Página {page} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Siguiente
          </Button>
        </div>
      </div>

      {/* Modal Crear / Editar */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Editar empresa" : "Registrar nueva empresa"}
            </DialogTitle>
          </DialogHeader>
          <CompanyFormFields
            form={form}
            setForm={setForm}
            industries={industries}
            statuses={statuses}
            bootstrap={bootstrap}
            saving={saving}
            onSubmit={handleSave}
            onCancel={() => setDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <ImportWizardDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        entity="companies"
        onCompleted={loadCompanies}
      />
    </div>
  );
}

function CompanyFormFields({
  form,
  setForm,
  industries,
  statuses,
  bootstrap,
  saving,
  onSubmit,
  onCancel,
}: {
  form: typeof EMPTY_COMPANY;
  setForm: React.Dispatch<React.SetStateAction<typeof EMPTY_COMPANY>>;
  industries: CrmBootstrapData["catalogs"];
  statuses: CrmBootstrapData["catalogs"];
  bootstrap: CrmBootstrapData;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}) {
  const rutInvalid = form.rut.trim().length > 0 && !isValidChileanRut(form.rut);

  return (
    <form onSubmit={onSubmit} className="space-y-3.5 text-xs">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Razón social *</Label>
          <Input
            required
            value={form.legal_name}
            onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Nombre de fantasía</Label>
          <Input
            value={form.trade_name}
            onChange={(e) => setForm({ ...form, trade_name: e.target.value })}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>RUT chileno</Label>
          <Input
            placeholder="76.123.456-7"
            value={form.rut}
            onChange={(e) => setForm({ ...form, rut: e.target.value })}
            onBlur={() => {
              if (form.rut.trim() && isValidChileanRut(form.rut)) {
                setForm((p) => ({ ...p, rut: formatChileanRut(p.rut) }));
              }
            }}
          />
          {rutInvalid && (
            <p className="text-[10px] text-red-600">Dígito verificador inválido</p>
          )}
        </div>
        <div className="space-y-1">
          <Label>Industria</Label>
          <Select
            value={form.industry || "NONE"}
            onValueChange={(v) =>
              setForm({ ...form, industry: v === "NONE" ? "" : v })
            }
          >
            <SelectTrigger><SelectValue placeholder="Seleccione" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE">Sin especificar</SelectItem>
              {industries.map((i) => (
                <SelectItem key={i.id} value={i.label}>{i.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Giro</Label>
          <Input
            value={form.business_activity}
            onChange={(e) =>
              setForm({ ...form, business_activity: e.target.value })
            }
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Correo corporativo</Label>
          <Input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Teléfono</Label>
          <Input
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Sitio web</Label>
          <Input
            placeholder="https://empresa.cl"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1 sm:col-span-2">
          <Label>Dirección</Label>
          <Input
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Comuna</Label>
          <Input
            value={form.commune}
            onChange={(e) => setForm({ ...form, commune: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Ciudad</Label>
          <Input
            value={form.city}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Región</Label>
          <Input
            value={form.region}
            onChange={(e) => setForm({ ...form, region: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Estado comercial</Label>
          <Select
            value={form.commercial_status}
            onValueChange={(v) => setForm({ ...form, commercial_status: v })}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {statuses.map((s) => (
                <SelectItem key={s.id} value={s.code}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Responsable</Label>
          <Select
            value={form.assigned_to || bootstrap.currentUser.id}
            onValueChange={(v) => setForm({ ...form, assigned_to: v })}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {bootstrap.users.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.full_name} ({u.email})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Origen</Label>
          <Select
            value={form.source_id || "NONE"}
            onValueChange={(v) =>
              setForm({ ...form, source_id: v === "NONE" ? "" : v })
            }
          >
            <SelectTrigger><SelectValue placeholder="Seleccione origen" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE">Sin origen</SelectItem>
              {bootstrap.sources.filter((s) => s.active).map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>País</Label>
          <Input
            value={form.country}
            onChange={(e) => setForm({ ...form, country: e.target.value })}
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label>Observaciones</Label>
        <Textarea
          rows={2}
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || rutInvalid}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Guardar empresa
        </Button>
      </DialogFooter>
    </form>
  );
}
