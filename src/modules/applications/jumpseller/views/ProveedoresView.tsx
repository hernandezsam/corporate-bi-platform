"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  Edit3,
  Loader2,
  Plus,
  Save,
  Search,
  Truck,
  X,
} from "lucide-react";
import type { JumpsellerBootstrapData, SupplierItem } from "@/types/jumpseller";
import { formatMoney, formatQty, jumpsellerFetch } from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

interface ProveedoresViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onNotify: (type: "success" | "error", text: string) => void;
}

const EMPTY_FORM = {
  tax_id: "",
  name: "",
  contact_name: "",
  email: "",
  phone: "",
  address: "",
  payment_terms: "30 días",
  notes: "",
};

export function ProveedoresView({
  moduleId,
  bootstrap,
  onNotify,
}: ProveedoresViewProps) {
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const canManage = bootstrap.currentUser.permissions.canManagePurchasing;
  const currency = bootstrap.store.currency || "CLP";

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (includeInactive) params.set("includeInactive", "true");
      const res = await jumpsellerFetch<{ suppliers: SupplierItem[] }>(
        moduleId,
        `/api/jumpseller/suppliers?${params.toString()}`
      );
      setSuppliers(res.suppliers);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo cargar la lista de proveedores."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, search, includeInactive, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSuppliers();
    }, 150);
    return () => clearTimeout(t);
  }, [loadSuppliers]);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  }

  function openEdit(s: SupplierItem) {
    setEditingId(s.id);
    setForm({
      tax_id: s.tax_id,
      name: s.name,
      contact_name: s.contact_name,
      email: s.email,
      phone: s.phone,
      address: s.address,
      payment_terms: s.payment_terms,
      notes: s.notes,
    });
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await jumpsellerFetch(moduleId, `/api/jumpseller/suppliers/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        onNotify("success", `Proveedor "${form.name}" actualizado.`);
      } else {
        await jumpsellerFetch(moduleId, "/api/jumpseller/suppliers", {
          method: "POST",
          body: JSON.stringify(form),
        });
        onNotify("success", `Proveedor "${form.name}" registrado.`);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadSuppliers();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo guardar el proveedor."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(s: SupplierItem) {
    try {
      await jumpsellerFetch(moduleId, `/api/jumpseller/suppliers/${s.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !s.active }),
      });
      onNotify(
        "success",
        `Proveedor "${s.name}" ${s.active ? "desactivado" : "reactivado"}.`
      );
      await loadSuppliers();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo cambiar el estado."
      );
    }
  }

  const totalOrders = suppliers.reduce((s, p) => s + p.orders_count, 0);
  const totalPurchased = suppliers.reduce((s, p) => s + p.total_purchased, 0);

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Proveedores listados</p>
            <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
              {formatQty(suppliers.length)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Órdenes de compra asociadas</p>
            <p className="mt-1 text-2xl font-bold text-[#0F7E73]">
              {formatQty(totalOrders)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Volumen total comprado</p>
            <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
              {formatMoney(totalPurchased, currency)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Formulario crear / editar proveedor */}
      {showForm && canManage && (
        <Card className="border-[#159F91]/40 bg-white shadow-sm">
          <CardHeader className="py-3 border-b border-slate-100 flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
              <Building2 className="h-4 w-4 text-[#159F91]" />
              {editingId ? "Editar proveedor" : "Registrar nuevo proveedor"}
            </CardTitle>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">Nombre / Razón Social *</Label>
                  <Input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ej. Distribuidora Comercial SpA"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">RUT / ID Fiscal</Label>
                  <Input
                    value={form.tax_id}
                    onChange={(e) =>
                      setForm({ ...form, tax_id: e.target.value })
                    }
                    placeholder="76.123.456-7"
                    className="h-9 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label className="text-xs">Contacto comercial</Label>
                  <Input
                    value={form.contact_name}
                    onChange={(e) =>
                      setForm({ ...form, contact_name: e.target.value })
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Correo electrónico</Label>
                  <Input
                    type="email"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Teléfono</Label>
                  <Input
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Condiciones de pago</Label>
                  <Input
                    value={form.payment_terms}
                    onChange={(e) =>
                      setForm({ ...form, payment_terms: e.target.value })
                    }
                    placeholder="Contado / 30 días / 60 días"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Dirección</Label>
                  <Input
                    value={form.address}
                    onChange={(e) =>
                      setForm({ ...form, address: e.target.value })
                    }
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Observaciones</Label>
                  <Input
                    value={form.notes}
                    onChange={(e) =>
                      setForm({ ...form, notes: e.target.value })
                    }
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowForm(false)}
                  className="h-8 text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {editingId ? "Guardar cambios" : "Registrar proveedor"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Barra de búsqueda */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Buscar proveedor por nombre, RUT o contacto..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 text-xs"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            Mostrar inactivos
          </label>
        </div>

        {canManage && (
          <Button
            type="button"
            size="sm"
            onClick={openCreate}
            className="h-9 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
          >
            <Plus className="h-3.5 w-3.5" />
            Nuevo proveedor
          </Button>
        )}
      </div>

      {/* Tabla de proveedores */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              Cargando directorio de proveedores...
            </div>
          ) : suppliers.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Truck className="mx-auto h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No hay proveedores registrados
              </p>
              <p className="text-xs text-slate-500">
                Registra tus proveedores para emitir órdenes de compra y trazar
                lotes por origen.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Proveedor / RUT</th>
                  <th className="px-3 py-2.5">Contacto</th>
                  <th className="px-3 py-2.5">Condiciones</th>
                  <th className="px-3 py-2.5 text-right">Órdenes</th>
                  <th className="px-3 py-2.5 text-right">Total Comprado</th>
                  <th className="px-3 py-2.5">Estado</th>
                  {canManage && <th className="px-4 py-2.5 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#0D1B2A]">{s.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {s.tax_id || "Sin RUT"}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-slate-700">
                        {s.contact_name || "—"}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {s.email}
                        {s.phone ? ` · ${s.phone}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {s.payment_terms}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold">
                      {formatQty(s.orders_count)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0D1B2A]">
                      {formatMoney(s.total_purchased, currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={
                          s.active
                            ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                            : "border-slate-200 bg-slate-100 text-[10px] text-slate-500"
                        }
                      >
                        {s.active ? "Activo" : "Inactivo"}
                      </Badge>
                    </td>
                    {canManage && (
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(s)}
                            className="h-7 px-2 text-[11px]"
                          >
                            <Edit3 className="h-3 w-3" />
                            Editar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleToggleActive(s)}
                            className="h-7 px-2 text-[11px]"
                          >
                            {s.active ? "Desactivar" : "Activar"}
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
