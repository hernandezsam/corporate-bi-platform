"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Lock,
  Plus,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  CrmBootstrapData,
  CrmCatalogType,
  CrmCurrency,
} from "@/types/crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

interface SettingsViewProps {
  bootstrap: CrmBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
}

type SettingsTab =
  | "general"
  | "stages"
  | "sources"
  | "activity_types"
  | "products"
  | "catalogs";

const CATALOG_LABELS: Record<CrmCatalogType, string> = {
  industry: "Industrias / Rubros",
  company_status: "Estados comerciales de empresa",
  lead_status: "Estados de prospectos",
  loss_reason: "Motivos de pérdida",
  priority: "Prioridades",
};

export function SettingsView({
  bootstrap,
  onRefreshBootstrap,
}: SettingsViewProps) {
  const isAdmin = bootstrap.canManageSettings;
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  // Parámetros generales
  const [visibilityScope, setVisibilityScope] = useState(
    bootstrap.settings.visibility_scope || "own"
  );
  const [defaultCurrency, setDefaultCurrency] = useState(
    bootstrap.settings.default_currency || "CLP"
  );
  const [ufRate, setUfRate] = useState(
    bootstrap.settings.uf_reference_clp || "38500"
  );
  const [usdRate, setUsdRate] = useState(
    bootstrap.settings.usd_reference_clp || "960"
  );

  // Nueva etapa
  const [newStageName, setNewStageName] = useState("");
  const [newStageProb, setNewStageProb] = useState("25");
  const [newStageColor, setNewStageColor] = useState("#159F91");
  const [newStageOrder, setNewStageOrder] = useState("5");

  // Nuevo origen
  const [newSourceName, setNewSourceName] = useState("");
  const [newSourceDesc, setNewSourceDesc] = useState("");

  // Nuevo tipo actividad
  const [newActName, setNewActName] = useState("");
  const [newActColor, setNewActColor] = useState("#159F91");

  // Nuevo producto/servicio
  const [newProdName, setNewProdName] = useState("");
  const [newProdPrice, setNewProdPrice] = useState("0");
  const [newProdCurrency, setNewProdCurrency] = useState<CrmCurrency>("UF");
  const [newProdDesc, setNewProdDesc] = useState("");

  // Nuevo item catálogo
  const [catalogType, setCatalogType] = useState<CrmCatalogType>("industry");
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatColor, setNewCatColor] = useState("#159F91");

  async function mutate(
    method: "POST" | "PATCH" | "DELETE",
    body?: Record<string, unknown>,
    query?: string
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const url = query ? `/api/crm/config?${query}` : "/api/crm/config";
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          kind: "err",
          text: json.error || "No fue posible aplicar el cambio.",
        });
        return false;
      }
      await onRefreshBootstrap();
      setFeedback({
        kind: "ok",
        text: "Configuración actualizada correctamente.",
      });
      return true;
    } catch {
      setFeedback({ kind: "err", text: "Error de red al guardar cambios." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveGeneralSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const entries = [
        { key: "visibility_scope", value: visibilityScope },
        { key: "default_currency", value: defaultCurrency },
        { key: "uf_reference_clp", value: ufRate },
        { key: "usd_reference_clp", value: usdRate },
      ];
      for (const entry of entries) {
        const res = await fetch("/api/crm/config", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resource: "setting",
            key: entry.key,
            data: { value: entry.value },
          }),
        });
        if (!res.ok) {
          const j = await res.json();
          setFeedback({
            kind: "err",
            text: j.error || `Error guardando ${entry.key}`,
          });
          return;
        }
      }
      await onRefreshBootstrap();
      setFeedback({
        kind: "ok",
        text: "Parámetros generales guardados correctamente.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <Lock className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-base font-bold text-[#0D1B2A]">
          Configuración reservada a Administradores
        </h3>
        <p className="mt-1.5 text-xs text-slate-600">
          Solo los administradores de <strong>{bootstrap.activeOrganization.name}</strong>{" "}
          (rol <strong>ORG_ADMIN</strong> o <strong>ADMIN</strong>) pueden modificar etapas del
          pipeline, catálogos comerciales, productos/servicios y políticas de visibilidad.
        </p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          <span>
            Visibilidad actual:{" "}
            <strong>
              {bootstrap.settings.visibility_scope === "all"
                ? "Equipo completo"
                : "Solo mis registros"}
            </strong>
          </span>
          <span>·</span>
          <span>
            Moneda base: <strong>{bootstrap.settings.default_currency || "CLP"}</strong>
          </span>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: "general", label: "Parámetros generales" },
    { id: "stages", label: "Etapas Kanban" },
    { id: "sources", label: "Orígenes" },
    { id: "activity_types", label: "Tipos de actividad" },
    { id: "products", label: "Productos y servicios" },
    { id: "catalogs", label: "Catálogos" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex items-center gap-2">
          <Settings className="h-4 w-4 text-[#159F91]" />
          <div>
            <h3 className="text-sm font-bold text-[#0D1B2A]">
              Configuración CRM — {bootstrap.activeOrganization.name}
            </h3>
            <p className="text-[11px] text-slate-500">
              Los cambios aplican únicamente a la empresa{" "}
              <strong>{bootstrap.activeOrganization.name}</strong> y no afectan a otras organizaciones.
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="border-[#159F91]/40 bg-[#EBF7F5] text-[10px] text-[#0F7E73]"
        >
          <ShieldCheck className="mr-1 h-3 w-3" />
          Acceso ADMIN
        </Badge>
      </div>

      {/* Pestañas */}
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setFeedback(null);
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? "border-[#0D1B2A] bg-[#0D1B2A] text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            feedback.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {feedback.kind === "ok" && <CheckCircle2 className="h-4 w-4" />}
          {feedback.text}
        </div>
      )}

      {/* 1. Parámetros Generales */}
      {activeTab === "general" && (
        <form
          onSubmit={saveGeneralSettings}
          className="max-w-2xl space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs shadow-sm"
        >
          <div>
            <Label className="text-xs font-semibold text-[#0D1B2A]">
              Alcance de visibilidad de registros para usuarios estándar (USER)
            </Label>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Controlado directamente por Row Level Security (RLS) en Supabase
              PostgreSQL. Los administradores siempre mantienen supervisión
              global.
            </p>
            <select
              value={visibilityScope}
              onChange={(e) => setVisibilityScope(e.target.value)}
              className="mt-2 h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
            >
              <option value="own">
                Solo sus registros propios y asignados (own — recomendado)
              </option>
              <option value="all">
                Equipo comercial completo (all — visibilidad compartida)
              </option>
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-xs">Moneda predeterminada</Label>
              <select
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
              >
                <option value="CLP">CLP (Peso chileno)</option>
                <option value="UF">UF (Unidad de Fomento)</option>
                <option value="USD">USD (Dólar estadounidense)</option>
              </select>
            </div>
            <div>
              <Label className="text-xs">Valor referencia UF (CLP)</Label>
              <Input
                type="number"
                min={1}
                value={ufRate}
                onChange={(e) => setUfRate(e.target.value)}
                className="mt-1 h-9 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Valor referencia USD (CLP)</Label>
              <Input
                type="number"
                min={1}
                value={usdRate}
                onChange={(e) => setUsdRate(e.target.value)}
                className="mt-1 h-9 text-xs"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            Zona horaria corporativa fija:{" "}
            <strong>{bootstrap.settings.timezone || "America/Santiago"}</strong>{" "}
            · Los usuarios del CRM se administran desde el módulo principal{" "}
            <strong>Administración → Usuarios y Módulos</strong> de la intranet
            (sin cuentas duplicadas).
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={busy}
            className="bg-[#159F91] text-white hover:bg-[#12877B]"
          >
            {busy ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="mr-1.5 h-3.5 w-3.5" />
            )}
            Guardar parámetros
          </Button>
        </form>
      )}

      {/* 2. Etapas del Pipeline */}
      {activeTab === "stages" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
              Agregar etapa al embudo
            </h4>
            <div className="grid gap-2.5 sm:grid-cols-5">
              <Input
                placeholder="Nombre de la etapa"
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
                className="h-8 text-xs sm:col-span-2"
              />
              <Input
                type="number"
                min={0}
                max={100}
                placeholder="Probabilidad %"
                value={newStageProb}
                onChange={(e) => setNewStageProb(e.target.value)}
                className="h-8 text-xs"
              />
              <div className="flex items-center gap-1.5">
                <Input
                  type="color"
                  value={newStageColor}
                  onChange={(e) => setNewStageColor(e.target.value)}
                  className="h-8 w-12 p-1"
                />
                <Input
                  type="number"
                  min={1}
                  placeholder="Orden"
                  value={newStageOrder}
                  onChange={(e) => setNewStageOrder(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <Button
                size="sm"
                disabled={busy || newStageName.trim().length < 2}
                onClick={async () => {
                  const ok = await mutate("POST", {
                    resource: "stage",
                    data: {
                      name: newStageName.trim(),
                      default_probability: Number(newStageProb) || 20,
                      color: newStageColor,
                      sort_order: Number(newStageOrder) || 10,
                    },
                  });
                  if (ok) setNewStageName("");
                }}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Crear etapa
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3.5 py-2.5">Orden</th>
                  <th className="px-3.5 py-2.5">Etapa</th>
                  <th className="px-3.5 py-2.5">Probabilidad base</th>
                  <th className="px-3.5 py-2.5">Tipo</th>
                  <th className="px-3.5 py-2.5">Estado</th>
                  <th className="px-3.5 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bootstrap.stages.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50">
                    <td className="px-3.5 py-2 font-mono text-slate-500">
                      {st.sort_order}
                    </td>
                    <td className="px-3.5 py-2 font-medium text-[#0D1B2A]">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: st.color }}
                        />
                        {st.name}
                      </span>
                    </td>
                    <td className="px-3.5 py-2">{st.default_probability}%</td>
                    <td className="px-3.5 py-2">
                      {st.is_won ? (
                        <Badge className="bg-emerald-100 text-emerald-800">
                          Cierre ganado
                        </Badge>
                      ) : st.is_lost ? (
                        <Badge className="bg-red-100 text-red-700">
                          Cierre perdido
                        </Badge>
                      ) : (
                        <span className="text-slate-500">En proceso</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2">
                      <Badge variant={st.active ? "default" : "secondary"}>
                        {st.active ? "Activa" : "Inactiva"}
                      </Badge>
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px]"
                        disabled={busy}
                        onClick={() =>
                          mutate("PATCH", {
                            resource: "stage",
                            id: st.id,
                            data: { active: !st.active },
                          })
                        }
                      >
                        {st.active ? "Desactivar" : "Activar"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Orígenes de prospectos */}
      {activeTab === "sources" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
              Nuevo origen de captación
            </h4>
            <div className="grid gap-2.5 sm:grid-cols-4">
              <Input
                placeholder="Ej: Webinar tributario"
                value={newSourceName}
                onChange={(e) => setNewSourceName(e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                placeholder="Descripción opcional"
                value={newSourceDesc}
                onChange={(e) => setNewSourceDesc(e.target.value)}
                className="h-8 text-xs sm:col-span-2"
              />
              <Button
                size="sm"
                disabled={busy || newSourceName.trim().length < 2}
                onClick={async () => {
                  const ok = await mutate("POST", {
                    resource: "source",
                    data: {
                      name: newSourceName.trim(),
                      description: newSourceDesc.trim(),
                    },
                  });
                  if (ok) {
                    setNewSourceName("");
                    setNewSourceDesc("");
                  }
                }}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Agregar origen
              </Button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {bootstrap.sources.map((src) => (
              <div
                key={src.id}
                className="flex items-center justify-between px-4 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#0D1B2A]">{src.name}</p>
                  {src.description && (
                    <p className="text-[11px] text-slate-500">
                      {src.description}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    disabled={busy}
                    onClick={() =>
                      mutate("PATCH", {
                        resource: "source",
                        id: src.id,
                        data: { active: !src.active },
                      })
                    }
                  >
                    {src.active ? "Desactivar" : "Activar"}
                  </Button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      mutate(
                        "DELETE",
                        undefined,
                        `resource=source&id=${src.id}`
                      )
                    }
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Eliminar origen"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Tipos de actividad */}
      {activeTab === "activity_types" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
              Nuevo tipo de actividad
            </h4>
            <div className="flex flex-wrap gap-2.5">
              <Input
                placeholder="Ej: Auditoría diagnóstica"
                value={newActName}
                onChange={(e) => setNewActName(e.target.value)}
                className="h-8 max-w-xs text-xs"
              />
              <Input
                type="color"
                value={newActColor}
                onChange={(e) => setNewActColor(e.target.value)}
                className="h-8 w-12 p-1"
              />
              <Button
                size="sm"
                disabled={busy || newActName.trim().length < 2}
                onClick={async () => {
                  const ok = await mutate("POST", {
                    resource: "activity_type",
                    data: { name: newActName.trim(), color: newActColor },
                  });
                  if (ok) setNewActName("");
                }}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Agregar tipo
              </Button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {bootstrap.activityTypes.map((at) => (
              <div
                key={at.id}
                className="flex items-center justify-between px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: at.color }}
                  />
                  <span className="font-semibold text-[#0D1B2A]">{at.name}</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    ({at.code})
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px]"
                  disabled={busy}
                  onClick={() =>
                    mutate("PATCH", {
                      resource: "activity_type",
                      id: at.id,
                      data: { active: !at.active },
                    })
                  }
                >
                  {at.active ? "Desactivar" : "Activar"}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Productos y servicios */}
      {activeTab === "products" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
              Agregar producto o servicio Findex
            </h4>
            <div className="grid gap-2.5 sm:grid-cols-5">
              <Input
                placeholder="Nombre del servicio"
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                className="h-8 text-xs sm:col-span-2"
              />
              <Input
                type="number"
                min={0}
                placeholder="Precio referencial"
                value={newProdPrice}
                onChange={(e) => setNewProdPrice(e.target.value)}
                className="h-8 text-xs"
              />
              <select
                value={newProdCurrency}
                onChange={(e) =>
                  setNewProdCurrency(e.target.value as CrmCurrency)
                }
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
              >
                <option value="UF">UF</option>
                <option value="CLP">CLP</option>
                <option value="USD">USD</option>
              </select>
              <Button
                size="sm"
                disabled={busy || newProdName.trim().length < 2}
                onClick={async () => {
                  const ok = await mutate("POST", {
                    resource: "product",
                    data: {
                      name: newProdName.trim(),
                      description: newProdDesc.trim(),
                      default_price: Number(newProdPrice) || 0,
                      currency: newProdCurrency,
                    },
                  });
                  if (ok) {
                    setNewProdName("");
                    setNewProdDesc("");
                    setNewProdPrice("0");
                  }
                }}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Agregar
              </Button>
            </div>
            <Input
              placeholder="Descripción breve (opcional)"
              value={newProdDesc}
              onChange={(e) => setNewProdDesc(e.target.value)}
              className="mt-2 h-8 text-xs"
            />
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {bootstrap.products.map((prod) => (
              <div
                key={prod.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#0D1B2A]">{prod.name}</p>
                  {prod.description && (
                    <p className="text-[11px] text-slate-500">
                      {prod.description}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {prod.currency} {prod.default_price}
                  </Badge>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    disabled={busy}
                    onClick={() =>
                      mutate("PATCH", {
                        resource: "product",
                        id: prod.id,
                        data: { active: !prod.active },
                      })
                    }
                  >
                    {prod.active ? "Desactivar" : "Activar"}
                  </Button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      mutate(
                        "DELETE",
                        undefined,
                        `resource=product&id=${prod.id}`
                      )
                    }
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Eliminar servicio"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. Catálogos dinámicos */}
      {activeTab === "catalogs" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid gap-2.5 sm:grid-cols-4">
              <select
                value={catalogType}
                onChange={(e) =>
                  setCatalogType(e.target.value as CrmCatalogType)
                }
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
              >
                {Object.entries(CATALOG_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Nueva etiqueta..."
                value={newCatLabel}
                onChange={(e) => setNewCatLabel(e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                type="color"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                className="h-8 w-14 p-1"
              />
              <Button
                size="sm"
                disabled={busy || newCatLabel.trim().length < 2}
                onClick={async () => {
                  const ok = await mutate("POST", {
                    resource: "catalog",
                    data: {
                      catalog_type: catalogType,
                      label: newCatLabel.trim(),
                      color: newCatColor,
                    },
                  });
                  if (ok) setNewCatLabel("");
                }}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#12877B]"
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Agregar ítem
              </Button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {bootstrap.catalogs
              .filter((c) => c.catalog_type === catalogType)
              .map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-medium text-[#0D1B2A]">
                      {item.label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      ({item.code})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-[11px]"
                      disabled={busy}
                      onClick={() =>
                        mutate("PATCH", {
                          resource: "catalog",
                          id: item.id,
                          data: { active: !item.active },
                        })
                      }
                    >
                      {item.active ? "Desactivar" : "Activar"}
                    </Button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        mutate(
                          "DELETE",
                          undefined,
                          `resource=catalog&id=${item.id}`
                        )
                      }
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="Eliminar ítem"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
