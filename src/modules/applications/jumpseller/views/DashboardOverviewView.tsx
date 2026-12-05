"use client";

import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  DollarSign,
  Layers,
  Package,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { JumpsellerBootstrapData } from "@/types/jumpseller";
import { formatDateTime, formatMoney, formatQty } from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface DashboardOverviewViewProps {
  data: JumpsellerBootstrapData;
  syncing: boolean;
  onSyncProducts: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

export function DashboardOverviewView({
  data,
  syncing,
  onSyncProducts,
  onNavigate,
}: DashboardOverviewViewProps) {
  const { kpis, store, currentUser } = data;
  const currency = store.currency || "CLP";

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
              {store.store_name} · Control Ejecutivo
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
              onClick={() => onNavigate("productos")}
              className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            >
              Ver catálogo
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

        {!data.credentialsConfigured && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100">
            <span>
              Esta empresa aún no tiene credenciales de Jumpseller conectadas.
              Un administrador puede pegar el <strong>API Login</strong> y{" "}
              <strong>Auth Token</strong> en <strong>Configuración</strong>{" "}
              (se guardan cifradas por empresa con AES-256-GCM).
            </span>
            {currentUser.permissions.canManageConfig && (
              <Button
                type="button"
                size="sm"
                onClick={() => onNavigate("configuracion")}
                className="h-7 bg-amber-400 text-[11px] font-semibold text-[#0D1B2A] hover:bg-amber-300"
              >
                Configurar credenciales
              </Button>
            )}
          </div>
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
              {formatQty(kpis.products_active)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              de {formatQty(kpis.products_total)} productos sincronizados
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
              {formatQty(kpis.variants_total)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Control unitario por variante y SKU
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Stock publicado (Jumpseller)</span>
              <Boxes className="h-4 w-4 text-[#159F91]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0F7E73]">
              {formatQty(kpis.published_stock_total)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Físico intranet: {formatQty(kpis.physical_stock_total)} ·
              Disponible: {formatQty(kpis.available_stock_total)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Valorización catálogo</span>
              <DollarSign className="h-4 w-4 text-[#D99A55]" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-[#0D1B2A]">
              {formatMoney(kpis.inventory_value_sale, currency)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Al costo: {formatMoney(kpis.inventory_value_cost, currency)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Alertas rápidas de stock, lotes, pedidos y movimientos */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => onNavigate("pedidos")}
          className="flex items-center justify-between rounded-xl border border-sky-200/80 bg-sky-50/60 p-4 text-left transition hover:bg-sky-50"
        >
          <div>
            <p className="text-xs font-semibold text-sky-800">
              Pedidos pend. prep.
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-900">
              {formatQty(kpis.pending_orders_count)}
            </p>
          </div>
          <ShoppingBag className="h-7 w-7 text-sky-600" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventario")}
          className="flex items-center justify-between rounded-xl border border-red-200/80 bg-red-50/60 p-4 text-left transition hover:bg-red-50"
        >
          <div>
            <p className="text-xs font-semibold text-red-700">
              Sin stock / Bajo mínimo
            </p>
            <p className="mt-1 text-2xl font-bold text-red-800">
              {formatQty(kpis.out_of_stock_variants)}{" "}
              <span className="text-sm font-semibold text-amber-700">
                / {formatQty(kpis.low_stock_variants)}
              </span>
            </p>
          </div>
          <ShieldAlert className="h-7 w-7 text-red-500" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("lotes")}
          className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/60 p-4 text-left transition hover:bg-amber-50"
        >
          <div>
            <p className="text-xs font-semibold text-amber-800">
              Lotes por vencer / Vencidos
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {formatQty(kpis.expiring_soon_lots)}{" "}
              <span className="text-sm font-semibold text-red-700">
                / {formatQty(kpis.expired_lots)}
              </span>
            </p>
          </div>
          <AlertTriangle className="h-7 w-7 text-amber-500" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("alertas")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:bg-slate-50"
        >
          <div>
            <p className="text-xs font-semibold text-slate-600">
              Alertas activas · Dif. JS
            </p>
            <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
              {formatQty(kpis.open_alerts_count)}{" "}
              <span className="text-xs font-medium text-slate-500">
                ({formatQty(kpis.stock_diff_variants)} dif.)
              </span>
            </p>
          </div>
          <CheckCircle2 className="h-7 w-7 text-[#159F91]" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("movimientos")}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:bg-slate-50"
        >
          <div>
            <p className="text-xs font-semibold text-slate-600">
              Movimientos Kardex (30d)
            </p>
            <p className="mt-1 text-2xl font-bold text-[#0F7E73]">
              {formatQty(kpis.movements_30d_count)}
            </p>
          </div>
          <Clock className="h-7 w-7 text-[#0D1B2A]" />
        </button>
      </div>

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
              Aún no se han ejecutado sincronizaciones. Usa «Probar conexión» o
              «Sincronizar catálogo» una vez configuradas las credenciales.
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
