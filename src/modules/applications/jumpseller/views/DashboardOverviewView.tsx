"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  Clock,
  DollarSign,
  Filter,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  DashboardAnalyticsData,
  JumpsellerBootstrapData,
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

interface DashboardOverviewViewProps {
  moduleId: string;
  data: JumpsellerBootstrapData;
  syncing: boolean;
  onSyncProducts: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

export function DashboardOverviewView({
  moduleId,
  data,
  syncing,
  onSyncProducts,
  onNavigate,
}: DashboardOverviewViewProps) {
  const { kpis, store, currentUser } = data;
  const currency = store.currency || "CLP";

  const [fromDate, setFromDate] = useState(() =>
    new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  );
  const [toDate, setToDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [category, setCategory] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [search, setSearch] = useState("");

  const [analytics, setAnalytics] = useState<DashboardAnalyticsData | null>(
    null
  );
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (category !== "ALL") params.set("category", category);
      if (status !== "ALL") params.set("status", status);
      if (search.trim()) params.set("search", search.trim());

      const res = await jumpsellerFetch<DashboardAnalyticsData>(
        moduleId,
        `/api/jumpseller/analytics?${params.toString()}`
      );
      setAnalytics(res);
    } catch {
      // Mantiene KPIs de bootstrap visibles si falla la consulta analítica
    } finally {
      setLoadingAnalytics(false);
    }
  }, [moduleId, fromDate, toDate, category, status, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAnalytics();
    }, 200);
    return () => clearTimeout(t);
  }, [loadAnalytics]);

  const s = analytics?.summary;

  return (
    <div className="space-y-5">
      {/* Estado de conexión y acciones rápidas */}
      <div
        className="rounded-2xl p-5 shadow-sm"
        style={{
          background: "linear-gradient(135deg, #0D1B2A 0%, #16324A 100%)",
          color: "#FFFFFF",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#5EEAD4]">
                {data.credentialsConfigured ? (
                  <Wifi className="h-3.5 w-3.5" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-amber-300" />
                )}
                {data.credentialsConfigured
                  ? store.last_connection_status === "connected"
                    ? "API Jumpseller conectada"
                    : "Credenciales detectadas (sin probar)"
                  : "Pendiente configurar credenciales API"}
              </span>
              <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                Política:{" "}
                {store.sync_mode === "read_only"
                  ? "Solo lectura y reconciliación"
                  : "Intranet autoritativa"}
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-white">
              {store.store_name} · Dashboard Ejecutivo
            </h2>
            <p className="text-xs text-slate-300">
              Última sync catálogo:{" "}
              <strong className="text-white">
                {formatDateTime(store.last_products_sync_at)}
              </strong>{" "}
              · Pedidos:{" "}
              <strong className="text-white">
                {formatDateTime(store.last_orders_sync_at)}
              </strong>{" "}
              · Moneda: <strong className="text-white">{currency}</strong> ·{" "}
              Ubicaciones:{" "}
              <strong className="text-white">{data.locations.length}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentUser.permissions.canSyncCatalog && (
              <Button
                type="button"
                size="sm"
                disabled={syncing || !data.credentialsConfigured}
                onClick={onSyncProducts}
                className="bg-[#159F91] text-white hover:bg-[#0F7E73]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? "Sincronizando..." : "Sincronizar catálogo"}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNavigate("reportes")}
              className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            >
              15 Reportes Excel/PDF
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
            {currentUser.permissions.canManageConfig && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigate("configuracion")}
                className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
              >
                <Settings className="h-3.5 w-3.5" />
                Configuración
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Barra de Filtros Globales del Dashboard */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-3.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D1B2A] mr-1">
          <Filter className="h-3.5 w-3.5 text-[#159F91]" />
          Filtros:
        </span>
        <Input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="h-8 w-36 text-xs"
          title="Desde"
        />
        <Input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="h-8 w-36 text-xs"
          title="Hasta"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
        >
          <option value="ALL">Todas las categorías</option>
          {data.categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
        >
          <option value="ALL">Todos los estados</option>
          <option value="available">Disponible</option>
          <option value="not-available">No disponible</option>
          <option value="disabled">Deshabilitado</option>
        </select>
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <Input
            type="search"
            placeholder="Producto o SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-7 text-xs"
          />
        </div>
        {loadingAnalytics && (
          <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
        )}
      </div>

      {/* KPIs Principales de Catálogo e Inventario */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Productos activos</span>
              <Package className="h-4 w-4 text-[#159F91]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0D1B2A]">
              {formatQty(s?.filtered_products ?? kpis.products_active)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              de {formatQty(kpis.products_total)} productos totales
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Variantes / SKU activos</span>
              <Layers className="h-4 w-4 text-[#0D1B2A]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0D1B2A]">
              {formatQty(s?.filtered_variants ?? kpis.variants_total)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Reservado: {formatQty(s?.reserved_total ?? kpis.reserved_stock_total)}{" "}
              · Bloqueado: {formatQty(s?.blocked_total ?? kpis.blocked_stock_total)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Stock físico / disponible</span>
              <Boxes className="h-4 w-4 text-[#159F91]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0F7E73]">
              {formatQty(s?.physical_total ?? kpis.physical_stock_total)}{" "}
              <span className="text-sm font-semibold text-slate-500">
                / {formatQty(s?.available_total ?? kpis.available_stock_total)}
              </span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Publicado Jumpseller:{" "}
              {formatQty(s?.published_total ?? kpis.published_stock_total)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Valor total inventario</span>
              <DollarSign className="h-4 w-4 text-[#D99A55]" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-[#0D1B2A]">
              {formatMoney(
                s?.inventory_value_sale ?? kpis.inventory_value_sale,
                currency
              )}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Al costo:{" "}
              {formatMoney(
                s?.inventory_value_cost ?? kpis.inventory_value_cost,
                currency
              )}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* KPIs Operacionales Clickeables (6 indicadores críticos) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <button
          type="button"
          onClick={() => onNavigate("pedidos")}
          className="flex items-center justify-between rounded-xl border border-sky-200/80 bg-sky-50/60 p-3.5 text-left transition hover:bg-sky-50"
        >
          <div>
            <p className="text-[11px] font-semibold text-sky-800">
              Pedidos pend. prep.
            </p>
            <p className="mt-1 text-xl font-bold text-sky-900">
              {formatQty(s?.pending_orders ?? kpis.pending_orders_count)}
            </p>
          </div>
          <ShoppingBag className="h-6 w-6 text-sky-600" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("compras")}
          className="flex items-center justify-between rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3.5 text-left transition hover:bg-indigo-50"
        >
          <div>
            <p className="text-[11px] font-semibold text-indigo-800">
              Compras / Fact. venc.
            </p>
            <p className="mt-1 text-xl font-bold text-indigo-900">
              {formatQty(s?.pending_purchases ?? kpis.pending_purchases_count)}{" "}
              <span className="text-xs font-semibold text-red-700">
                / {formatQty(kpis.overdue_invoices_count)}
              </span>
            </p>
          </div>
          <ShoppingCart className="h-6 w-6 text-indigo-600" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventario")}
          className="flex items-center justify-between rounded-xl border border-red-200/80 bg-red-50/60 p-3.5 text-left transition hover:bg-red-50"
        >
          <div>
            <p className="text-[11px] font-semibold text-red-700">
              Sin stock / Bajo mín.
            </p>
            <p className="mt-1 text-xl font-bold text-red-800">
              {formatQty(s?.out_of_stock ?? kpis.out_of_stock_variants)}{" "}
              <span className="text-xs font-semibold text-amber-700">
                / {formatQty(s?.low_stock ?? kpis.low_stock_variants)}
              </span>
            </p>
          </div>
          <ShieldAlert className="h-6 w-6 text-red-500" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("lotes")}
          className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5 text-left transition hover:bg-amber-50"
        >
          <div>
            <p className="text-[11px] font-semibold text-amber-800">
              Próx. vencer / Venc.
            </p>
            <p className="mt-1 text-xl font-bold text-amber-900">
              {formatQty(s?.expiring_soon_lots ?? kpis.expiring_soon_lots)}{" "}
              <span className="text-xs font-semibold text-red-700">
                / {formatQty(s?.expired_lots ?? kpis.expired_lots)}
              </span>
            </p>
          </div>
          <AlertTriangle className="h-6 w-6 text-amber-500" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("alertas")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:bg-slate-50"
        >
          <div>
            <p className="text-[11px] font-semibold text-slate-600">
              Alertas activas
            </p>
            <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
              {formatQty(kpis.open_alerts_count)}
            </p>
          </div>
          <CheckCircle2 className="h-6 w-6 text-[#159F91]" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("movimientos")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:bg-slate-50"
        >
          <div>
            <p className="text-[11px] font-semibold text-slate-600">
              Mov. período
            </p>
            <p className="mt-1 text-xl font-bold text-[#0F7E73]">
              {formatQty(s?.movements_in_period ?? kpis.movements_30d_count)}
            </p>
          </div>
          <Clock className="h-6 w-6 text-[#0D1B2A]" />
        </button>
      </div>

      {/* 8 VISUALIZACIONES ANALÍTICAS (RECHARTS) */}
      {analytics && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* 1. Evolución del inventario */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-xs font-bold text-[#0D1B2A]">
                <BarChart3 className="h-4 w-4 text-[#159F91]" />
                1. Evolución del inventario (período)
              </CardTitle>
            </CardHeader>
            <CardContent className="h-60">
              {analytics.charts.inventoryEvolution.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin movimientos en el rango de fechas seleccionado.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.charts.inventoryEvolution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="stock"
                      name="Stock acumulado"
                      stroke="#159F91"
                      fill="#159F91"
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 2. Entradas vs Salidas */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-xs font-bold text-[#0D1B2A]">
                <BarChart3 className="h-4 w-4 text-[#0D1B2A]" />
                2. Entradas versus salidas
              </CardTitle>
            </CardHeader>
            <CardContent className="h-60">
              {analytics.charts.inVsOut.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin movimientos en el rango de fechas seleccionado.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.charts.inVsOut}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="entradas" name="Entradas" fill="#159F91" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="salidas" name="Salidas" fill="#0D1B2A" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 3. Mayor rotación */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-bold text-[#0D1B2A]">
                3. Productos con mayor rotación (Top 8)
              </CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              {analytics.charts.topRotation.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin ventas o despachos registrados en el período.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.charts.topRotation}
                    layout="vertical"
                    margin={{ left: 20, right: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={130}
                      tick={{ fontSize: 10 }}
                    />
                    <Tooltip />
                    <Bar dataKey="unidades" name="Unid. salidas/vend." fill="#159F91" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 4. Menor rotación */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-bold text-[#0D1B2A]">
                4. Productos con menor rotación (con existencias)
              </CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              {analytics.charts.lowRotation.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin productos con stock para analizar rotación.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.charts.lowRotation}
                    layout="vertical"
                    margin={{ left: 20, right: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={130}
                      tick={{ fontSize: 10 }}
                    />
                    <Tooltip />
                    <Bar dataKey="stock" name="Stock inmovilizado" fill="#D99A55" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 5. Distribución del inventario por categoría */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-bold text-[#0D1B2A]">
                5. Distribución del inventario por categoría (unidades)
              </CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              {analytics.charts.categoryDistribution.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin datos por categoría.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.charts.categoryDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="category" tick={{ fontSize: 9 }} interval={0} angle={-15} textAnchor="end" height={45} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="unidades" name="Unidades" fill="#0D1B2A" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 6. Inventario valorizado por categoría */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-bold text-[#0D1B2A]">
                6. Inventario valorizado por categoría ({currency})
              </CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              {analytics.charts.categoryValuation.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin valorización por categoría.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.charts.categoryValuation}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="category" tick={{ fontSize: 9 }} interval={0} angle={-15} textAnchor="end" height={45} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="venta" name="Valor Venta" fill="#159F91" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="costo" name="Valor Costo" fill="#D99A55" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 7. Productos próximos a vencer */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-bold text-[#0D1B2A]">
                7. Lotes y unidades próximas a vencer por tramo
              </CardTitle>
            </CardHeader>
            <CardContent className="h-60">
              {analytics.charts.expiringBuckets.every((b) => b.unidades === 0) ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  No hay lotes con fecha de vencimiento registrados todavía.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.charts.expiringBuckets}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="unidades" name="Unidades en riesgo" fill="#E11D48" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* 8. Evolución de las mermas */}
          <Card className="border-slate-200/90">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-bold text-[#0D1B2A]">
                8. Evolución de mermas y productos dañados
              </CardTitle>
            </CardHeader>
            <CardContent className="h-60">
              {analytics.charts.shrinkageEvolution.length === 0 ? (
                <p className="flex h-full items-center justify-center text-xs text-slate-400">
                  Sin mermas ni productos dañados registrados en el período.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.charts.shrinkageEvolution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="mermas" stackId="a" name="Mermas" fill="#DC2626" />
                    <Bar dataKey="danados" stackId="a" name="Dañados" fill="#F59E0B" />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Historial reciente de sincronizaciones */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardHeader className="py-3 border-b border-slate-100">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
            <Clock className="h-4 w-4 text-[#159F91]" />
            Últimos eventos de sincronización ({data.recentSyncLogs.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {data.recentSyncLogs.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              Aún no se han ejecutado sincronizaciones.
            </p>
          ) : (
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2">Fecha</th>
                  <th className="px-3 py-2">Tipo</th>
                  <th className="px-3 py-2">Origen</th>
                  <th className="px-3 py-2">Estado</th>
                  <th className="px-3 py-2 text-right">Procesados</th>
                  <th className="px-4 py-2">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentSyncLogs.slice(0, 6).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-mono text-slate-500">
                      {formatDateTime(log.started_at)}
                    </td>
                    <td className="px-3 py-2 font-medium text-[#0D1B2A]">
                      {log.sync_type}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {log.trigger_source}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        variant="outline"
                        className={
                          log.status === "success"
                            ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                            : log.status === "error"
                              ? "border-red-200 bg-red-50 text-[10px] text-red-700"
                              : "border-amber-200 bg-amber-50 text-[10px] text-amber-800"
                        }
                      >
                        {log.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {log.items_processed}
                    </td>
                    <td className="px-4 py-2 text-slate-600">
                      {log.error_message ||
                        (log.details?.variants_synced
                          ? `${log.details.products_synced} prod. / ${log.details.variants_synced} var.`
                          : "Completado")}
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
