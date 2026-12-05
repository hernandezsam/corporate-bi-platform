"use client";

import { useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  Boxes,
  CalendarClock,
  Check,
  ExternalLink,
  History,
  Info,
  Loader2,
  Package,
  ShoppingBag,
} from "lucide-react";
import {
  LOT_STATUS_LABELS,
  MOVEMENT_TYPE_LABELS,
  PREPARATION_STATUS_LABELS,
  type InventoryLotItem,
  type InventoryMovementItem,
  type JumpsellerProductWithVariants,
  type JumpsellerVariant,
  type ProductRelatedOrderRow,
} from "@/types/jumpseller";
import {
  formatDateTime,
  formatMoney,
  formatQty,
  jumpsellerFetch,
} from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

interface ProductDetailViewProps {
  moduleId: string;
  product: JumpsellerProductWithVariants;
  lots: InventoryLotItem[];
  movements: InventoryMovementItem[];
  orders: ProductRelatedOrderRow[];
  currency: string;
  storeUrl: string;
  canEditCorporate: boolean;
  onBack: () => void;
  onReloadProduct: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

type DetailTab =
  | "general"
  | "inventario"
  | "lotes"
  | "movimientos"
  | "pedidos"
  | "indicadores";

export function ProductDetailView({
  moduleId,
  product,
  lots,
  movements,
  orders,
  currency,
  storeUrl,
  canEditCorporate,
  onBack,
  onReloadProduct,
  onNotify,
}: ProductDetailViewProps) {
  const [tab, setTab] = useState<DetailTab>("general");
  const [savingVarId, setSavingVarId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<string, { min_stock: string; cost: string; track_lots: boolean }>
  >(() => {
    const initial: Record<
      string,
      { min_stock: string; cost: string; track_lots: boolean }
    > = {};
    for (const v of product.variants) {
      initial[v.id] = {
        min_stock: String(v.min_stock),
        cost: v.cost !== null ? String(v.cost) : "",
        track_lots: v.track_lots,
      };
    }
    return initial;
  });

  async function handleSaveVariant(v: JumpsellerVariant) {
    const d = drafts[v.id];
    if (!d) return;
    setSavingVarId(v.id);
    try {
      await jumpsellerFetch(moduleId, `/api/jumpseller/products/${product.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          variant_id: v.id,
          min_stock: Number(d.min_stock) || 0,
          track_lots: d.track_lots,
          cost: d.cost.trim() === "" ? null : Number(d.cost),
        }),
      });
      onNotify("success", `Variante "${v.option_summary}" actualizada.`);
      await onReloadProduct();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo actualizar la variante."
      );
    } finally {
      setSavingVarId(null);
    }
  }

  const publicUrl =
    storeUrl && product.permalink
      ? `${storeUrl.replace(/\/$/, "")}/${product.permalink.replace(/^\//, "")}`
      : null;

  const avgPrice =
    product.variants.length > 0
      ? product.variants.reduce((s, v) => s + v.price, 0) /
        product.variants.length
      : product.price;
  const variantsWithCost = product.variants.filter(
    (v) => v.cost !== null && v.cost > 0
  );
  const avgCost =
    variantsWithCost.length > 0
      ? variantsWithCost.reduce((s, v) => s + (v.cost ?? 0), 0) /
        variantsWithCost.length
      : product.cost;
  const grossMarginPct =
    avgCost !== null && avgPrice > 0
      ? Math.round(((avgPrice - avgCost) / avgPrice) * 1000) / 10
      : null;

  return (
    <div className="space-y-4">
      {/* Cabecera Ficha Individual */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBack}
            className="h-8 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al catálogo
          </Button>
          {product.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.image_url}
              alt={product.name}
              className="h-11 w-11 rounded-lg border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
              <Package className="h-5 w-5" />
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-[#0D1B2A]">
                {product.name}
              </h3>
              <Badge
                variant="outline"
                className={
                  product.status === "available"
                    ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                    : "border-slate-200 bg-slate-50 text-[10px] text-slate-600"
                }
              >
                {product.status}
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              ID Jumpseller:{" "}
              <span className="font-mono font-semibold text-slate-700">
                #{product.jumpseller_product_id}
              </span>{" "}
              · SKU base:{" "}
              <span className="font-mono">
                {product.sku || "Por variante"}
              </span>{" "}
              · Categoría: <strong>{product.category_name}</strong>
              {product.brand ? ` · Marca: ${product.brand}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {publicUrl && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-8 text-xs"
            >
              <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                Ver en tienda
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* 6 Pestañas oficiales de la Ficha de Producto */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-white p-2">
        {(
          [
            { id: "general", label: "1. Información general", icon: Info },
            { id: "inventario", label: "2. Inventario", icon: Boxes },
            {
              id: "lotes",
              label: "3. Lotes y vencimientos",
              icon: CalendarClock,
            },
            {
              id: "movimientos",
              label: "4. Historial de movimientos",
              icon: History,
            },
            {
              id: "pedidos",
              label: "5. Pedidos relacionados",
              icon: ShoppingBag,
            },
            {
              id: "indicadores",
              label: "6. Indicadores y estadísticas",
              icon: BarChart3,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-[#0D1B2A] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: INFORMACIÓN GENERAL + VARIANTES */}
      {tab === "general" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="border-slate-200/90 lg:col-span-5">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                  Datos maestros sincronizados
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-slate-500">Precio venta base</span>
                  <span className="font-mono font-semibold text-[#0D1B2A]">
                    {formatMoney(product.price, currency)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-slate-500">Precio comparación</span>
                  <span className="font-mono text-slate-600">
                    {formatMoney(product.compare_at_price, currency)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-slate-500">Costo unitario</span>
                  <span className="font-mono text-slate-700">
                    {formatMoney(product.cost, currency)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-slate-500">Variantes activas</span>
                  <span className="font-mono font-semibold">
                    {product.variants.length}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Última sincronización</span>
                  <span className="font-mono text-slate-500">
                    {formatDateTime(product.synced_at)}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200/90 lg:col-span-7">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                  Descripción del producto
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs leading-relaxed text-slate-600">
                {product.description ? (
                  <p className="whitespace-pre-line">
                    {product.description.replace(/<[^>]+>/g, " ").trim()}
                  </p>
                ) : (
                  <p className="italic text-slate-400">
                    Sin descripción registrada en Jumpseller.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="border-slate-200/90 overflow-hidden">
            <CardHeader className="py-3 border-b border-slate-100">
              <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
                Variantes y control por SKU ({product.variants.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Variante / Opciones</th>
                    <th className="px-3 py-2.5">SKU</th>
                    <th className="px-3 py-2.5 text-right">Precio</th>
                    <th className="px-3 py-2.5 text-right">Costo</th>
                    <th className="px-3 py-2.5 text-right">Stock Mínimo</th>
                    <th className="px-3 py-2.5 text-center">Control Lotes</th>
                    <th className="px-3 py-2.5 text-right">Publicado JS</th>
                    {canEditCorporate && (
                      <th className="px-4 py-2.5 text-right">Guardar</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {product.variants.map((v) => {
                    const draft = drafts[v.id] ?? {
                      min_stock: String(v.min_stock),
                      cost: v.cost !== null ? String(v.cost) : "",
                      track_lots: v.track_lots,
                    };
                    return (
                      <tr key={v.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-[#0D1B2A]">
                          {v.option_summary}
                          {v.is_default && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                              Base
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-700">
                          {v.sku || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatMoney(v.price, currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {canEditCorporate ? (
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={draft.cost}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [v.id]: { ...draft, cost: e.target.value },
                                }))
                              }
                              className="ml-auto h-7 w-24 text-right font-mono text-xs"
                            />
                          ) : (
                            <span className="font-mono">
                              {formatMoney(v.cost, currency)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {canEditCorporate ? (
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              value={draft.min_stock}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [v.id]: {
                                    ...draft,
                                    min_stock: e.target.value,
                                  },
                                }))
                              }
                              className="ml-auto h-7 w-20 text-right font-mono text-xs"
                            />
                          ) : (
                            <span className="font-mono">
                              {formatQty(v.min_stock)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            disabled={!canEditCorporate}
                            checked={draft.track_lots}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [v.id]: {
                                  ...draft,
                                  track_lots: e.target.checked,
                                },
                              }))
                            }
                            className="rounded border-slate-300"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F7E73]">
                          {v.stock_unlimited
                            ? "∞"
                            : formatQty(v.totals?.published_qty ?? v.published_stock)}
                        </td>
                        {canEditCorporate && (
                          <td className="px-4 py-2.5 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={savingVarId === v.id}
                              onClick={() => handleSaveVariant(v)}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              {savingVarId === v.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3 text-[#159F91]" />
                              )}
                              Guardar
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: INVENTARIO POR VARIANTE Y UBICACIÓN */}
      {tab === "inventario" && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/65 px-4 py-2.5 text-xs text-[#0D1B2A]">
            <strong>Regla única de cálculo:</strong>{" "}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
              Disponible = MAX(0, Físico − Reservado − Bloqueado)
            </code>{" "}
            ·{" "}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
              Diferencia = Disponible − Publicado Jumpseller
            </code>
          </div>

          <Card className="border-slate-200/90 overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Variante / SKU</th>
                    <th className="px-3 py-2.5">Ubicación</th>
                    <th className="px-3 py-2.5 text-right">Físico</th>
                    <th className="px-3 py-2.5 text-right">Reservado</th>
                    <th className="px-3 py-2.5 text-right">Bloqueado</th>
                    <th className="px-3 py-2.5 text-right text-[#0F7E73]">
                      Disponible
                    </th>
                    <th className="px-3 py-2.5 text-right">Publicado JS</th>
                    <th className="px-4 py-2.5 text-right">Diferencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {product.variants.flatMap((v) =>
                    (v.balances && v.balances.length > 0
                      ? v.balances
                      : [
                          {
                            id: `${v.id}-empty`,
                            location_name: "Bodega Principal",
                            physical_qty: 0,
                            reserved_qty: 0,
                            blocked_qty: 0,
                            available_qty: 0,
                            published_qty: v.published_stock,
                            stock_diff: -v.published_stock,
                          },
                        ]
                    ).map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-[#0D1B2A]">
                            {v.option_summary}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {v.sku || "Sin SKU"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {b.location_name}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatQty(b.physical_qty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                          {formatQty(b.reserved_qty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-red-600">
                          {formatQty(b.blocked_qty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-[#0F7E73]">
                          {formatQty(b.available_qty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatQty(b.published_qty)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-semibold ${
                            b.stock_diff !== 0
                              ? "text-amber-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {b.stock_diff > 0 ? "+" : ""}
                          {formatQty(b.stock_diff)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: LOTES Y VENCIMIENTOS (DATOS REALES FASE 3) */}
      {tab === "lotes" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Lotes y Vencimientos FEFO ({lots.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {lots.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Sin lotes registrados aún para este producto. Registra un ingreso
                en la sección Inventario.
              </p>
            ) : (
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Lote</th>
                    <th className="px-3 py-2.5">Variante / SKU</th>
                    <th className="px-3 py-2.5">Ubicación</th>
                    <th className="px-3 py-2.5">Vencimiento</th>
                    <th className="px-3 py-2.5 text-right text-[#0F7E73]">
                      Disponible
                    </th>
                    <th className="px-3 py-2.5 text-right text-amber-700">
                      Reservado
                    </th>
                    <th className="px-3 py-2.5 text-right text-red-600">
                      Bloqueado
                    </th>
                    <th className="px-4 py-2.5">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lots.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono font-bold text-[#0D1B2A]">
                        {l.lot_code}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {l.variant_sku || l.variant_option}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {l.location_name}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {l.expiration_date ?? "Sin venc."}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-[#0F7E73]">
                        {formatQty(l.available_qty)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-amber-700">
                        {formatQty(l.reserved_qty)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-red-600">
                        {formatQty(l.blocked_qty)}
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {LOT_STATUS_LABELS[l.status] || l.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 4: HISTORIAL DE MOVIMIENTOS / KARDEX (DATOS REALES FASE 3) */}
      {tab === "movimientos" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Kardex de Movimientos del Producto ({movements.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {movements.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Sin movimientos registrados todavía para las variantes de este
                producto.
              </p>
            ) : (
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Variante / SKU</th>
                    <th className="px-3 py-2.5">Tipo</th>
                    <th className="px-3 py-2.5">Lote</th>
                    <th className="px-3 py-2.5 text-right">Variación</th>
                    <th className="px-3 py-2.5 text-right">Ant → Post</th>
                    <th className="px-4 py-2.5">Motivo / Doc.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                        {formatDateTime(m.created_at)}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">
                        {m.variant_sku || m.variant_option}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {MOVEMENT_TYPE_LABELS[m.movement_type] ||
                            m.movement_type}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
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
                      <td className="px-4 py-2 text-slate-600">
                        {m.reason || "—"}
                        {m.reference_document ? ` · ${m.reference_document}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 5: PEDIDOS RELACIONADOS Y LOTES ASIGNADOS (DATOS REALES FASE 4) */}
      {tab === "pedidos" && (
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Pedidos Relacionados y Trazabilidad de Lotes ({orders.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {orders.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Sin pedidos sincronizados que incluyan variantes de este
                producto. Sincroniza pedidos desde la sección Pedidos o mediante
                webhooks.
              </p>
            ) : (
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Pedido</th>
                    <th className="px-3 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Cliente</th>
                    <th className="px-3 py-2.5">Variante / SKU</th>
                    <th className="px-3 py-2.5 text-right">Cant.</th>
                    <th className="px-3 py-2.5 text-right">Asig / Desp</th>
                    <th className="px-3 py-2.5">Lotes asignados</th>
                    <th className="px-4 py-2.5">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((ord, idx) => (
                    <tr
                      key={`${ord.sales_order_id}-${ord.variant_sku}-${idx}`}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-2 font-mono font-bold text-[#0D1B2A]">
                        #{ord.order_number}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                        {formatDateTime(ord.order_date)}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {ord.customer_name || "Sin nombre"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-mono text-slate-700">
                          {ord.variant_sku || "—"}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {ord.variant_option}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">
                        {formatQty(ord.quantity)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-600">
                        {formatQty(ord.allocated_qty)} /{" "}
                        <strong className="text-emerald-700">
                          {formatQty(ord.dispatched_qty)}
                        </strong>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#0F7E73]">
                        {ord.lot_codes.length > 0
                          ? ord.lot_codes.join(", ")
                          : "—"}
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {PREPARATION_STATUS_LABELS[ord.preparation_status] ??
                            ord.preparation_status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 6: INDICADORES Y ESTADÍSTICAS */}
      {tab === "indicadores" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-slate-200/90">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Precio promedio venta</p>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {formatMoney(avgPrice, currency)}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200/90">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Costo promedio</p>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {formatMoney(avgCost, currency)}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200/90">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Margen bruto estimado</p>
              <p className="mt-1 text-xl font-bold text-[#0F7E73]">
                {grossMarginPct !== null ? `${grossMarginPct}%` : "Sin costo"}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200/90">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">
                Valorización a precio venta
              </p>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {formatMoney(
                  product.variants.reduce((sum, v) => {
                    const qty =
                      (v.totals?.physical_qty ?? 0) > 0
                        ? v.totals?.physical_qty ?? 0
                        : v.totals?.published_qty ?? v.published_stock;
                    return sum + qty * v.price;
                  }, 0),
                  currency
                )}
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
