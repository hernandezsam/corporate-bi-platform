"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  FileBarChart,
  FileSpreadsheet,
  FolderKanban,
  GanttChart,
  Layers,
  LayoutDashboard,
  Loader2,
  Package,
  Printer,
  RefreshCw,
  ShoppingCart,
  Truck,
} from "lucide-react";
import type { RegisteredModuleProps } from "@/types/modules";
import type { FrpBootstrapData } from "@/types/frp";
import { frpFetch } from "./frp-client";
import { DashboardView } from "./views/DashboardView";
import { ProyectosView } from "./views/ProyectosView";
import { GanttView } from "./views/GanttView";
import { MateriaPrimaView } from "./views/MateriaPrimaView";
import { RequisicionesView } from "./views/RequisicionesView";
import { LogisticaStockView } from "./views/LogisticaStockView";
import { HhDiariasView } from "./views/HhDiariasView";
import { ReportesView } from "./views/ReportesView";
import { ManualUsoView } from "./views/ManualUsoView";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";

type FrpTab =
  | "dashboard"
  | "proyectos"
  | "gantt"
  | "materia-prima"
  | "requisiciones"
  | "logistica"
  | "hh"
  | "informes"
  | "manual";

const NAV_ITEMS: { id: FrpTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard Ejecutivo", icon: LayoutDashboard },
  { id: "proyectos", label: "Portafolio Proyectos", icon: FolderKanban },
  { id: "gantt", label: "Cronograma Gantt", icon: GanttChart },
  { id: "materia-prima", label: "Materiales e Insumos", icon: Package },
  { id: "requisiciones", label: "Requisiciones (OC)", icon: ShoppingCart },
  { id: "logistica", label: "Logística y Stock", icon: Truck },
  { id: "hh", label: "HH Diarias (% / HH)", icon: Clock },
  { id: "informes", label: "Informes y Exportación", icon: FileBarChart },
  { id: "manual", label: "Manual de uso", icon: BookOpen },
];

export default function SgFrpApp({ module, profile }: RegisteredModuleProps) {
  const [activeTab, setActiveTab] = useState<FrpTab>("dashboard");
  const [selectedProyectoId, setSelectedProyectoId] = useState<string>("ALL");
  const [data, setData] = useState<FrpBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const res = await frpFetch<FrpBootstrapData>(
          module.id,
          "/api/frp/bootstrap"
        );
        setData(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "No se pudieron cargar los datos de Control de Proyectos FRP."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [module.id]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  function notify(type: "success" | "error", text: string) {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((cur) => (cur?.text === text ? null : cur));
    }, 5000);
  }

  function handleNavigate(tab: string, proyectoId?: string) {
    setActiveTab(tab as FrpTab);
    if (proyectoId) setSelectedProyectoId(proyectoId);
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const qs = new URLSearchParams({ module_id: module.id });
      if (selectedProyectoId !== "ALL") {
        qs.set("proyecto_id", selectedProyectoId);
      }
      const res = await fetch(`/api/frp/export/excel?${qs.toString()}`);
      if (!res.ok) {
        throw new Error("No se pudo generar el reporte Excel.");
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Reporte_Proyectos_Operaciones_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      notify("success", "Reporte Excel (.xlsx) descargado correctamente.");
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Error al exportar Excel."
      );
    } finally {
      setExporting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[620px] items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="h-7 w-7 animate-spin text-[#159F91]" />
          <p className="text-sm font-medium">
            Cargando Gestión de Proyectos y Operaciones...
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <div className="space-y-2">
            <p className="font-semibold">Error al cargar el módulo FRP</p>
            <p className="text-xs">{error}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => loadData(false)}
            >
              Reintentar
            </Button>
          </div>
        </Alert>
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-[calc(100vh-5.5rem)] flex-col bg-slate-50/70 lg:flex-row">
      {/* Sidebar interno del módulo (oculto al imprimir PDF) */}
      <aside className="w-full shrink-0 border-b border-slate-200 bg-[#0D1B2A] text-white print:hidden lg:w-60 lg:border-b-0 lg:border-r">
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#159F91] text-white shadow-sm">
              <Layers className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight">
                PROYECTOS Y OPERACIONES
              </p>
              <p className="truncate text-[11px] text-slate-300">
                {data.organization.name}
              </p>
            </div>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto p-2 lg:flex-col lg:overflow-x-visible">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-[#159F91]/20 text-[#5EEAD4] ring-1 ring-[#159F91]/40"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Contenido principal */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
        {/* Cabecera contextual + filtro global de proyecto + Export Excel / PDF */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-[#0D1B2A]">
              {currentNav.label}
            </h2>
            <p className="text-xs text-slate-500">
              Empresa: <strong>{data.organization.name}</strong> · Datos
              aislados en tiempo real
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <select
              aria-label="Filtrar por proyecto"
              value={selectedProyectoId}
              onChange={(e) => setSelectedProyectoId(e.target.value)}
              className="h-9 max-w-[230px] rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0D1B2A]"
            >
              <option value="ALL">Todos los proyectos ({data.proyectos.length})</option>
              {data.proyectos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo} — {p.nombre}
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 bg-white text-xs"
              disabled={exporting}
              onClick={handleExportExcel}
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              )}
              Excel
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 bg-white text-xs"
              onClick={() => window.print()}
            >
              <Printer className="h-3.5 w-3.5 text-[#0D1B2A]" />
              PDF
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 border-[#159F91]/40 bg-[#EBF7F5]/60 text-xs text-[#0F7E73] hover:bg-[#EBF7F5]"
              onClick={() => setActiveTab("manual")}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Manual
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              disabled={refreshing}
              onClick={() => loadData(true)}
              title="Actualizar datos"
            >
              <RefreshCw
                className={`h-4 w-4 text-slate-500 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>

        {notice && (
          <Alert
            variant={notice.type === "success" ? "success" : "destructive"}
            className="print:hidden"
          >
            {notice.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </Alert>
        )}

        {activeTab === "dashboard" && (
          <DashboardView
            data={data}
            selectedProyectoId={selectedProyectoId}
            onNavigate={handleNavigate}
          />
        )}

        {activeTab === "proyectos" && (
          <ProyectosView
            moduleId={module.id}
            data={data}
            onRefresh={() => loadData(true)}
            onOpenProjectTab={handleNavigate}
            onNotify={notify}
          />
        )}

        {activeTab === "gantt" && (
          <GanttView
            moduleId={module.id}
            proyectos={data.proyectos}
            componentes={data.componentes}
            selectedProyectoId={selectedProyectoId}
            onSelectProyecto={setSelectedProyectoId}
            onRefresh={() => loadData(true)}
            onNotify={notify}
          />
        )}

        {activeTab === "materia-prima" && (
          <MateriaPrimaView
            moduleId={module.id}
            data={data}
            selectedProyectoId={selectedProyectoId}
            onRefresh={() => loadData(true)}
            onNotify={notify}
          />
        )}

        {activeTab === "requisiciones" && (
          <RequisicionesView
            moduleId={module.id}
            data={data}
            selectedProyectoId={selectedProyectoId}
            onRefresh={() => loadData(true)}
            onNotify={notify}
          />
        )}

        {activeTab === "logistica" && (
          <LogisticaStockView
            moduleId={module.id}
            data={data}
            selectedProyectoId={selectedProyectoId}
            onRefresh={() => loadData(true)}
            onNotify={notify}
          />
        )}

        {activeTab === "hh" && (
          <HhDiariasView
            moduleId={module.id}
            data={data}
            selectedProyectoId={selectedProyectoId}
            currentUser={profile}
            onRefresh={() => loadData(true)}
            onNotify={notify}
          />
        )}

        {activeTab === "informes" && (
          <ReportesView
            data={data}
            selectedProyectoId={selectedProyectoId}
            exportingExcel={exporting}
            onExportExcel={handleExportExcel}
          />
        )}

        {activeTab === "manual" && (
          <ManualUsoView
            organizationName={data.organization.name}
            onNavigate={handleNavigate}
          />
        )}
      </main>
    </div>
  );
}
