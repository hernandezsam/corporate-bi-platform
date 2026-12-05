"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Boxes,
  CalendarClock,
  CheckCircle2,
  FileBarChart,
  LayoutDashboard,
  Loader2,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  X,
} from "lucide-react";
import type { RegisteredModuleProps } from "@/types/modules";
import {
  JUMPSELLER_ROLE_LABELS,
  type JumpsellerBootstrapData,
} from "@/types/jumpseller";
import { jumpsellerFetch } from "./jumpseller-client";
import { DashboardOverviewView } from "./views/DashboardOverviewView";
import { ProductosCatalogView } from "./views/ProductosCatalogView";
import { InventarioView } from "./views/InventarioView";
import { LotesVencimientosView } from "./views/LotesVencimientosView";
import { MovimientosKardexView } from "./views/MovimientosKardexView";
import { ComprasView } from "./views/ComprasView";
import { ProveedoresView } from "./views/ProveedoresView";
import { PedidosView } from "./views/PedidosView";
import { AlertasView } from "./views/AlertasView";
import { ReportesView } from "./views/ReportesView";
import { ConfiguracionView } from "./views/ConfiguracionView";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type JumpsellerTab =
  | "dashboard"
  | "productos"
  | "inventario"
  | "lotes"
  | "movimientos"
  | "compras"
  | "proveedores"
  | "pedidos"
  | "alertas"
  | "reportes"
  | "configuracion";

interface NavItem {
  id: JumpsellerTab;
  label: string;
  icon: typeof LayoutDashboard;
  phaseBadge?: string;
  phaseDesc?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "productos", label: "Productos", icon: Package },
  { id: "inventario", label: "Inventario", icon: Boxes },
  { id: "lotes", label: "Lotes y vencimientos", icon: CalendarClock },
  { id: "movimientos", label: "Movimientos", icon: ArrowLeftRight },
  { id: "compras", label: "Compras y facturas", icon: ShoppingCart },
  { id: "proveedores", label: "Proveedores", icon: Truck },
  { id: "pedidos", label: "Pedidos", icon: ShoppingBag },
  { id: "alertas", label: "Alertas", icon: Bell },
  { id: "reportes", label: "Reportes", icon: FileBarChart },
  { id: "configuracion", label: "Configuración", icon: Settings },
];

export default function JumpsellerApp({ module }: RegisteredModuleProps) {
  const [activeTab, setActiveTab] = useState<JumpsellerTab>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<JumpsellerBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const notify = useCallback((type: "success" | "error", text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 6000);
  }, []);

  const loadBootstrap = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const res = await jumpsellerFetch<JumpsellerBootstrapData>(
          module.id,
          "/api/jumpseller/bootstrap"
        );
        setData(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "No se pudo cargar el módulo JUMPSELLER."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [module.id]
  );

  useEffect(() => {
    void loadBootstrap(false);
  }, [loadBootstrap]);

  async function handleSyncProducts() {
    setSyncing(true);
    try {
      const res = await jumpsellerFetch<{
        summary: {
          productsSynced: number;
          variantsSynced: number;
          itemsFailed: number;
        };
      }>(module.id, "/api/jumpseller/sync/products", { method: "POST" });

      notify(
        "success",
        `Catálogo sincronizado: ${res.summary.productsSynced} productos y ${res.summary.variantsSynced} variantes.`
      );
      await loadBootstrap(true);
    } catch (err) {
      notify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo sincronizar el catálogo."
      );
    } finally {
      setSyncing(false);
    }
  }

  function handleNavigate(tab: string) {
    const valid = NAV_ITEMS.find((i) => i.id === tab);
    if (valid) {
      setActiveTab(valid.id);
      setMobileMenuOpen(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center bg-[#F8FAFC] p-6">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-[#159F91]" />
          Cargando JUMPSELLER – Gestión Integral...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-[420px] items-center justify-center bg-[#F8FAFC] p-6">
        <Card className="max-w-md border-red-200">
          <CardContent className="p-6 text-center space-y-3">
            <AlertTriangle className="mx-auto h-8 w-8 text-red-500" />
            <h3 className="text-sm font-bold text-[#0D1B2A]">
              Error al cargar módulo JUMPSELLER
            </h3>
            <p className="text-xs text-slate-600">{error}</p>
            <Button
              type="button"
              size="sm"
              onClick={() => loadBootstrap(false)}
              className="bg-[#0D1B2A]"
            >
              Reintentar
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const currentNav =
    NAV_ITEMS.find((i) => i.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-[calc(100vh-4rem)] bg-[#F8FAFC] text-[#0D1B2A]">
      {/* Menú lateral independiente JUMPSELLER (escritorio) */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-[#0D1B2A] text-white lg:flex">
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#159F91] text-white">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold tracking-wider text-[#5EEAD4]">
                JUMPSELLER
              </p>
              <p className="truncate text-[11px] text-slate-300">
                {data.organization.name}
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  active
                    ? "bg-[#159F91] text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === "alertas" && data.kpis.open_alerts_count > 0 ? (
                  <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    {data.kpis.open_alerts_count}
                  </span>
                ) : item.id === "pedidos" &&
                  data.kpis.pending_orders_count > 0 ? (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    {data.kpis.pending_orders_count}
                  </span>
                ) : item.id === "compras" &&
                  (data.kpis.pending_purchases_count > 0 ||
                    data.kpis.overdue_invoices_count > 0) ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white ${
                      data.kpis.overdue_invoices_count > 0
                        ? "bg-red-500"
                        : "bg-indigo-500"
                    }`}
                  >
                    {data.kpis.overdue_invoices_count > 0
                      ? `${data.kpis.overdue_invoices_count} venc.`
                      : data.kpis.pending_purchases_count}
                  </span>
                ) : item.phaseBadge ? (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-white/10 text-slate-400"
                    }`}
                  >
                    {item.phaseBadge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 text-[11px] text-slate-300">
          <p className="truncate font-semibold text-white">
            {data.currentUser.full_name}
          </p>
          <p className="text-[10px] text-[#5EEAD4]">
            {JUMPSELLER_ROLE_LABELS[data.currentUser.role]}
          </p>
        </div>
      </aside>

      {/* Drawer móvil */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="flex w-64 flex-col bg-[#0D1B2A] text-white shadow-xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <span className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#5EEAD4]">
                <Store className="h-4 w-4" />
                JUMPSELLER
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium ${
                      active
                        ? "bg-[#159F91] text-white"
                        : "text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {item.id === "alertas" && data.kpis.open_alerts_count > 0 ? (
                      <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                        {data.kpis.open_alerts_count}
                      </span>
                    ) : item.id === "pedidos" &&
                      data.kpis.pending_orders_count > 0 ? (
                      <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                        {data.kpis.pending_orders_count}
                      </span>
                    ) : item.phaseBadge ? (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-slate-300">
                        {item.phaseBadge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Contenido principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3 lg:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-sm font-bold text-[#0D1B2A]">
                {currentNav.label}
              </h1>
              <p className="text-[11px] text-slate-500">
                JUMPSELLER – Gestión Integral · {data.store.store_name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => loadBootstrap(true)}
              className="h-8 text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Actualizar
            </Button>
          </div>
        </header>

        {/* Notificación flotante */}
        {notice && (
          <div className="px-4 pt-3 lg:px-6">
            <div
              className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                notice.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
            >
              <span className="flex items-center gap-2">
                {notice.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                {notice.text}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Área de vistas */}
        <main className="flex-1 p-4 lg:p-6">
          {activeTab === "dashboard" && (
            <DashboardOverviewView
              moduleId={module.id}
              data={data}
              syncing={syncing}
              onSyncProducts={handleSyncProducts}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === "productos" && (
            <ProductosCatalogView
              moduleId={module.id}
              bootstrap={data}
              syncing={syncing}
              onSyncProducts={handleSyncProducts}
              onNotify={notify}
            />
          )}

          {activeTab === "inventario" && (
            <InventarioView
              moduleId={module.id}
              bootstrap={data}
              onRefreshBootstrap={() => loadBootstrap(true)}
              onNotify={notify}
            />
          )}

          {activeTab === "lotes" && (
            <LotesVencimientosView
              moduleId={module.id}
              bootstrap={data}
              onRefreshBootstrap={() => loadBootstrap(true)}
              onNotify={notify}
            />
          )}

          {activeTab === "movimientos" && (
            <MovimientosKardexView
              moduleId={module.id}
              bootstrap={data}
              onNotify={notify}
            />
          )}

          {activeTab === "compras" && (
            <ComprasView
              moduleId={module.id}
              bootstrap={data}
              onRefreshBootstrap={() => loadBootstrap(true)}
              onNotify={notify}
            />
          )}

          {activeTab === "proveedores" && (
            <ProveedoresView
              moduleId={module.id}
              bootstrap={data}
              onNotify={notify}
            />
          )}

          {activeTab === "pedidos" && (
            <PedidosView
              moduleId={module.id}
              bootstrap={data}
              onRefreshBootstrap={() => loadBootstrap(true)}
              onNotify={notify}
            />
          )}

          {activeTab === "alertas" && (
            <AlertasView
              moduleId={module.id}
              bootstrap={data}
              onRefreshBootstrap={() => loadBootstrap(true)}
              onNotify={notify}
            />
          )}

          {activeTab === "reportes" && (
            <ReportesView
              moduleId={module.id}
              bootstrap={data}
              onNotify={notify}
            />
          )}

          {activeTab === "configuracion" && (
            <ConfiguracionView
              moduleId={module.id}
              data={data}
              syncing={syncing}
              onSyncProducts={handleSyncProducts}
              onRefresh={() => loadBootstrap(true)}
              onNotify={notify}
            />
          )}

          {currentNav.phaseBadge && (
            <Card className="border-dashed border-slate-300 bg-white">
              <CardContent className="py-12 text-center space-y-3">
                <span className="inline-flex items-center rounded-full border border-[#159F91]/30 bg-[#EBF7F5] px-3 py-1 text-[11px] font-semibold text-[#0F7E73]">
                  Plan de implementación progresiva · {currentNav.phaseBadge}
                </span>
                <h2 className="text-base font-bold text-[#0D1B2A]">
                  Módulo {currentNav.label}
                </h2>
                <p className="mx-auto max-w-xl text-xs leading-relaxed text-slate-600">
                  {currentNav.phaseDesc}
                </p>
                <div className="pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveTab("productos")}
                    className="text-xs"
                  >
                    Ir al Catálogo de Productos (Fase 2 activa)
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </main>
      </div>
    </div>
  );
}
