"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import type { OrganizationWithStats } from "@/types/database";
import {
  MODULE_TYPE_LABELS,
  type CorporateModule,
} from "@/types/modules";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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

interface OrganizationsManagerProps {
  initialOrganizations: OrganizationWithStats[];
  modules: CorporateModule[];
}

export function OrganizationsManager({
  initialOrganizations,
  modules,
}: OrganizationsManagerProps) {
  const router = useRouter();
  const [orgs, setOrgs] = useState<OrganizationWithStats[]>(initialOrganizations);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<OrganizationWithStats | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    slug: "",
    rut: "",
    active: true,
    module_ids: [] as string[],
  });

  const [deletingOrg, setDeletingOrg] = useState<OrganizationWithStats | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        (o.rut || "").toLowerCase().includes(q)
    );
  }, [orgs, search]);

  function openCreate() {
    setEditingOrg(null);
    setForm({
      name: "",
      slug: "",
      rut: "",
      active: true,
      module_ids: [],
    });
    setModalOpen(true);
  }

  function openEdit(org: OrganizationWithStats) {
    setEditingOrg(org);
    setForm({
      name: org.name,
      slug: org.slug,
      rut: org.rut || "",
      active: org.active,
      module_ids: org.assigned_module_ids ?? [],
    });
    setModalOpen(true);
  }

  function toggleModule(moduleId: string, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      module_ids: checked
        ? [...prev.module_ids, moduleId]
        : prev.module_ids.filter((id) => id !== moduleId),
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const url = editingOrg
        ? `/api/admin/organizations/${editingOrg.id}`
        : "/api/admin/organizations";
      const method = editingOrg ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "No fue posible guardar la empresa.",
        });
        return;
      }

      if (editingOrg) {
        setOrgs((prev) =>
          prev.map((o) =>
            o.id === editingOrg.id ? { ...o, ...data.organization } : o
          )
        );
        setFeedback({
          type: "success",
          text: `Empresa "${data.organization.name}" actualizada correctamente.`,
        });
      } else {
        setOrgs((prev) => [...prev, data.organization]);
        setFeedback({
          type: "success",
          text: `Empresa "${data.organization.name}" creada con su espacio CRM aislado.`,
        });
      }

      setModalOpen(false);
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        text: "Error de conexión al guardar la empresa.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(
    org: OrganizationWithStats,
    nextActive: boolean
  ) {
    setFeedback(null);
    setOrgs((prev) =>
      prev.map((o) => (o.id === org.id ? { ...o, active: nextActive } : o))
    );
    try {
      const res = await fetch(`/api/admin/organizations/${org.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrgs((prev) =>
          prev.map((o) => (o.id === org.id ? { ...o, active: !nextActive } : o))
        );
        setFeedback({
          type: "error",
          text: data.error || "No fue posible cambiar el estado de la empresa.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Empresa "${org.name}" ${nextActive ? "activada" : "suspendida"} correctamente.`,
      });
      router.refresh();
    } catch {
      setOrgs((prev) =>
        prev.map((o) => (o.id === org.id ? { ...o, active: !nextActive } : o))
      );
      setFeedback({ type: "error", text: "Error de conexión." });
    }
  }

  async function handleDelete() {
    if (!deletingOrg) return;
    setDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/organizations/${deletingOrg.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "No fue posible eliminar la empresa.",
        });
        return;
      }
      setOrgs((prev) => prev.filter((o) => o.id !== deletingOrg.id));
      setDeletingOrg(null);
      setFeedback({
        type: "success",
        text: "Empresa eliminada correctamente.",
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Error de conexión al eliminar." });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            Empresas (Multi-Tenant)
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Administre empresas clientes con aislamiento total en la intranet y
            en Findex CRM. Asigne módulos a toda una empresa con un clic.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Nueva empresa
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

      <div className="rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar empresa por nombre, slug o RUT..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empresa</TableHead>
                <TableHead>RUT</TableHead>
                <TableHead>Usuarios</TableHead>
                <TableHead>Módulos empresa</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Creada</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredOrgs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-10 text-center text-slate-500"
                  >
                    No se encontraron empresas con los filtros aplicados.
                  </TableCell>
                </TableRow>
              ) : (
                filteredOrgs.map((org) => {
                  const isMain = org.slug === "findex";
                  return (
                    <TableRow key={org.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0D1B2A] text-white">
                            <Building2 className="h-4 w-4 text-[#159F91]" />
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-slate-900">
                                {org.name}
                              </span>
                              {isMain && (
                                <Badge variant="info" className="text-[10px]">
                                  Matriz
                                </Badge>
                              )}
                            </div>
                            <p className="font-mono text-[11px] text-slate-500">
                              {org.slug}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {org.rut || "—"}
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          {org.users_count}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-xs">
                          {org.assigned_modules_count}{" "}
                          {org.assigned_modules_count === 1
                            ? "módulo"
                            : "módulos"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={org.active}
                            disabled={isMain}
                            onCheckedChange={(checked) =>
                              handleToggleActive(org, checked)
                            }
                            aria-label={`Activar o suspender ${org.name}`}
                          />
                          <span className="text-xs text-slate-600">
                            {org.active ? "Activa" : "Suspendida"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {formatDate(org.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(org)}
                            title="Editar empresa y módulos"
                          >
                            <Pencil className="h-4 w-4 text-slate-600" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={isMain || org.users_count > 0}
                            onClick={() => setDeletingOrg(org)}
                            title={
                              org.users_count > 0
                                ? "Reasigne los usuarios antes de eliminar"
                                : "Eliminar empresa"
                            }
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Modal Crear / Editar Empresa */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingOrg ? "Editar empresa" : "Nueva empresa cliente"}
            </DialogTitle>
            <DialogDescription>
              Cada empresa cuenta con usuarios propios y espacio de datos
              aislado en Findex CRM.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="org-name">Nombre de la empresa *</Label>
                <Input
                  id="org-name"
                  required
                  placeholder="Ej. Constructora Andes SpA"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="org-rut">RUT chileno (opcional)</Label>
                <Input
                  id="org-rut"
                  placeholder="76.123.456-K"
                  value={form.rut}
                  onChange={(e) => setForm({ ...form, rut: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="org-slug">
                Slug identificador (se genera automático si se deja vacío)
              </Label>
              <Input
                id="org-slug"
                disabled={editingOrg?.slug === "findex"}
                placeholder="constructora-andes"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div>
                <p className="text-xs font-medium text-slate-800">
                  Empresa activa
                </p>
                <p className="text-[11px] text-slate-500">
                  Si se suspende, los usuarios de esta empresa no podrán iniciar
                  sesión ni consultar sus datos.
                </p>
              </div>
              <Switch
                checked={form.active}
                disabled={editingOrg?.slug === "findex"}
                onCheckedChange={(checked) =>
                  setForm({ ...form, active: checked })
                }
              />
            </div>

            {modules.length > 0 && (() => {
              const eligibleModules = modules.filter((mod) =>
                editingOrg
                  ? mod.is_shared || mod.organization_id === editingOrg.id
                  : mod.is_shared
              );
              return (
                <div className="space-y-2">
                  <Label>
                    Módulos habilitados para esta empresa
                  </Label>
                  <p className="text-[11px] text-slate-500">
                    Cada empresa solo puede activar módulos compartidos (como{" "}
                    <strong>Findex CRM</strong>) y sus propios módulos exclusivos.
                    Para replicar un módulo de otra empresa, use{" "}
                    <strong>Copiar a otra empresa</strong> en Administración →
                    Módulos.
                  </p>
                  {eligibleModules.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
                      Esta empresa aún no tiene módulos exclusivos creados.
                    </p>
                  ) : (
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
                      {eligibleModules.map((mod) => {
                        const checked = form.module_ids.includes(mod.id);
                        return (
                          <label
                            key={mod.id}
                            className="flex cursor-pointer items-center gap-2.5 text-sm"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(val) =>
                                toggleModule(mod.id, Boolean(val))
                              }
                            />
                            <span className="flex-1 truncate text-slate-800">
                              {mod.name}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {mod.is_shared
                                ? "Multi-Empresa"
                                : MODULE_TYPE_LABELS[mod.module_type]}{" "}
                              · {mod.category}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingOrg ? "Guardar cambios" : "Crear empresa"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmar eliminación */}
      <Dialog
        open={Boolean(deletingOrg)}
        onOpenChange={(open) => !open && setDeletingOrg(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar empresa</DialogTitle>
            <DialogDescription>
              Esta acción eliminará permanentemente a{" "}
              <strong>{deletingOrg?.name}</strong> y todos sus registros CRM
              asociados.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeletingOrg(null)}
              disabled={deleting}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              Eliminar empresa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
