"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  DollarSign,
  Filter,
  Loader2,
  RefreshCw,
  Target,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  CrmBootstrapData,
  CrmCompany,
  CrmDashboardResponse,
  CrmSectionId,
} from "@/types/crm";
import { formatCrmMoney, formatSantiagoDateTime } from "@/lib/crm/datetime";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface DashboardViewProps {
  bootstrap: CrmBootstrapData;
  onNavigateSection: (section: CrmSectionId) => void;
}

const FINDEX_PIE_COLORS = [
  "#0D1B2A",
  "#159F91",
  "#D99A55",
  "#1E3A5F",
  "#0F766E",
  "#B97A35",
  "#475569",
];

function formatCompactClp(value: number): string {
  const v = Number(value || 0);
  if (Math.abs(v) >= 1_000_000_000) {
    return `$${(v / 1_000_000_000).toFixed(1)}B`;
  }
  if (Math.abs(v) >= 1_000_000) {
    return `$${(v / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(v) >= 1_000) {
    return `$${Math.round(v / 1_000)}K`;
  }
  return `$${Math.round(v)}`;
}

export function DashboardView({
  bootstrap,
  onNavigateSection,
}: DashboardViewProps) {
  const [period, setPeriod] = useState("all");
  const [ownerId, setOwnerId] = useState("ALL");
  const [companyId, setCompanyId] = useState("ALL");
  const [commercialStatus, setCommercialStatus] = useState("ALL");
  const [sourceId, setSourceId] = useState("ALL");

  const [companies, setCompanies] = useState<CrmCompany[]>([]);
  const [data, setData] = useState<CrmDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const companyStatuses = useMemo(
    () =>
      bootstrap.catalogs.filter(
        (c) => c.catalog_type === "company_status" && c.active
      ),
    [bootstrap.catalogs]
  );

  useEffect(() => {
    fetch("/api/crm/companies")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((json) => setCompanies(json.items ?? []))
      .catch(() => {});
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period });
      if (ownerId !== "ALL") params.set("owner_id", ownerId);
      if (companyId !== "ALL") params.set("company_id", companyId);
      if (commercialStatus !== "ALL") params.set("status", commercialStatus);
      if (sourceId !== "ALL") params.set("source_id", sourceId);

      const res = await fetch(`/api/crm/dashboard?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No fue posible cargar el dashboard comercial.");
        return;
      }
      setData(json as CrmDashboardResponse);
    } catch {
      setError("Error de red al consultar indicadores del CRM.");
    } finally {
      setLoading(false);
    }
  }, [commercialStatus, companyId, ownerId, period, sourceId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  function resetFilters() {
    setPeriod("all");
    setOwnerId("ALL");
    setCompanyId("ALL");
    setCommercialStatus("ALL");
    setSourceId("ALL");
  }

  const avgWonTicket =
    data && data.kpis.wonCount > 0
      ? Math.round(data.kpis.wonValueClp / data.kpis.wonCount)
      : 0;

  return (
    <div className="space-y-4">
      {/* Barra de filtros globales */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D1B2A]">
            <Filter className="h-3.5 w-3.5 text-[#159F91]" />
            Filtros:
          </span>

          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="all">Todo el historial</option>
            <option value="7d">Últimos 7 días</option>
            <option value="30d">Últimos 30 días</option>
            <option value="90d">Últimos 90 días</option>
            <option value="year">Año en curso</option>
          </select>

          <select
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todos los responsables</option>
            {bootstrap.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>

          <select
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            className="h-8 max-w-[190px] rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todas las empresas</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legal_name}
              </option>
            ))}
          </select>

          <select
            value={commercialStatus}
            onChange={(e) => setCommercialStatus(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todos los estados</option>
            {companyStatuses.map((s) => (
              <option key={s.id} value={s.code}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            value={sourceId}
            onChange={(e) => setSourceId(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">Todos los orígenes</option>
            {bootstrap.sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={resetFilters}
          >
            Limpiar
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={loadDashboard}
            disabled={loading}
          >
            <RefreshCw
              className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Actualizar
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="flex h-64 items-center justify-center rounded-xl border border-slate-200 bg-white">
          <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
        </div>
      ) : data ? (
        <>
          {/* Bloque 1: KPIs financieros y de pipeline */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Valor total del pipeline
                </p>
                <div className="rounded-lg bg-[#0D1B2A]/10 p-1.5 text-[#0D1B2A]">
                  <DollarSign className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2 text-2xl font-bold text-[#0D1B2A]">
                {formatCrmMoney(data.kpis.pipelineTotalClp, "CLP")}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {data.kpis.openOpportunities} oportunidades abiertas
              </p>
            </div>

            <div className="rounded-xl border border-[#159F91]/30 bg-gradient-to-br from-white to-[#EBF7F5]/60 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#0F7E73]">
                  Valor ponderado del pipeline
                </p>
                <div className="rounded-lg bg-[#159F91]/15 p-1.5 text-[#159F91]">
                  <TrendingUp className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2 text-2xl font-bold text-[#0F7E73]">
                {formatCrmMoney(data.kpis.pipelineWeightedClp, "CLP")}
              </p>
              <p className="mt-1 text-[11px] text-slate-600">
                Ajustado por probabilidad de cierre
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Ventas ganadas
                </p>
                <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700">
                {formatCrmMoney(data.kpis.wonValueClp, "CLP")}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {data.kpis.wonCount} cierres · Ticket prom.{" "}
                {formatCrmMoney(avgWonTicket, "CLP")}
              </p>
            </div>

            <div className="rounded-xl border border-amber-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Tasa de conversión
                </p>
                <div className="rounded-lg bg-amber-50 p-1.5 text-[#D99A55]">
                  <Target className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2 text-2xl font-bold text-[#0D1B2A]">
                {data.kpis.conversionRate}%
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Ganadas: {data.kpis.wonCount} · Perdidas: {data.kpis.lostCount} (
                {formatCompactClp(data.kpis.lostValueClp)})
              </p>
            </div>
          </div>

          {/* Bloque 2: KPIs operativos y cartera (10 indicadores adicionales) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
            <button
              type="button"
              onClick={() => onNavigateSection("leads")}
              className="rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-[#159F91]/50"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-medium">Prospectos</span>
                <UserPlus className="h-3.5 w-3.5 text-[#159F91]" />
              </div>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {data.kpis.totalLeads}
              </p>
              <p className="text-[10px] text-slate-500">
                +{data.kpis.newLeadsPeriod} en período
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection("companies")}
              className="rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-[#159F91]/50"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-medium">Empresas</span>
                <Building2 className="h-3.5 w-3.5 text-[#0D1B2A]" />
              </div>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {data.kpis.totalCompanies}
              </p>
              <p className="text-[10px] text-[#159F91]">
                {data.kpis.activeClients} clientes activos
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection("contacts")}
              className="rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-[#159F91]/50"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-medium">Contactos</span>
                <Users className="h-3.5 w-3.5 text-[#159F91]" />
              </div>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {data.kpis.totalContacts}
              </p>
              <p className="text-[10px] text-slate-500">
                Directorio comercial activo
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection("tasks")}
              className={`rounded-xl border p-3 text-left shadow-sm transition-colors ${
                data.kpis.overdueTasks > 0
                  ? "border-red-200 bg-red-50/40 hover:border-red-300"
                  : "border-slate-200 bg-white hover:border-[#159F91]/50"
              }`}
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-medium">Tareas activas</span>
                {data.kpis.overdueTasks > 0 ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                ) : (
                  <CheckSquare className="h-3.5 w-3.5 text-[#D99A55]" />
                )}
              </div>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {data.kpis.pendingTasks}
              </p>
              <p
                className={`text-[10px] ${
                  data.kpis.overdueTasks > 0
                    ? "font-semibold text-red-600"
                    : "text-slate-500"
                }`}
              >
                {data.kpis.overdueTasks} vencidas
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection("calendar")}
              className="col-span-2 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-[#159F91]/50 sm:col-span-1"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-medium">Próximas citas</span>
                <CalendarDays className="h-3.5 w-3.5 text-[#159F91]" />
              </div>
              <p className="mt-1 text-xl font-bold text-[#0D1B2A]">
                {data.kpis.upcomingMeetings}
              </p>
              <p className="text-[10px] text-slate-500">Próximos 14 días</p>
            </button>
          </div>

          {/* Gráficos Fila 1: A. Embudo comercial + B. Evolución mensual */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                    Embudo comercial
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Volumen por fase desde prospección hasta cierre ganado
                  </p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.funnel}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <YAxis
                      type="category"
                      dataKey="stage"
                      width={96}
                      tick={{ fontSize: 11 }}
                    />
                    <Tooltip />
                    <Bar dataKey="count" name="Cantidad" radius={[0, 6, 6, 0]}>
                      {data.funnel.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                  Evolución comercial mensual
                </h3>
                <p className="text-[11px] text-slate-500">
                  Oportunidades creadas, ganadas y perdidas (últimos 6 meses)
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.monthlyEvolution}
                    margin={{ top: 4, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="created"
                      name="Creadas"
                      fill="#0D1B2A"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="won"
                      name="Ganadas"
                      fill="#159F91"
                      radius={[4, 4, 0, 0]}
                    />
                    <Line
                      type="monotone"
                      dataKey="lost"
                      name="Perdidas"
                      stroke="#D99A55"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Gráficos Fila 2: C. Pipeline por etapa + D. Rendimiento por responsable */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                  Pipeline por etapa (CLP)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Comparativo entre valor estimado total y valor ponderado
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.pipelineByStage}
                    margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                    <YAxis
                      tickFormatter={(v) => formatCompactClp(Number(v))}
                      tick={{ fontSize: 11 }}
                    />
                    <Tooltip
                      formatter={(val) =>
                        formatCrmMoney(Number(val ?? 0), "CLP")
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="value"
                      name="Valor total"
                      fill="#0D1B2A"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="weightedValue"
                      name="Valor ponderado"
                      fill="#159F91"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                  Rendimiento por responsable (CLP)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Pipeline abierto versus monto ganado por ejecutivo
                </p>
              </div>
              {data.performanceByOwner.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                  Aún no hay oportunidades asignadas para graficar.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.performanceByOwner}
                      margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis
                        tickFormatter={(v) => formatCompactClp(Number(v))}
                        tick={{ fontSize: 11 }}
                      />
                      <Tooltip
                        formatter={(val) =>
                          formatCrmMoney(Number(val ?? 0), "CLP")
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        dataKey="pipelineValue"
                        name="Pipeline abierto"
                        fill="#D99A55"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        dataKey="wonValue"
                        name="Ventas ganadas"
                        fill="#159F91"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Gráficos Fila 3: E. Origen de prospectos + F. Actividades por tipo */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                  Origen de prospectos
                </h3>
                <p className="text-[11px] text-slate-500">
                  Distribución por canal de captación
                </p>
              </div>
              {data.leadsBySource.length === 0 ? (
                <div className="flex h-56 items-center justify-center text-xs text-slate-400">
                  Sin prospectos registrados en este filtro.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.leadsBySource}
                        dataKey="count"
                        nameKey="source"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={80}
                        paddingAngle={3}
                      >
                        {data.leadsBySource.map((_, idx) => (
                          <Cell
                            key={idx}
                            fill={
                              FINDEX_PIE_COLORS[idx % FINDEX_PIE_COLORS.length]
                            }
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                  Actividades comerciales por tipo
                </h3>
                <p className="text-[11px] text-slate-500">
                  Interacciones registradas con clientes y prospectos
                </p>
              </div>
              {data.activitiesByType.length === 0 ? (
                <div className="flex h-56 items-center justify-center text-xs text-slate-400">
                  Sin actividades registradas en este período.
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.activitiesByType}
                      margin={{ top: 4, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="type" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar
                        dataKey="count"
                        name="Actividades"
                        radius={[4, 4, 0, 0]}
                      >
                        {data.activitiesByType.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Fila 4: G. Conversión entre etapas + H. Próximos compromisos */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                  Conversión entre etapas del embudo
                </h3>
                <p className="text-[11px] text-slate-500">
                  Eficiencia de avance entre fases consecutivas
                </p>
              </div>
              <div className="space-y-3">
                {data.stageConversions.map((step) => (
                  <div key={`${step.from}-${step.to}`} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">
                        {step.from} → {step.to}
                      </span>
                      <span className="font-semibold text-[#0D1B2A]">
                        {step.rate}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0D1B2A] to-[#159F91] transition-all"
                        style={{ width: `${Math.min(100, step.rate)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#0D1B2A]">
                    Próximas actividades y tareas
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Compromisos más cercanos de calendario y seguimiento
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    onClick={() => onNavigateSection("calendar")}
                  >
                    Calendario
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    onClick={() => onNavigateSection("tasks")}
                  >
                    Tareas
                  </Button>
                </div>
              </div>

              {data.upcomingCommitments.length === 0 ? (
                <div className="flex h-44 flex-col items-center justify-center text-center text-xs text-slate-400">
                  <UserCheck className="mb-2 h-7 w-7 text-slate-300" />
                  No hay eventos ni tareas pendientes próximas.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.upcomingCommitments.map((item) => (
                    <div
                      key={`${item.kind}-${item.id}`}
                      className="flex items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {item.kind === "event" ? (
                            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#159F91]" />
                          ) : item.overdue ? (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                          ) : (
                            <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[#D99A55]" />
                          )}
                          <span className="truncate font-medium text-[#0D1B2A]">
                            {item.title}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate pl-5 text-[11px] text-slate-500">
                          {item.subtitle}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p
                          className={`text-[11px] font-medium ${
                            item.overdue ? "text-red-600" : "text-slate-600"
                          }`}
                        >
                          {formatSantiagoDateTime(item.date)}
                        </p>
                        {item.overdue && (
                          <Badge
                            variant="outline"
                            className="mt-0.5 border-red-200 bg-red-50 text-[9px] text-red-700"
                          >
                            Vencida
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
