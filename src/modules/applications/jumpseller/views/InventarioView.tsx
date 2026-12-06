"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  Loader2,
  Scale,
  Search,
} from "lucide-react";
import type {
  FefoSuggestionItem,
  InventoryLotItem,
  InventoryStockRow,
  JumpsellerBootstrapData,
} from "@/types/jumpseller";
import { formatQty, jumpsellerFetch } from "../jumpseller-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface InventarioViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

type OpKind =
  | "inbound"
  | "outbound"
  | "adjustment_pos"
  | "adjustment_neg"
  | "shrinkage"
  | "damage"
  | "return_in"
  | "transfer"
  | "physical_count";

const OP_LABELS: Record<OpKind, string> = {
  inbound: "Ingreso de inventario (con lote)",
  outbound: "Salida / Despacho (FEFO)",
  adjustment_pos: "Ajuste positivo (+)",
  adjustment_neg: "Ajuste negativo (−)",
  shrinkage: "Registro de merma",
  damage: "Producto dañado",
  return_in: "Devolución de cliente (+)",
  transfer: "Transferencia entre ubicaciones",
  physical_count: "Inventario físico (sistema vs conteo)",
};

export function InventarioView({
  moduleId,
  bootstrap,
  onRefreshBootstrap,
  onNotify,
}: InventarioViewProps) {
  const canOperate = bootstrap.currentUser.permissions.canManageInventory;
  const defaultLocId =
    bootstrap.locations.find((l) => l.is_default)?.id ??
    bootstrap.locations[0]?.id ??
    "";

  const [rows, setRows] = useState<InventoryStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("ALL");
  const [condition, setCondition] = useState("ALL");

  // Modal de operación
  const [opOpen, setOpOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [opKind, setOpKind] = useState<OpKind>("inbound");
  const [variantId, setVariantId] = useState("");
  const [locationId, setLocationId] = useState(defaultLocId);
  const [targetLocationId, setTargetLocationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [countedQty, setCountedQty] = useState("0");
  const [reason, setReason] = useState("");
  const [referenceDocument, setReferenceDocument] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [lotCode, setLotCode] = useState("");
  const [manufacturedDate, setManufacturedDate] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [selectedLotId, setSelectedLotId] = useState("");
  const [notes, setNotes] = useState("");
  const [modalVariantSearch, setModalVariantSearch] = useState("");

  // Lotes del producto seleccionado y sugerencia FEFO en tiempo real
  const [variantLots, setVariantLots] = useState<InventoryLotItem[]>([]);
  const [fefoSuggestions, setFefoSuggestions] = useState<FefoSuggestionItem[]>(
    []
  );

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (locationFilter !== "ALL") params.set("locationId", locationFilter);
      if (condition !== "ALL") params.set("condition", condition);

      const res = await jumpsellerFetch<{ rows: InventoryStockRow[] }>(
        moduleId,
        `/api/jumpseller/inventory?${params.toString()}`
      );
      setRows(res.rows);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo cargar el inventario."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, search, locationFilter, condition, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRows();
    }, 150);
    return () => clearTimeout(t);
  }, [loadRows]);

  // Cargar lotes y simulación FEFO cuando cambia variante/ubicación/cantidad en modal
  useEffect(() => {
    if (!opOpen || !variantId) {
      setVariantLots([]);
      setFefoSuggestions([]);
      return;
    }
    const qtyNum = Number(quantity) || 0;
    const params = new URLSearchParams({ variantId });
    if (locationId) params.set("locationId", locationId);
    if (
      (opKind === "outbound" || opKind === "transfer") &&
      qtyNum > 0
    ) {
      params.set("fefoVariantId", variantId);
      params.set("fefoLocationId", locationId);
      params.set("fefoQty", String(qtyNum));
    }

    let cancelled = false;
    void jumpsellerFetch<{
      lots: InventoryLotItem[];
      fefoPlan: { items: FefoSuggestionItem[] } | null;
    }>(moduleId, `/api/jumpseller/lots?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setVariantLots(res.lots.filter((l) => l.status !== "depleted"));
        setFefoSuggestions(res.fefoPlan?.items ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setVariantLots([]);
          setFefoSuggestions([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [opOpen, variantId, locationId, quantity, opKind, moduleId]);

  const uniqueVariants = useMemo(() => {
    const map = new Map<string, InventoryStockRow>();
    for (const r of rows) {
      if (!map.has(r.variant_id)) map.set(r.variant_id, r);
    }
    return Array.from(map.values());
  }, [rows]);

  const filteredModalVariants = useMemo(() => {
    const q = modalVariantSearch.trim().toLowerCase();
    if (!q) return uniqueVariants;
    return uniqueVariants.filter((v) => {
      if (v.variant_id === variantId) return true;
      return `${v.product_name} ${v.variant_sku} ${v.variant_option}`
        .toLowerCase()
        .includes(q);
    });
  }, [uniqueVariants, modalVariantSearch, variantId]);

  const selectedRow = useMemo(
    () =>
      rows.find(
        (r) => r.variant_id === variantId && r.location_id === locationId
      ) ?? uniqueVariants.find((r) => r.variant_id === variantId),
    [rows, uniqueVariants, variantId, locationId]
  );

  function openOperation(kind: OpKind, row?: InventoryStockRow) {
    const baseRow = row ?? rows[0];
    setOpKind(kind);
    setVariantId(baseRow?.variant_id ?? "");
    setLocationId(baseRow?.location_id ?? defaultLocId);
    const otherLoc = bootstrap.locations.find(
      (l) => l.id !== (baseRow?.location_id ?? defaultLocId)
    );
    setTargetLocationId(otherLoc?.id ?? "");
    setQuantity("1");
    setCountedQty(String(baseRow?.physical_qty ?? 0));
    setReason("");
    setReferenceDocument("");
    setSupplierName("");
    setUnitCost(baseRow?.cost !== null && baseRow?.cost !== undefined ? String(baseRow.cost) : "");
    setLotCode("");
    setManufacturedDate("");
    setExpirationDate("");
    setSelectedLotId("");
    setNotes("");
    setModalVariantSearch("");
    setOpOpen(true);
  }

  async function handleSubmitOperation(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await jumpsellerFetch(moduleId, "/api/jumpseller/inventory/operations", {
        method: "POST",
        body: JSON.stringify({
          operation: opKind,
          variant_id: variantId,
          location_id: locationId,
          quantity: opKind === "physical_count" ? 0 : Number(quantity) || 0,
          counted_qty:
            opKind === "physical_count" ? Number(countedQty) || 0 : null,
          reason: reason.trim(),
          reference_document: referenceDocument.trim(),
          supplier_name: supplierName.trim(),
          notes: notes.trim(),
          unit_cost: unitCost.trim() === "" ? null : Number(unitCost),
          lot_id: selectedLotId || null,
          lot_code: lotCode.trim() || null,
          manufactured_date: manufacturedDate || null,
          expiration_date: expirationDate || null,
          target_location_id:
            opKind === "transfer" ? targetLocationId || null : null,
        }),
      });

      setOpOpen(false);
      onNotify("success", `Operación "${OP_LABELS[opKind]}" registrada en Kardex.`);
      await Promise.all([loadRows(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo ejecutar la operación."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const isInboundLike =
    opKind === "inbound" ||
    opKind === "return_in" ||
    opKind === "adjustment_pos";
  const isOutboundLike =
    opKind === "outbound" ||
    opKind === "adjustment_neg" ||
    opKind === "shrinkage" ||
    opKind === "damage" ||
    opKind === "transfer";

  return (
    <div className="space-y-4">
      {/* Barra de filtros y acciones rápidas */}
      <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                type="search"
                placeholder="Buscar producto, SKU o variante..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 pl-8 text-xs"
              />
            </div>

            {bootstrap.locations.length > 1 && (
              <select
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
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

            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
            >
              <option value="ALL">Todas las condiciones</option>
              <option value="has_physical">Con stock físico (&gt; 0)</option>
              <option value="has_lots">Con lotes activos</option>
              <option value="out_of_stock">Sin stock disponible</option>
              <option value="low_stock">Bajo stock mínimo</option>
              <option value="blocked">Con stock bloqueado</option>
              <option value="diff">Con diferencia vs Jumpseller</option>
            </select>
          </div>

          {canOperate && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={rows.length === 0}
                onClick={() => openOperation("inbound")}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                Ingreso / Lote
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={rows.length === 0}
                onClick={() => openOperation("outbound")}
                className="h-8 text-xs"
              >
                <ArrowUpRight className="h-3.5 w-3.5 text-[#0D1B2A]" />
                Salida FEFO
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={rows.length === 0}
                onClick={() => openOperation("shrinkage")}
                className="h-8 text-xs"
              >
                <Scale className="h-3.5 w-3.5 text-amber-600" />
                Ajuste / Merma
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={rows.length === 0}
                onClick={() => openOperation("physical_count")}
                className="h-8 text-xs"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-[#159F91]" />
                Conteo físico
              </Button>
              {bootstrap.locations.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={rows.length === 0}
                  onClick={() => openOperation("transfer")}
                  className="h-8 text-xs"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 text-slate-600" />
                  Transferir
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
          <span>
            <strong>Fórmula corporativa:</strong>{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[#0D1B2A]">
              Disponible = MAX(0, Físico − Reservado − Bloqueado)
            </code>{" "}
            · Toda operación genera un movimiento inalterable en el Kardex.
          </span>
          <span>
            <strong>{rows.length}</strong> registros SKU × ubicación
          </span>
        </div>
      </div>

      {/* Tabla principal de existencias */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              Cargando saldos de inventario...
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Boxes className="mx-auto h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                Sin existencias para mostrar
              </p>
              <p className="text-xs text-slate-500">
                Primero sincroniza tu catálogo desde Productos o ajusta los
                filtros actuales.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[960px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Producto / Variante</th>
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">Ubicación</th>
                  <th className="px-3 py-2.5 text-right">Físico</th>
                  <th className="px-3 py-2.5 text-right text-amber-700">
                    Reservado
                  </th>
                  <th className="px-3 py-2.5 text-right text-red-600">
                    Bloqueado
                  </th>
                  <th className="px-3 py-2.5 text-right text-[#0F7E73]">
                    Disponible
                  </th>
                  <th className="px-3 py-2.5 text-right">Publicado JS</th>
                  <th className="px-3 py-2.5 text-right">Dif.</th>
                  <th className="px-3 py-2.5">Próx. Venc.</th>
                  {canOperate && (
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr
                    key={`${r.variant_id}-${r.location_id}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-2">
                      <div className="font-semibold text-[#0D1B2A]">
                        {r.product_name}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {r.variant_option} · Mín: {formatQty(r.min_stock)}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {r.variant_sku || "—"}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {r.location_name}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-medium">
                      {formatQty(r.physical_qty)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-amber-700">
                      {formatQty(r.reserved_qty)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-red-600">
                      {formatQty(r.blocked_qty)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-[#0F7E73]">
                      {formatQty(r.available_qty)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatQty(r.published_qty)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold ${
                        r.stock_diff !== 0
                          ? "text-amber-700"
                          : "text-emerald-700"
                      }`}
                    >
                      {r.stock_diff > 0 ? "+" : ""}
                      {formatQty(r.stock_diff)}
                    </td>
                    <td className="px-3 py-2">
                      {r.next_expiration_date ? (
                        <Badge
                          variant="outline"
                          className="border-[#159F91]/30 bg-[#EBF7F5] font-mono text-[10px] text-[#0F7E73]"
                        >
                          {r.next_expiration_date} ({r.active_lots_count})
                        </Badge>
                      ) : r.active_lots_count > 0 ? (
                        <span className="text-[10px] text-slate-500">
                          {r.active_lots_count} lote(s) s/v
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">—</span>
                      )}
                    </td>
                    {canOperate && (
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openOperation("inbound", r)}
                            className="h-7 px-2 text-[11px]"
                            title="Ingreso / Lote"
                          >
                            +
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openOperation("outbound", r)}
                            className="h-7 px-2 text-[11px]"
                            title="Salida FEFO"
                          >
                            −
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openOperation("physical_count", r)}
                            className="h-7 px-2 text-[11px]"
                            title="Conteo físico"
                          >
                            Conteo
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

      {/* Dialog de Operación de Inventario */}
      <Dialog open={opOpen} onOpenChange={setOpOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{OP_LABELS[opKind]}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmitOperation} className="space-y-3.5 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Tipo de operación *</Label>
                <select
                  value={opKind}
                  onChange={(e) => setOpKind(e.target.value as OpKind)}
                  className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {(Object.keys(OP_LABELS) as OpKind[])
                    .filter(
                      (k) => k !== "transfer" || bootstrap.locations.length > 1
                    )
                    .map((k) => (
                      <option key={k} value={k}>
                        {OP_LABELS[k]}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label>Ubicación origen *</Label>
                <select
                  required
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {bootstrap.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>Producto / Variante (SKU) *</Label>
                <span className="text-[10px] text-slate-400">
                  {filteredModalVariants.length} de {uniqueVariants.length}
                </span>
              </div>
              <Input
                type="search"
                placeholder="Filtrar producto o SKU en la lista..."
                value={modalVariantSearch}
                onChange={(e) => setModalVariantSearch(e.target.value)}
                className="h-8 text-xs"
              />
              <select
                required
                value={variantId}
                onChange={(e) => setVariantId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
              >
                {filteredModalVariants.slice(0, 300).map((v) => (
                  <option key={v.variant_id} value={v.variant_id}>
                    {v.product_name} — {v.variant_option} ({v.variant_sku || "Sin SKU"})
                  </option>
                ))}
              </select>
              {selectedRow && (
                <p className="text-[11px] text-slate-500">
                  Saldo actual en ubicación: Físico{" "}
                  <strong>{formatQty(selectedRow.physical_qty)}</strong> ·
                  Disponible{" "}
                  <strong className="text-[#0F7E73]">
                    {formatQty(selectedRow.available_qty)}
                  </strong>{" "}
                  · Bloqueado{" "}
                  <strong className="text-red-600">
                    {formatQty(selectedRow.blocked_qty)}
                  </strong>
                </p>
              )}
            </div>

            {opKind === "transfer" && (
              <div className="space-y-1">
                <Label>Ubicación destino *</Label>
                <select
                  required
                  value={targetLocationId}
                  onChange={(e) => setTargetLocationId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {bootstrap.locations
                    .filter((l) => l.id !== locationId)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {opKind === "physical_count" ? (
              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] text-slate-500">Stock en sistema</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#0D1B2A]">
                    {formatQty(selectedRow?.physical_qty ?? 0)}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label>Cantidad contada *</Label>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={countedQty}
                    onChange={(e) => setCountedQty(e.target.value)}
                    className="h-9 bg-white font-mono text-xs"
                  />
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Diferencia</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold ${
                      (Number(countedQty) || 0) -
                        (selectedRow?.physical_qty ?? 0) ===
                      0
                        ? "text-emerald-700"
                        : "text-amber-700"
                    }`}
                  >
                    {(Number(countedQty) || 0) -
                      (selectedRow?.physical_qty ?? 0) >
                    0
                      ? "+"
                      : ""}
                    {formatQty(
                      (Number(countedQty) || 0) -
                        (selectedRow?.physical_qty ?? 0)
                    )}
                  </p>
                </div>
                {variantLots.length > 0 && (
                  <div className="sm:col-span-3 space-y-1 border-t border-slate-200 pt-2">
                    <Label className="text-[11px]">
                      Lote a cuadrar (opcional — si queda automático ajusta FEFO / crea lote de ajuste)
                    </Label>
                    <select
                      value={selectedLotId}
                      onChange={(e) => setSelectedLotId(e.target.value)}
                      className="flex h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="">
                        Automático (cuadra lotes FEFO automáticamente)
                      </option>
                      {variantLots.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.lot_code} · Vence: {l.expiration_date ?? "Sin venc."} ·
                          Disp: {formatQty(l.available_qty)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Cantidad *</Label>
                  <Input
                    type="number"
                    min={0.0001}
                    step="any"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Costo unitario (opcional)</Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            {/* Campos de Lote para ingresos */}
            {isInboundLike && (
              <div className="space-y-3 rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/40 p-3">
                <p className="font-semibold text-[#0D1B2A]">
                  Datos de Lote y Vencimiento (FEFO)
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label>Código de lote</Label>
                    <Input
                      placeholder="Auto si queda vacío"
                      value={lotCode}
                      onChange={(e) => setLotCode(e.target.value)}
                      className="h-8 bg-white font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Fecha fabricación</Label>
                    <Input
                      type="date"
                      value={manufacturedDate}
                      onChange={(e) => setManufacturedDate(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Fecha vencimiento</Label>
                    <Input
                      type="date"
                      value={expirationDate}
                      onChange={(e) => setExpirationDate(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Proveedor</Label>
                    <Input
                      placeholder="Nombre del proveedor"
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Factura / Guía / Doc. compra</Label>
                    <Input
                      placeholder="Ej. FAC-10452"
                      value={referenceDocument}
                      onChange={(e) => setReferenceDocument(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Selector de lote y vista previa FEFO para salidas / mermas / transferencias */}
            {isOutboundLike && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="space-y-1">
                  <Label>Lote a descontar</Label>
                  <select
                    value={selectedLotId}
                    onChange={(e) => setSelectedLotId(e.target.value)}
                    className="flex h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="">
                      Automático FEFO (primero el vencimiento más próximo)
                    </option>
                    {variantLots.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.lot_code} · Vence: {l.expiration_date ?? "Sin venc."} ·
                        Disp: {formatQty(l.available_qty)}
                        {l.blocked_qty > 0
                          ? ` / Bloq: ${formatQty(l.blocked_qty)}`
                          : ""}{" "}
                        ({l.status})
                      </option>
                    ))}
                  </select>
                </div>

                {!selectedLotId && fefoSuggestions.length > 0 && (
                  <div className="rounded border border-[#159F91]/30 bg-[#EBF7F5]/70 p-2 text-[11px] text-[#0D1B2A]">
                    <p className="font-semibold text-[#0F7E73]">
                      Sugerencia FEFO aplicada automáticamente:
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {fefoSuggestions.map((s) => (
                        <li key={s.lot_id}>
                          • Lote <strong className="font-mono">{s.lot_code}</strong>{" "}
                          (vence {s.expiration_date ?? "s/f"}): tomar{" "}
                          <strong>{formatQty(s.suggested_take)} uds</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Motivo / Justificación *</Label>
                <Input
                  required
                  placeholder="Ej. Recepción proveedor, despacho, rotura..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              {!isInboundLike && (
                <div className="space-y-1">
                  <Label>Documento de referencia</Label>
                  <Input
                    placeholder="Guía, OC, acta o pedido"
                    value={referenceDocument}
                    onChange={(e) => setReferenceDocument(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label>Observaciones</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Detalle adicional para trazabilidad..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting || !variantId || !locationId}
                className="bg-[#0D1B2A] hover:bg-[#159F91]"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirmar operación
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
