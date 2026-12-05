"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Download,
  History,
  Loader2,
  Lock,
  Search,
} from "lucide-react";
import {
  MOVEMENT_TYPE_LABELS,
  type InventoryMovementItem,
  type InventoryMovementType,
  type JumpsellerBootstrapData,
} from "@/types/jumpseller";
import {
  formatDateTime,
  formatQty,
  jumpsellerFetch,
} from "../jumpseller-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface MovimientosKardexViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onNotify: (type: "success" | "error", text: string) => void;
}

export function MovimientosKardexView({
  moduleId,
  bootstrap,
  onNotify,
}: MovimientosKardexViewProps) {
  const [movements, setMovements] = useState<InventoryMovementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [locationId, setLocationId] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const loadMovements = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (typeFilter !== "ALL") params.set("type", typeFilter);
      if (locationId !== "ALL") params.set("locationId", locationId);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);

      const res = await jumpsellerFetch<{ movements: InventoryMovementItem[] }>(
        moduleId,
        `/api/jumpseller/movements?${params.toString()}`
      );
      setMovements(res.movements);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo cargar el historial de movimientos."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, search, typeFilter, locationId, fromDate, toDate, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadMovements();
    }, 150);
    return () => clearTimeout(t);
  }, [loadMovements]);

  function handleExportCsv() {
    const headers = [
      "Fecha",
      "Producto",
      "Variante",
      "SKU",
      "Ubicación",
      "Tipo",
      "Lote",
      "Variación",
      "Stock Anterior",
      "Stock Posterior",
      "Usuario",
      "Motivo",
      "Documento",
      "Proveedor",
    ];
    const rows = [
      headers,
      ...movements.map((m) => [
        m.created_at,
        m.product_name,
        m.variant_option,
        m.variant_sku,
        m.location_name,
        MOVEMENT_TYPE_LABELS[m.movement_type] || m.movement_type,
        m.lot_code || "",
        String(m.signed_delta),
        String(m.previous_stock),
        String(m.new_stock),
        m.created_by_name,
        m.reason,
        m.reference_document,
        m.supplier_name,
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";"))
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Kardex_Jumpseller_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Aviso de inmutabilidad */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#159F91]/30 bg-[#EBF7F5]/60 px-4 py-2.5 text-xs text-[#0D1B2A]">
        <span className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#159F91]" />
          <span>
            <strong>Kardex inalterable:</strong> los movimientos confirmados no
            pueden editarse ni eliminarse en base de datos. Cualquier corrección
            se realiza mediante un movimiento compensatorio trazable.
          </span>
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={movements.length === 0}
          onClick={handleExportCsv}
          className="h-8 bg-white text-xs"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Button>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar SKU, producto, lote, documento o usuario..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 pl-8 text-xs"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
        >
          <option value="ALL">Todos los tipos</option>
          {(Object.keys(MOVEMENT_TYPE_LABELS) as InventoryMovementType[]).map(
            (k) => (
              <option key={k} value={k}>
                {MOVEMENT_TYPE_LABELS[k]}
              </option>
            )
          )}
        </select>

        {bootstrap.locations.length > 1 && (
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
          >
            <option value="ALL">Todas las ubicaciones</option>
            {bootstrap.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="h-9 rounded-md border border-slate-200 px-2 text-xs"
          title="Desde"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="h-9 rounded-md border border-slate-200 px-2 text-xs"
          title="Hasta"
        />
      </div>

      {/* Tabla Kardex */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              Cargando Kardex de movimientos...
            </div>
          ) : movements.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-xs text-slate-500">
              <History className="mx-auto h-8 w-8 text-slate-300" />
              <p>Sin movimientos registrados para los filtros seleccionados.</p>
            </div>
          ) : (
            <table className="w-full min-w-[1000px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Fecha y hora</th>
                  <th className="px-3 py-2.5">Producto / SKU</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5">Lote</th>
                  <th className="px-3 py-2.5 text-right">Variación</th>
                  <th className="px-3 py-2.5 text-right">Stock Ant → Post</th>
                  <th className="px-3 py-2.5">Ubicación</th>
                  <th className="px-3 py-2.5">Responsable</th>
                  <th className="px-4 py-2.5">Motivo / Documento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                      {formatDateTime(m.created_at)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#0D1B2A]">
                        {m.product_name}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {m.variant_sku || m.variant_option}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant="outline" className="text-[10px]">
                        {MOVEMENT_TYPE_LABELS[m.movement_type] ||
                          m.movement_type}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {m.lot_code || "—"}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-bold ${
                        m.signed_delta > 0
                          ? "text-emerald-700"
                          : m.signed_delta < 0
                            ? "text-red-600"
                            : "text-slate-500"
                      }`}
                    >
                      {m.signed_delta > 0 ? "+" : ""}
                      {formatQty(m.signed_delta)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-600">
                      {formatQty(m.previous_stock)} →{" "}
                      <strong className="text-[#0D1B2A]">
                        {formatQty(m.new_stock)}
                      </strong>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {m.location_name}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-700">
                      {m.created_by_name}
                    </td>
                    <td className="px-4 py-2 text-[11px] text-slate-600">
                      <div>{m.reason || "—"}</div>
                      {(m.reference_document || m.supplier_name) && (
                        <div className="text-[10px] text-slate-400">
                          {[m.reference_document, m.supplier_name]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      )}
                    </td>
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
