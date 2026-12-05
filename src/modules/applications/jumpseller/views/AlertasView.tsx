"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  ALERT_TYPE_LABELS,
  type InventoryAlertItem,
  type InventoryAlertType,
  type JumpsellerBootstrapData,
} from "@/types/jumpseller";
import { formatDateTime, jumpsellerFetch } from "../jumpseller-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface AlertasViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

export function AlertasView({
  moduleId,
  bootstrap,
  onRefreshBootstrap,
  onNotify,
}: AlertasViewProps) {
  const canAct = bootstrap.currentUser.role !== "management";

  const [alerts, setAlerts] = useState<InventoryAlertItem[]>([]);
  const [counts, setCounts] = useState({
    open: 0,
    acknowledged: 0,
    critical: 0,
    warning: 0,
  });
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [statusFilter, setStatusFilter] = useState("active");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        severity: severityFilter,
        type: typeFilter,
      });
      const res = await jumpsellerFetch<{
        alerts: InventoryAlertItem[];
        counts: typeof counts;
      }>(moduleId, `/api/jumpseller/alerts?${params.toString()}`);
      setAlerts(res.alerts);
      setCounts(res.counts);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudieron cargar las alertas."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, statusFilter, severityFilter, typeFilter, onNotify]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  async function handleRecalculate() {
    setRecalculating(true);
    try {
      const res = await jumpsellerFetch<{
        summary: { expired_lots_auto_blocked: number; active_alerts: number };
      }>(moduleId, "/api/jumpseller/alerts", { method: "POST" });
      onNotify(
        "success",
        `Alertas recalculadas (${res.summary?.active_alerts ?? 0} activas; ${res.summary?.expired_lots_auto_blocked ?? 0} lotes vencidos auto-bloqueados).`
      );
      await Promise.all([loadAlerts(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al recalcular alertas."
      );
    } finally {
      setRecalculating(false);
    }
  }

  async function handleUpdateAlert(
    id: string,
    status: "acknowledged" | "resolved"
  ) {
    try {
      await jumpsellerFetch(moduleId, `/api/jumpseller/alerts/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await Promise.all([loadAlerts(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo actualizar la alerta."
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="border-red-200/80 bg-red-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-red-700">Críticas activas</p>
            <p className="mt-1 text-2xl font-bold text-red-800">
              {counts.critical}
            </p>
          </CardContent>
        </Card>
        <Card className="border-amber-200/80 bg-amber-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-amber-800">Advertencias activas</p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {counts.warning}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Sin revisar (abiertas)</p>
            <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
              {counts.open}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Reconocidas</p>
            <p className="mt-1 text-2xl font-bold text-[#0F7E73]">
              {counts.acknowledged}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
          >
            <option value="active">Activas (abiertas + reconocidas)</option>
            <option value="open">Solo abiertas</option>
            <option value="acknowledged">Reconocidas</option>
            <option value="resolved">Resueltas</option>
            <option value="ALL">Todas</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
          >
            <option value="ALL">Todas las severidades</option>
            <option value="critical">Crítica</option>
            <option value="warning">Advertencia</option>
            <option value="info">Informativa</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
          >
            <option value="ALL">Todos los tipos</option>
            {(Object.keys(ALERT_TYPE_LABELS) as InventoryAlertType[]).map(
              (t) => (
                <option key={t} value={t}>
                  {ALERT_TYPE_LABELS[t]}
                </option>
              )
            )}
          </select>
        </div>

        {canAct && (
          <Button
            type="button"
            size="sm"
            disabled={recalculating}
            onClick={handleRecalculate}
            className="h-8 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${recalculating ? "animate-spin" : ""}`}
            />
            Recalcular alertas y lotes
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
          Cargando centro de alertas...
        </div>
      ) : alerts.length === 0 ? (
        <Card className="border-dashed border-slate-300">
          <CardContent className="py-12 text-center space-y-2 text-xs text-slate-500">
            <Bell className="mx-auto h-8 w-8 text-emerald-500" />
            <p className="font-semibold text-slate-700">
              Sin alertas pendientes para estos filtros
            </p>
            <p>
              Las alertas se generan automáticamente ante stock bajo, agotado,
              lotes próximos a vencer ({bootstrap.settings.expiration_alert_days.join("/")}d),
              vencidos o diferencias contra Jumpseller.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {alerts.map((a) => (
            <div
              key={a.id}
              className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-white p-4 ${
                a.severity === "critical" && a.status !== "resolved"
                  ? "border-red-200"
                  : a.severity === "warning" && a.status !== "resolved"
                    ? "border-amber-200"
                    : "border-slate-200"
              }`}
            >
              <div className="flex items-start gap-3">
                {a.severity === "critical" ? (
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#0D1B2A]">
                      {a.title}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {ALERT_TYPE_LABELS[a.alert_type] || a.alert_type}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={
                        a.status === "resolved"
                          ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                          : a.status === "acknowledged"
                            ? "border-sky-200 bg-sky-50 text-[10px] text-sky-700"
                            : "border-amber-200 bg-amber-50 text-[10px] text-amber-800"
                      }
                    >
                      {a.status === "open"
                        ? "Abierta"
                        : a.status === "acknowledged"
                          ? "Reconocida"
                          : "Resuelta"}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">{a.message}</p>
                  <p className="text-[10px] text-slate-400">
                    Detectada: {formatDateTime(a.created_at)}
                  </p>
                </div>
              </div>

              {canAct && a.status !== "resolved" && (
                <div className="flex items-center gap-1.5">
                  {a.status === "open" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleUpdateAlert(a.id, "acknowledged")}
                      className="h-7 text-[11px]"
                    >
                      <Check className="h-3 w-3 text-[#159F91]" />
                      Reconocer
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleUpdateAlert(a.id, "resolved")}
                    className="h-7 text-[11px]"
                  >
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    Resolver
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
