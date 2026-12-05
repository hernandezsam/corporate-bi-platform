"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Package,
  RefreshCw,
  Search,
} from "lucide-react";
import type {
  InventoryLotItem,
  InventoryMovementItem,
  JumpsellerBootstrapData,
  JumpsellerProductWithVariants,
  ProductRelatedOrderRow,
} from "@/types/jumpseller";
import {
  formatMoney,
  formatQty,
  jumpsellerFetch,
} from "../jumpseller-client";
import { ProductDetailView } from "./ProductDetailView";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface ProductosCatalogViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  syncing: boolean;
  onSyncProducts: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

export function ProductosCatalogView({
  moduleId,
  bootstrap,
  syncing,
  onSyncProducts,
  onNotify,
}: ProductosCatalogViewProps) {
  const [products, setProducts] = useState<JumpsellerProductWithVariants[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [stockFilter, setStockFilter] = useState("ALL");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedProduct, setSelectedProduct] =
    useState<JumpsellerProductWithVariants | null>(null);
  const [selectedLots, setSelectedLots] = useState<InventoryLotItem[]>([]);
  const [selectedMovements, setSelectedMovements] = useState<
    InventoryMovementItem[]
  >([]);
  const [selectedOrders, setSelectedOrders] = useState<
    ProductRelatedOrderRow[]
  >([]);

  const currency = bootstrap.store.currency || "CLP";

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (category !== "ALL") params.set("category", category);
      if (status !== "ALL") params.set("status", status);
      if (stockFilter !== "ALL") params.set("stockFilter", stockFilter);

      const res = await jumpsellerFetch<{
        products: JumpsellerProductWithVariants[];
      }>(moduleId, `/api/jumpseller/products?${params.toString()}`);
      setProducts(res.products);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo cargar el catálogo de productos."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, search, category, status, stockFilter, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadProducts();
    }, 180);
    return () => clearTimeout(t);
  }, [loadProducts, bootstrap.store.last_products_sync_at]);

  async function openProductDetail(productId: string) {
    try {
      const res = await jumpsellerFetch<{
        product: JumpsellerProductWithVariants;
        lots?: InventoryLotItem[];
        movements?: InventoryMovementItem[];
        orders?: ProductRelatedOrderRow[];
      }>(moduleId, `/api/jumpseller/products/${productId}`);
      setSelectedProduct(res.product);
      setSelectedLots(res.lots ?? []);
      setSelectedMovements(res.movements ?? []);
      setSelectedOrders(res.orders ?? []);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo cargar la ficha."
      );
    }
  }

  if (selectedProduct) {
    return (
      <ProductDetailView
        moduleId={moduleId}
        product={selectedProduct}
        lots={selectedLots}
        movements={selectedMovements}
        orders={selectedOrders}
        currency={currency}
        storeUrl={bootstrap.store.store_url}
        canEditCorporate={bootstrap.currentUser.permissions.canManageInventory}
        onBack={() => {
          setSelectedProduct(null);
          void loadProducts();
        }}
        onReloadProduct={() => openProductDetail(selectedProduct.id)}
        onNotify={onNotify}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Barra de filtros y sincronización */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Buscar por nombre, SKU, variante o marca..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 text-xs"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Todas las categorías</option>
            {bootstrap.categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Todos los estados</option>
            <option value="available">Disponible (available)</option>
            <option value="not-available">No disponible</option>
            <option value="disabled">Deshabilitado</option>
          </select>

          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Todo el stock</option>
            <option value="out_of_stock">Sin stock</option>
            <option value="low_stock">Bajo stock mínimo</option>
            <option value="diff">Con diferencia vs Jumpseller</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">
            <strong>{products.length}</strong> productos
          </span>
          {bootstrap.currentUser.permissions.canSyncCatalog && (
            <Button
              type="button"
              size="sm"
              disabled={syncing || !bootstrap.credentialsConfigured}
              onClick={async () => {
                await onSyncProducts();
                await loadProducts();
              }}
              className="h-9 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Sincronizando..." : "Sincronizar catálogo"}
            </Button>
          )}
        </div>
      </div>

      {/* Tabla principal de catálogo con variantes desplegables */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              Cargando catálogo de productos y variantes...
            </div>
          ) : products.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Package className="mx-auto h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No hay productos para mostrar
              </p>
              <p className="mx-auto max-w-md text-xs text-slate-500">
                {bootstrap.kpis.products_total === 0
                  ? bootstrap.credentialsConfigured
                    ? "Ejecuta «Sincronizar catálogo» para importar los productos y variantes reales desde tu tienda Jumpseller."
                    : "Un administrador debe pegar las credenciales de Jumpseller en Configuración y luego ejecutar «Sincronizar catálogo»."
                  : "Ajusta los filtros de búsqueda, categoría o estado."}
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="w-8 px-2 py-2.5" />
                  <th className="px-3 py-2.5">Producto</th>
                  <th className="px-3 py-2.5">SKU / Variantes</th>
                  <th className="px-3 py-2.5">Categoría</th>
                  <th className="px-3 py-2.5 text-right">Precio</th>
                  <th className="px-3 py-2.5 text-right">Físico</th>
                  <th className="px-3 py-2.5 text-right text-[#0F7E73]">
                    Disponible
                  </th>
                  <th className="px-3 py-2.5 text-right">Publicado JS</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-4 py-2.5 text-right">Ficha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const isExpanded = Boolean(expandedIds[p.id]);
                  return (
                    <Fragment key={p.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedIds((prev) => ({
                                ...prev,
                                [p.id]: !prev[p.id],
                              }))
                            }
                            className="rounded p-1 text-slate-500 hover:bg-slate-200/70"
                            title="Ver variantes"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            {p.image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={p.image_url}
                                alt={p.name}
                                className="h-9 w-9 shrink-0 rounded border border-slate-200 object-cover"
                              />
                            ) : (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-400">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                            <div>
                              <button
                                type="button"
                                onClick={() => openProductDetail(p.id)}
                                className="text-left font-semibold text-[#0D1B2A] hover:text-[#159F91]"
                              >
                                {p.name}
                              </button>
                              <div className="text-[10px] text-slate-500">
                                JS #{p.jumpseller_product_id}
                                {p.brand ? ` · ${p.brand}` : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono text-[11px] text-slate-700">
                            {p.sku || p.variants[0]?.sku || "—"}
                          </div>
                          <span className="text-[10px] text-slate-500">
                            {p.summary.variants_count}{" "}
                            {p.summary.variants_count === 1
                              ? "variante"
                              : "variantes"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {p.category_name}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatMoney(p.price, currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatQty(p.summary.physical_qty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-[#0F7E73]">
                          {formatQty(p.summary.available_qty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {p.stock_unlimited
                            ? "∞"
                            : formatQty(p.summary.published_qty)}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant="outline"
                            className={
                              p.status === "available"
                                ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                                : "border-slate-200 bg-slate-50 text-[10px] text-slate-500"
                            }
                          >
                            {p.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openProductDetail(p.id)}
                            className="h-7 px-2.5 text-[11px]"
                          >
                            <Eye className="h-3 w-3 text-[#159F91]" />
                            Ficha
                          </Button>
                        </td>
                      </tr>

                      {/* Desglose por variante y SKU */}
                      {isExpanded &&
                        p.variants.map((v) => (
                          <tr
                            key={v.id}
                            className="bg-slate-50/80 text-[11px] text-slate-600"
                          >
                            <td />
                            <td className="px-3 py-1.5 pl-8">
                              ↳ <strong>{v.option_summary}</strong>
                            </td>
                            <td className="px-3 py-1.5 font-mono text-slate-700">
                              {v.sku || "Sin SKU"}
                            </td>
                            <td className="px-3 py-1.5 text-[10px] text-slate-400">
                              Mín: {formatQty(v.min_stock)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {formatMoney(v.price, currency)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {formatQty(v.totals?.physical_qty ?? 0)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono font-semibold text-[#0F7E73]">
                              {formatQty(v.totals?.available_qty ?? 0)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {v.stock_unlimited
                                ? "∞"
                                : formatQty(
                                    v.totals?.published_qty ?? v.published_stock
                                  )}
                            </td>
                            <td className="px-3 py-1.5">
                              {v.track_lots ? (
                                <span className="rounded bg-[#EBF7F5] px-1.5 py-0.5 text-[10px] text-[#0F7E73]">
                                  Lotes FEFO
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400">
                                  Sin lotes
                                </span>
                              )}
                            </td>
                            <td />
                          </tr>
                        ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
