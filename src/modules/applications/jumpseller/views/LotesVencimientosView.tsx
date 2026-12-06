"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Lock,
  Search,
  ShieldAlert,
  Sparkles,
  Unlock,
} from "lucide-react";
import {
  LOT_STATUS_LABELS,
  type FefoSuggestionItem,
  type InventoryLotItem,
  type InventoryLotStatus,
  type JumpsellerBootstrapData,
} from "@/types/jumpseller";
import { formatMoney, formatQty, jumpsellerFetch } from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface LotesVencimientosViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

interface ForecastBucket {
  month: string;
  units: number;
  value: number;
  lots: number;
}

function lotBadgeClass(status: InventoryLotStatus): string {
  switch (status) {
    case "available":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "expiring_soon":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "expired":
      return "border-red-200 bg-red-50 text-red-700";
    case "blocked":
    case "quarantine":
      return "border-purple-200 bg-purple-50 text-purple-700";
    default:
      return "border-slate-200 bg-slate-50 text-slate-500";
  }
}

export function LotesVencimientosView({
  moduleId,
  bootstrap,
  onRefreshBootstrap,
  onNotify,
}: LotesVencimientosViewProps) {
  const canManage = bootstrap.currentUser.permissions.canManageInventory;
  const currency = bootstrap.store.currency || "CLP";

  const [lots, setLots] = useState<InventoryLotItem[]>([]);
  const [forecast, setForecast] = useState<ForecastBucket[]>([]);
  const [summary, setSummary] = useState({
    total_lots: 0,
    available_lots: 0,
    expiring_soon_lots: 0,
    expired_lots: 0,
    blocked_or_quarantine_lots: 0,
    expiring_risk_value: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [windowDays, setWindowDays] = useState("0");
  const [actingLotId, setActingLotId] = useState<string | null>(null);

  // Simulador FEFO
  const [fefoVariantId, setFefoVariantId] = useState("");
  const [fefoQty, setFefoQty] = useState("10");
  const [fefoPlan, setFefoPlan] = useState<{
    requested_qty: number;
    covered_qty: number;
    missing_qty: number;
    items: FefoSuggestionItem[];
  } | null>(null);

  const loadLots = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (locationFilter !== "ALL") params.set("locationId", locationFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (Number(windowDays) > 0) params.set("windowDays", windowDays);
      if (fefoVariantId && Number(fefoQty) > 0) {
        params.set("fefoVariantId", fefoVariantId);
        params.set("fefoQty", fefoQty);
      }

      const res = await jumpsellerFetch<{
        lots: InventoryLotItem[];
        summary: typeof summary;
        expirationForecast: ForecastBucket[];
        fefoPlan: typeof fefoPlan;
      }>(moduleId, `/api/jumpseller/lots?${params.toString()}`);

      setLots(res.lots);
      setSummary(res.summary);
      setForecast(res.expirationForecast);
      setFefoPlan(res.fefoPlan);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudieron cargar los lotes."
      );
    } finally {
      setLoading(false);
    }
  }, [
    moduleId,
    search,
    locationFilter,
    statusFilter,
    windowDays,
    fefoVariantId,
    fefoQty,
    onNotify,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLots();
    }, 150);
    return () => clearTimeout(t);
  }, [loadLots]);

  async function handleLotAction(
    lot: InventoryLotItem,
    action: "block" | "quarantine" | "release"
  ) {
    const label =
      action === "block"
        ? "bloquear"
        : action === "quarantine"
          ? "poner en cuarentena"
          : "liberar a disponible";
    const reason = window.prompt(
      `Motivo para ${label} el lote ${lot.lot_code}:`,
      action === "release" ? "Control de calidad aprobado" : "Revisión de calidad"
    );
    if (reason === null) return;

    setActingLotId(lot.id);
    try {
      await jumpsellerFetch(moduleId, `/api/jumpseller/lots/${lot.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action, reason }),
      });
      onNotify("success", `Estado del lote ${lot.lot_code} actualizado.`);
      await Promise.all([loadLots(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo actualizar el lote."
      );
    } finally {
      setActingLotId(null);
    }
  }

  // Variantes únicas presentes en lotes para el simulador FEFO
  const lotVariants = Array.from(
    new Map(
      lots.map((l) => [
        l.variant_id,
        `${l.product_name} — ${l.variant_option} (${l.variant_sku || "Sin SKU"})`,
      ])
    ).entries()
  );

  return (
    <div className="space-y-4">
      {/* KPIs de Lotes y Riesgo de Vencimiento */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Lotes disponibles</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">
              {summary.available_lots}
            </p>
          </CardContent>
        </Card>
        <Card className="border-amber-200/90 bg-amber-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-amber-800">Próximos a vencer</p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {summary.expiring_soon_lots}
            </p>
          </CardContent>
        </Card>
        <Card className="border-red-200/90 bg-red-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-red-700">Vencidos (auto-bloq.)</p>
            <p className="mt-1 text-2xl font-bold text-red-800">
              {summary.expired_lots}
            </p>
          </CardContent>
        </Card>
        <Card className="border-purple-200/80 bg-purple-50/30">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-purple-800">Bloq. / Cuarentena</p>
            <p className="mt-1 text-2xl font-bold text-purple-900">
              {summary.blocked_or_quarantine_lots}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Valor en riesgo</p>
            <p className="mt-1 text-lg font-bold text-[#0D1B2A]">
              {formatMoney(summary.expiring_risk_value, currency)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Proyección de vencimientos + Simulador FEFO */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="border-slate-200/90 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <CalendarClock className="h-4 w-4 text-[#159F91]" />
              Calendario de Vencimientos por Mes
            </CardTitle>
          </CardHeader>
          <CardContent>
            {forecast.length === 0 ? (
              <p className="py-4 text-xs text-slate-400">
                Aún no existen lotes con fecha de vencimiento registrados.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-3">
                {forecast.slice(0, 6).map((b) => (
                  <div
                    key={b.month}
                    className={`rounded-lg border p-2.5 text-xs ${
                      b.month === "VENCIDOS"
                        ? "border-red-200 bg-red-50/70"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <p
                      className={`font-mono text-[11px] font-bold ${
                        b.month === "VENCIDOS"
                          ? "text-red-700"
                          : "text-[#0D1B2A]"
                      }`}
                    >
                      {b.month}
                    </p>
                    <p className="mt-1 font-semibold text-slate-800">
                      {formatQty(b.units)} uds · {b.lots} lote(s)
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {formatMoney(b.value, currency)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Sparkles className="h-4 w-4 text-[#159F91]" />
              Simulador de Despacho FEFO (Qué lotes salen primero)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex flex-wrap gap-2">
              <select
                value={fefoVariantId}
                onChange={(e) => setFefoVariantId(e.target.value)}
                className="h-8 flex-1 min-w-[200px] rounded-md border border-slate-200 bg-white px-2 text-xs"
              >
                <option value="">Selecciona variante con lotes...</option>
                {lotVariants.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <Input
                type="number"
                min={1}
                value={fefoQty}
                onChange={(e) => setFefoQty(e.target.value)}
                className="h-8 w-24 font-mono text-xs"
                placeholder="Cant."
              />
            </div>

            {fefoPlan ? (
              <div className="rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/60 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-[#0F7E73]">
                    Orden sugerido FEFO ({formatQty(fefoPlan.covered_qty)} /{" "}
                    {formatQty(fefoPlan.requested_qty)} uds cubiertas)
                  </span>
                  {fefoPlan.missing_qty > 0 && (
                    <span className="text-red-600">
                      Faltan {formatQty(fefoPlan.missing_qty)} uds
                    </span>
                  )}
                </div>
                {fefoPlan.items.length === 0 ? (
                  <p className="text-[11px] text-amber-800">
                    No hay lotes vigentes disponibles (los lotes vencidos o en
                    cuarentena quedan excluidos automáticamente).
                  </p>
                ) : (
                  <ol className="space-y-1 text-[11px]">
                    {fefoPlan.items.map((item, idx) => (
                      <li
                        key={item.lot_id}
                        className="flex items-center justify-between rounded bg-white/80 px-2 py-1"
                      >
                        <span>
                          <strong>#{idx + 1}</strong>{" "}
                          <span className="font-mono font-semibold">
                            {item.lot_code}
                          </span>{" "}
                          ({item.location_name}) · Vence:{" "}
                          {item.expiration_date ?? "Sin venc."}
                        </span>
                        <strong className="font-mono text-[#0F7E73]">
                          Sacar {formatQty(item.suggested_take)} uds
                        </strong>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Selecciona una variante y una cantidad para ver el orden exacto
                de salida FEFO sin riesgo de despachar productos vencidos.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Filtros y tabla de lotes */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-3.5">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Buscar código de lote, SKU, producto, factura..."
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
            {bootstrap.locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        )}

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
        >
          <option value="ALL">Todos los estados</option>
          {(Object.keys(LOT_STATUS_LABELS) as InventoryLotStatus[]).map((st) => (
            <option key={st} value={st}>
              {LOT_STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        <select
          value={windowDays}
          onChange={(e) => setWindowDays(e.target.value)}
          className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
        >
          <option value="0">Cualquier fecha de vencimiento</option>
          {bootstrap.settings.expiration_alert_days.map((d) => (
            <option key={d} value={String(d)}>
              Vencen en ≤ {d} días
            </option>
          ))}
        </select>
      </div>

      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              Calculando estados FEFO y vencimientos...
            </div>
          ) : lots.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 space-y-1">
              <p className="font-semibold text-slate-700">
                No hay lotes registrados con estos filtros
              </p>
              <p>
                Registra un <strong>Ingreso / Lote</strong> en Inventario,
                ingresa una <strong>Factura</strong> o recepciona una{" "}
                <strong>Orden de Compra</strong> para activar el control FEFO.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[1000px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Lote</th>
                  <th className="px-3 py-2.5">Producto / SKU</th>
                  <th className="px-3 py-2.5">Ubicación</th>
                  <th className="px-3 py-2.5">Vencimiento</th>
                  <th className="px-3 py-2.5 text-right">Recibido</th>
                  <th className="px-3 py-2.5 text-right text-[#0F7E73]">
                    Disponible
                  </th>
                  <th className="px-3 py-2.5 text-right text-amber-700">
                    Reservado
                  </th>
                  <th className="px-3 py-2.5 text-right text-red-600">
                    Bloqueado
                  </th>
                  <th className="px-3 py-2.5">Proveedor / Doc.</th>
                  <th className="px-3 py-2.5">Estado</th>
                  {canManage && (
                    <th className="px-4 py-2.5 text-right">Control</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lots.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2">
                      <div className="font-mono font-bold text-[#0D1B2A]">
                        {l.lot_code}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Rec: {l.received_date}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-[#0D1B2A]">
                        {l.product_name}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {l.variant_sku || l.variant_option}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {l.location_name}
                    </td>
                    <td className="px-3 py-2">
                      {l.expiration_date ? (
                        <div>
                          <div className="font-mono font-semibold text-[#0D1B2A]">
                            {l.expiration_date}
                          </div>
                          <div
                            className={`text-[10px] font-semibold ${
                              (l.days_to_expiry ?? 999) < 0
                                ? "text-red-600"
                                : (l.days_to_expiry ?? 999) <= 30
                                  ? "text-amber-700"
                                  : "text-slate-500"
                            }`}
                          >
                            {(l.days_to_expiry ?? 0) < 0
                              ? `Vencido hace ${Math.abs(l.days_to_expiry ?? 0)}d`
                              : `En ${l.days_to_expiry} días`}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Sin venc.</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">
                      {formatQty(l.received_qty)}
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
                    <td className="px-3 py-2 text-[11px] text-slate-600">
                      <div>{l.supplier_name || "—"}</div>
                      {l.purchase_document_ref && (
                        <div className="font-mono text-[10px] text-slate-400">
                          {l.purchase_document_ref}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${lotBadgeClass(l.status)}`}
                      >
                        {LOT_STATUS_LABELS[l.status]}
                      </Badge>
                    </td>
                    {canManage && (
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {(l.status === "available" ||
                            l.status === "expiring_soon") && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={actingLotId === l.id}
                                onClick={() => handleLotAction(l, "quarantine")}
                                className="h-7 px-2 text-[10px]"
                                title="Poner en cuarentena"
                              >
                                <AlertTriangle className="h-3 w-3 text-amber-600" />
                                Cuarentena
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={actingLotId === l.id}
                                onClick={() => handleLotAction(l, "block")}
                                className="h-7 px-2 text-[10px]"
                                title="Bloquear lote"
                              >
                                <Lock className="h-3 w-3 text-red-600" />
                              </Button>
                            </>
                          )}
                          {(l.status === "blocked" ||
                            l.status === "quarantine") && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={actingLotId === l.id}
                              onClick={() => handleLotAction(l, "release")}
                              className="h-7 px-2 text-[10px]"
                              title="Liberar a disponible"
                            >
                              <Unlock className="h-3 w-3 text-emerald-600" />
                              Liberar
                            </Button>
                          )}
                          {l.status === "expired" && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-red-600"
                              title="Bloqueado automáticamente por vencimiento"
                            >
                              <ShieldAlert className="h-3.5 w-3.5" />
                              Vencido
                            </span>
                          )}
                          {l.status === "depleted" && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-slate-300" />
                          )}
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
    </div>
  );
}
