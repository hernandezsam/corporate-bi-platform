"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FolderOpen,
  GripVertical,
  Loader2,
  Search,
  Star,
} from "lucide-react";
import type { Organization, Profile } from "@/types/database";
import {
  MODULE_TYPE_LABELS,
  type ModuleCatalogItem,
  type ModuleType,
} from "@/types/modules";
import { getIconByName } from "@/lib/icons";
import { cn, formatDate } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type OrgOption = Pick<Organization, "id" | "name" | "slug" | "active">;

interface DashboardWorkspaceProps {
  profile: Profile;
  initialModules: ModuleCatalogItem[];
  organizations?: OrgOption[];
  selectedOrgId?: string;
  selectedOrganization?: OrgOption | null;
  forbiddenNotice?: boolean;
}

const TYPE_STYLES: Record<
  ModuleType,
  { badge: string; iconBg: string }
> = {
  POWERBI: {
    badge: "border-[#0D1B2A]/20 bg-[#0D1B2A]/5 text-[#0D1B2A]",
    iconBg: "border-slate-200 bg-slate-50 text-[#0D1B2A]",
  },
  APP: {
    badge: "border-[#159F91]/30 bg-[#EBF7F5] text-[#0F7E73]",
    iconBg: "border-[#159F91]/30 bg-[#EBF7F5] text-[#0F7E73]",
  },
  TOOL: {
    badge: "border-[#D99A55]/40 bg-[#FDF6EC] text-[#B97A35]",
    iconBg: "border-[#D99A55]/40 bg-[#FDF6EC] text-[#B97A35]",
  },
  HTML: {
    badge: "border-indigo-200 bg-indigo-50 text-indigo-700",
    iconBg: "border-indigo-200 bg-indigo-50 text-indigo-700",
  },
  PDF: {
    badge: "border-rose-200 bg-rose-50 text-rose-700",
    iconBg: "border-rose-200 bg-rose-50 text-rose-700",
  },
};

export function DashboardWorkspace({
  profile,
  initialModules,
  organizations = [],
  selectedOrgId = "ALL",
  selectedOrganization = null,
  forbiddenNotice = false,
}: DashboardWorkspaceProps) {
  const router = useRouter();
  const [modules, setModules] = useState<ModuleCatalogItem[]>(initialModules);
  const [switchingOrg, setSwitchingOrg] = useState(false);

  useEffect(() => {
    setModules(initialModules);
  }, [initialModules]);

  async function handleSelectOrg(orgId: string) {
    setSwitchingOrg(true);
    try {
      const res = await fetch("/api/admin/active-organization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organization_id: orgId }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setSwitchingOrg(false);
    }
  }
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Todas");
  const [selectedType, setSelectedType] = useState<string>("ALL");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [togglingFavId, setTogglingFavId] = useState<string | null>(null);

  // Estado de Drag & Drop
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");

  // Estado de Copia Rápida de Módulo (solo ADMIN)
  const [cloningMod, setCloningMod] = useState<ModuleCatalogItem | null>(null);
  const [cloneTargetOrgId, setCloneTargetOrgId] = useState<string>("");
  const [cloneName, setCloneName] = useState<string>("");
  const [cloning, setCloning] = useState(false);
  const [cloneFeedback, setCloneFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function openCloneDialog(mod: ModuleCatalogItem) {
    const firstOtherOrg =
      organizations.find((o) => o.id !== mod.organization_id)?.id ?? "";
    setCloneFeedback(null);
    setCloningMod(mod);
    setCloneTargetOrgId(firstOtherOrg);
    setCloneName(mod.name);
  }

  async function handleCloneModule(e: React.FormEvent) {
    e.preventDefault();
    if (!cloningMod || !cloneTargetOrgId) return;
    setCloning(true);
    setCloneFeedback(null);
    try {
      const res = await fetch(`/api/admin/modules/${cloningMod.id}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_organization_id: cloneTargetOrgId,
          name: cloneName.trim() || cloningMod.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCloneFeedback({
          type: "error",
          text: data.error || "No fue posible copiar el módulo.",
        });
        return;
      }

      const targetOrgName =
        organizations.find((o) => o.id === cloneTargetOrgId)?.name ||
        data.module?.organization_name ||
        "la empresa destino";
      setCloningMod(null);
      setCloneFeedback({
        type: "success",
        text: `Módulo "${data.module?.name || cloneName}" copiado correctamente a ${targetOrgName}.`,
      });
      router.refresh();
    } catch {
      setCloneFeedback({
        type: "error",
        text: "Error de conexión al copiar el módulo.",
      });
    } finally {
      setCloning(false);
    }
  }

  const categories = useMemo(() => {
    const unique = Array.from(
      new Set(modules.map((m) => m.category || "General"))
    );
    return ["Todas", ...unique];
  }, [modules]);

  const availableTypes = useMemo(() => {
    const unique = Array.from(new Set(modules.map((m) => m.module_type)));
    return unique;
  }, [modules]);

  const favoritesCount = useMemo(
    () => modules.filter((m) => m.is_favorite).length,
    [modules]
  );

  const filteredModules = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = modules.filter((mod) => {
      if (onlyFavorites && !mod.is_favorite) return false;
      const matchesCategory =
        selectedCategory === "Todas" ||
        (mod.category || "General") === selectedCategory;
      const matchesType =
        selectedType === "ALL" || mod.module_type === selectedType;
      const matchesSearch =
        !term ||
        mod.name.toLowerCase().includes(term) ||
        (mod.description || "").toLowerCase().includes(term) ||
        (mod.category || "").toLowerCase().includes(term) ||
        MODULE_TYPE_LABELS[mod.module_type].toLowerCase().includes(term);
      return matchesCategory && matchesType && matchesSearch;
    });

    return [...list].sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    });
  }, [modules, search, selectedCategory, selectedType, onlyFavorites]);

  async function toggleFavorite(mod: ModuleCatalogItem) {
    if (togglingFavId) return;
    const nextVal = !mod.is_favorite;
    setTogglingFavId(mod.id);

    setModules((prev) =>
      prev.map((m) => (m.id === mod.id ? { ...m, is_favorite: nextVal } : m))
    );

    try {
      const res = await fetch("/api/modules/favorite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module_id: mod.id, is_favorite: nextVal }),
      });
      if (!res.ok) {
        setModules((prev) =>
          prev.map((m) =>
            m.id === mod.id ? { ...m, is_favorite: !nextVal } : m
          )
        );
      }
    } catch {
      setModules((prev) =>
        prev.map((m) =>
          m.id === mod.id ? { ...m, is_favorite: !nextVal } : m
        )
      );
    } finally {
      setTogglingFavId(null);
    }
  }

  async function handleDropOnModule(targetId: string) {
    setDragOverId(null);
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }

    const previousModules = modules;
    const sortedAll = [...modules].sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    });

    const fromIndex = sortedAll.findIndex((m) => m.id === draggedId);
    const toIndex = sortedAll.findIndex((m) => m.id === targetId);
    setDraggedId(null);

    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...sortedAll];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    const updated = reordered.map((m, idx) => ({
      ...m,
      sort_order: (idx + 1) * 10,
    }));

    setModules(updated);
    setOrderStatus("saving");

    try {
      const res = await fetch("/api/modules/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module_ids: updated.map((m) => m.id) }),
      });

      if (!res.ok) {
        setModules(previousModules);
        setOrderStatus("error");
        return;
      }

      setOrderStatus("saved");
      router.refresh();
      window.setTimeout(() => {
        setOrderStatus((cur) => (cur === "saved" ? "idle" : cur));
      }, 2500);
    } catch {
      setModules(previousModules);
      setOrderStatus("error");
    }
  }

  return (
    <div className="space-y-6">
      {forbiddenNotice && (
        <Alert variant="warning">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            No cuenta con permisos de administrador para acceder a la sección
            solicitada.
          </span>
        </Alert>
      )}

      {cloneFeedback && (
        <Alert
          variant={cloneFeedback.type === "success" ? "success" : "destructive"}
        >
          {cloneFeedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{cloneFeedback.text}</span>
        </Alert>
      )}

      {/* Encabezado de bienvenida */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#0D1B2A]">
            Hola, {profile.full_name}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {profile.role === "ADMIN"
              ? selectedOrganization
                ? `Previsualizando exactamente los módulos asignados a la empresa ${selectedOrganization.name}.`
                : "Acceda al catálogo completo de informes Power BI, aplicaciones financieras y herramientas corporativas, o arrastre las tarjetas para cambiar el orden global."
              : `Seleccione un módulo autorizado para ${profile.organization_name || "su empresa"} o arrastre las tarjetas para personalizar su orden.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {profile.role === "ADMIN" && organizations.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-[#159F91]/35 bg-white px-2.5 py-1 shadow-sm">
              <Building2 className="h-3.5 w-3.5 text-[#159F91]" />
              <span className="text-[11px] font-semibold text-slate-500">
                Empresa:
              </span>
              <select
                aria-label="Seleccionar empresa para revisar módulos"
                disabled={switchingOrg}
                value={selectedOrgId}
                onChange={(e) => handleSelectOrg(e.target.value)}
                className="h-7 rounded border-0 bg-transparent pr-2 text-xs font-semibold text-[#0D1B2A] focus:outline-none"
              >
                <option value="ALL">Todas las empresas (Vista global)</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} {!org.active ? "(Suspendida)" : ""}
                  </option>
                ))}
              </select>
              {switchingOrg && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#159F91]" />
              )}
            </div>
          )}
          {orderStatus === "saving" && (
            <Badge
              variant="outline"
              className="border-[#159F91]/40 bg-[#EBF7F5] py-1 px-2.5 text-xs text-[#0F7E73]"
            >
              <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
              Guardando orden...
            </Badge>
          )}
          {orderStatus === "saved" && (
            <Badge
              variant="outline"
              className="border-emerald-300 bg-emerald-50 py-1 px-2.5 text-xs text-emerald-700"
            >
              <Check className="mr-1 h-3 w-3" />
              {profile.role === "ADMIN"
                ? "Orden global guardado"
                : "Orden guardado"}
            </Badge>
          )}
          {orderStatus === "error" && (
            <Badge
              variant="outline"
              className="border-red-300 bg-red-50 py-1 px-2.5 text-xs text-red-700"
            >
              No se pudo guardar el orden
            </Badge>
          )}
          <Badge variant="outline" className="bg-white py-1 px-3 text-xs">
            {modules.length}{" "}
            {modules.length === 1
              ? "módulo disponible"
              : "módulos disponibles"}
          </Badge>
          {favoritesCount > 0 && (
            <Badge className="border border-[#D99A55]/40 bg-[#FDF6EC] py-1 px-3 text-xs text-[#B97A35] hover:bg-[#FDF6EC]">
              <Star className="mr-1 h-3 w-3 fill-[#D99A55] text-[#D99A55]" />
              {favoritesCount} {favoritesCount === 1 ? "favorito" : "favoritos"}
            </Badge>
          )}
        </div>
      </div>

      {profile.role === "ADMIN" && selectedOrganization && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#159F91]/35 bg-[#EBF7F5]/75 px-4 py-3 text-xs text-[#0D1B2A]">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 shrink-0 text-[#159F91]" />
            <span>
              Revisando módulos asignados a{" "}
              <strong>{selectedOrganization.name}</strong> ({modules.length}{" "}
              {modules.length === 1 ? "módulo" : "módulos"}). Al abrir{" "}
              <strong>Findex CRM</strong> entrarás directamente al entorno de
              esta empresa.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm" className="h-7 bg-white text-xs">
              <Link href="/admin/empresas">Gestionar módulos</Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={switchingOrg}
              onClick={() => handleSelectOrg("ALL")}
              className="h-7 border-[#159F91]/40 bg-white text-xs text-[#0F7E73] hover:bg-white/90"
            >
              Volver a vista global
            </Button>
          </div>
        </div>
      )}

      {/* Buscador y filtros */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Buscar módulo por nombre, tipo o descripción..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOnlyFavorites((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                onlyFavorites
                  ? "border-[#D99A55] bg-[#FDF6EC] text-[#B97A35]"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:border-[#D99A55]/50 hover:bg-slate-100"
              )}
            >
              <Star
                className={cn(
                  "h-3 w-3",
                  onlyFavorites
                    ? "fill-[#D99A55] text-[#D99A55]"
                    : "text-slate-400"
                )}
              />
              Favoritos
            </button>

            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  selectedCategory === cat
                    ? "border-[#D99A55] bg-[#0D1B2A] text-[#F6D3A5]"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-[#D99A55]/50 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Filtro por tipo de módulo */}
        {availableTypes.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Tipo:
              </span>
              <button
                type="button"
                onClick={() => setSelectedType("ALL")}
                className={cn(
                  "rounded-md border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  selectedType === "ALL"
                    ? "border-[#159F91] bg-[#EBF7F5] text-[#0F7E73]"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                Todos
              </button>
              {availableTypes.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setSelectedType(type)}
                  className={cn(
                    "rounded-md border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                    selectedType === type
                      ? "border-[#159F91] bg-[#EBF7F5] text-[#0F7E73]"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {MODULE_TYPE_LABELS[type]}
                </button>
              ))}
            </div>

            {modules.length > 1 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <GripVertical className="h-3.5 w-3.5" />
                Arrastra las tarjetas para reordenar
              </span>
            )}
          </div>
        )}
      </div>

      {/* Catálogo de Tarjetas de Módulos (Drag & Drop) */}
      {modules.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <FolderOpen className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              {selectedOrganization
                ? `La empresa "${selectedOrganization.name}" no tiene módulos asignados`
                : "No tiene módulos asignados"}
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              {selectedOrganization
                ? "Asigne módulos a esta empresa desde Administración → Empresas para que sus usuarios puedan visualizarlos."
                : "Actualmente su perfil no cuenta con módulos activos asignados. Solicite acceso a su administrador corporativo."}
            </p>
            {selectedOrganization && (
              <Button asChild size="sm" className="mt-4">
                <Link href="/admin/empresas">Asignar módulos a esta empresa</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : filteredModules.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              No se encontraron módulos que coincidan con los filtros aplicados.
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2"
              onClick={() => {
                setSearch("");
                setSelectedCategory("Todas");
                setSelectedType("ALL");
                setOnlyFavorites(false);
              }}
            >
              Limpiar filtros
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {filteredModules.map((mod) => {
            const Icon = getIconByName(mod.icon);
            const styles = TYPE_STYLES[mod.module_type] ?? TYPE_STYLES.POWERBI;
            const isDragging = draggedId === mod.id;
            const isDragOver = dragOverId === mod.id && draggedId !== mod.id;

            return (
              <Card
                key={mod.id}
                draggable={modules.length > 1}
                onDragStart={(e) => {
                  setDraggedId(mod.id);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", mod.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverId !== mod.id) setDragOverId(mod.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === mod.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnModule(mod.id);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                className={cn(
                  "group flex flex-col justify-between border-slate-200/90 transition-all hover:border-[#159F91]/40 hover:shadow-md",
                  modules.length > 1 && "cursor-grab active:cursor-grabbing",
                  isDragging && "opacity-45 scale-[0.98]",
                  isDragOver &&
                    "border-[#159F91] ring-2 ring-[#159F91]/35 bg-[#EBF7F5]/30"
                )}
              >
                <CardContent className="flex h-full flex-col justify-between p-6">
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {modules.length > 1 && (
                          <span
                            title="Arrastra para cambiar el orden"
                            className="-ml-1.5 rounded p-0.5 text-slate-300 transition-colors group-hover:text-slate-500"
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>
                        )}
                        <div
                          className={cn(
                            "flex h-10 w-10 items-center justify-center rounded-lg border",
                            styles.iconBg
                          )}
                        >
                          <Icon className="h-5 w-5" />
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn("text-[10px] font-semibold", styles.badge)}
                        >
                          {MODULE_TYPE_LABELS[mod.module_type]}
                        </Badge>
                        {profile.role === "ADMIN" &&
                          !mod.is_shared &&
                          organizations.length > 1 && (
                            <button
                              type="button"
                              onClick={() => openCloneDialog(mod)}
                              title="Copiar módulo a otra empresa"
                              aria-label={`Copiar ${mod.name} a otra empresa`}
                              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#159F91]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => toggleFavorite(mod)}
                          disabled={togglingFavId === mod.id}
                          title={
                            mod.is_favorite
                              ? "Quitar de favoritos"
                              : "Marcar como favorito"
                          }
                          aria-label={
                            mod.is_favorite
                              ? "Quitar de favoritos"
                              : "Marcar como favorito"
                          }
                          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#D99A55]"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4",
                              mod.is_favorite &&
                                "fill-[#D99A55] text-[#D99A55]"
                            )}
                          />
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-400">
                          {mod.category}
                        </span>
                        {profile.role === "ADMIN" && !selectedOrganization && (
                          mod.is_shared ? (
                            <span className="inline-flex items-center rounded-full border border-[#159F91]/35 bg-[#EBF7F5] px-2 py-0.5 text-[10px] font-semibold text-[#0F7E73]">
                              Multi-Empresa
                            </span>
                          ) : mod.organization_name ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                              <Building2 className="h-2.5 w-2.5 text-slate-400" />
                              {mod.organization_name}
                            </span>
                          ) : null
                        )}
                      </div>
                      <h2 className="mt-0.5 text-base font-semibold text-[#0D1B2A] transition-colors group-hover:text-[#0F7E73]">
                        {mod.name}
                      </h2>
                      <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-slate-600">
                        {mod.description ||
                          "Módulo corporativo integrado en la intranet de Findex."}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 space-y-3 border-t border-slate-100 pt-4">
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>Actualizado: {formatDate(mod.updated_at)}</span>
                    </div>

                    <Button
                      asChild
                      size="sm"
                      className="w-full bg-[#0D1B2A] text-white hover:bg-[#159F91]"
                    >
                      {mod.module_type === "HTML" ? (
                        <a
                          draggable={false}
                          href={`/intranet/modulos/${mod.slug}`}
                        >
                          Abrir módulo
                          <ArrowUpRight className="h-4 w-4" />
                        </a>
                      ) : (
                        <Link
                          draggable={false}
                          href={`/intranet/modulos/${mod.slug}`}
                        >
                          Abrir módulo
                          <ArrowUpRight className="h-4 w-4" />
                        </Link>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal rápido Copiar Módulo a otra empresa (solo ADMIN) */}
      {profile.role === "ADMIN" && (
        <Dialog
          open={Boolean(cloningMod)}
          onOpenChange={(open) => !open && setCloningMod(null)}
        >
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Copy className="h-4 w-4 text-[#159F91]" />
                Copiar módulo a otra empresa
              </DialogTitle>
              <DialogDescription>
                Se creará una copia independiente de{" "}
                <strong>{cloningMod?.name}</strong> (origen:{" "}
                <strong>
                  {cloningMod?.organization_name ||
                    organizations.find(
                      (o) => o.id === cloningMod?.organization_id
                    )?.name ||
                    "Findex"}
                </strong>
                ) para la empresa de destino seleccionada.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCloneModule} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="dash-clone-org">Empresa de destino *</Label>
                <select
                  id="dash-clone-org"
                  required
                  value={cloneTargetOrgId}
                  onChange={(e) => setCloneTargetOrgId(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#159F91] focus:outline-none focus:ring-2 focus:ring-[#159F91]/20"
                >
                  {organizations
                    .filter((o) => o.id !== cloningMod?.organization_id)
                    .map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                        {!org.active ? " (Suspendida)" : ""}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dash-clone-name">Nombre de la copia *</Label>
                <Input
                  id="dash-clone-name"
                  required
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  placeholder="Nombre del módulo en la empresa destino"
                />
                <p className="text-[11px] text-slate-500">
                  La copia tendrá su propia URL, configuración independiente y
                  quedará disponible de inmediato para la empresa destino.
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCloningMod(null)}
                  disabled={cloning}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={cloning || !cloneTargetOrgId || !cloneName.trim()}
                >
                  {cloning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  Copiar módulo
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
