"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  Eye,
  Loader2,
  MapPin,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Truck,
  User,
} from "lucide-react";
import {
  PREPARATION_STATUS_LABELS,
  type JumpsellerBootstrapData,
  type OrderPreparationStatus,
  type SalesOrderDetail,
  type SalesOrderSummary,
} from "@/types/jumpseller";
import {
  formatDateTime,
  formatMoney,
  formatQty,
  jumpsellerFetch,
} from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface PedidosViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

interface OrdersSummaryStats {
  total: number;
  paid_pending_prep: number;
  allocated: number;
  dispatched: number;
  canceled: number;
}

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  paid: "Pagado",
  pending: "Pendiente",
  canceled: "Cancelado",
  abandoned: "Abandonado",
};

function paymentBadgeClass(statusEnum: string): string {
  switch (statusEnum) {
    case "paid":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "canceled":
    case "abandoned":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-amber-200 bg-amber-50 text-amber-800";
  }
}

function prepBadgeClass(prep: OrderPreparationStatus): string {
  switch (prep) {
    case "dispatched":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "allocated":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "reserved":
      return "border-indigo-200 bg-indigo-50 text-indigo-700";
    case "canceled":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-amber-200 bg-amber-50 text-amber-800";
  }
}

function formatAddress(addr: Record<string, unknown>): string {
  const parts = [
    addr.address,
    addr.street_number,
    addr.municipality,
    addr.city,
    addr.region,
    addr.country,
  ]
    .map((v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : ""))
    .filter(Boolean);
  return parts.join(", ");
}

export function PedidosView({
  moduleId,
  bootstrap,
  onRefreshBootstrap,
  onNotify,
}: PedidosViewProps) {
  const [orders, setOrders] = useState<SalesOrderSummary[]>([]);
  const [summary, setSummary] = useState<OrdersSummaryStats>({
    total: 0,
    paid_pending_prep: 0,
    allocated: 0,
    dispatched: 0,
    canceled: 0,
  });
  const [loading, setLoading] = useState(true);
  const [syncingMode, setSyncingMode] = useState<"incremental" | "full" | null>(
    null
  );

  // Filtros
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [prepFilter, setPrepFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Detalle de pedido seleccionado
  const [selectedOrder, setSelectedOrder] = useState<SalesOrderDetail | null>(
    null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [runningAction, setRunningAction] = useState<
    "allocate_fefo" | "dispatch" | "cancel_restock" | null
  >(null);

  const defaultLocId =
    bootstrap.locations.find((l) => l.is_default)?.id ??
    bootstrap.locations[0]?.id ??
    "";
  const [dispatchLocationId, setDispatchLocationId] = useState(defaultLocId);
  const [cancelReason, setCancelReason] = useState("");

  const canOperate = bootstrap.currentUser.permissions.canManageOrders;

  useEffect(() => {
    if (!dispatchLocationId && defaultLocId) {
      setDispatchLocationId(defaultLocId);
    }
  }, [defaultLocId, dispatchLocationId]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (prepFilter !== "ALL") params.set("prepStatus", prepFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);

      const res = await jumpsellerFetch<{
        orders: SalesOrderSummary[];
        summary: OrdersSummaryStats;
      }>(moduleId, `/api/jumpseller/orders?${params.toString()}`);

      setOrders(res.orders);
      setSummary(res.summary);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudieron cargar los pedidos."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, search, statusFilter, prepFilter, fromDate, toDate, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOrders();
    }, 180);
    return () => clearTimeout(t);
  }, [loadOrders]);

  const openOrderDetail = useCallback(
    async (orderId: string) => {
      setLoadingDetail(true);
      try {
        const res = await jumpsellerFetch<{ order: SalesOrderDetail }>(
          moduleId,
          `/api/jumpseller/orders/${orderId}`
        );
        setSelectedOrder(res.order);
      } catch (err) {
        onNotify(
          "error",
          err instanceof Error
            ? err.message
            : "No se pudo cargar el detalle del pedido."
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [moduleId, onNotify]
  );

  async function handleSyncOrders(fullSync: boolean) {
    setSyncingMode(fullSync ? "full" : "incremental");
    try {
      const res = await jumpsellerFetch<{
        ok: boolean;
        summary: {
          ordersSynced: number;
          itemsFailed: number;
          restockedCanceled: number;
        };
      }>(moduleId, "/api/jumpseller/sync/orders", {
        method: "POST",
        body: JSON.stringify({ fullSync }),
      });

      const restockNote =
        res.summary.restockedCanceled > 0
          ? ` (${res.summary.restockedCanceled} cancelados restituidos)`
          : "";
      onNotify(
        "success",
        `Sincronización ${fullSync ? "completa" : "incremental"} finalizada: ${res.summary.ordersSynced} pedidos procesados${restockNote}.`
      );
      await Promise.all([loadOrders(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudieron sincronizar los pedidos."
      );
    } finally {
      setSyncingMode(null);
    }
  }

  async function handleOrderAction(
    action: "allocate_fefo" | "dispatch" | "cancel_restock"
  ) {
    if (!selectedOrder) return;

    if (action === "allocate_fefo" && !dispatchLocationId) {
      onNotify("error", "Selecciona una bodega / ubicación de despacho.");
      return;
    }

    if (action === "dispatch") {
      const ok = window.confirm(
        `¿Confirmar despacho del pedido #${selectedOrder.order_number}? Se descontarán los lotes FEFO asignados en el inventario corporativo y se registrará un movimiento inmutable en Kardex.`
      );
      if (!ok) return;
    }

    if (action === "cancel_restock") {
      const ok = window.confirm(
        `¿Cancelar y restituir stock del pedido #${selectedOrder.order_number}? Esta operación es idempotente: libera reservas activas y reingresa lotes despachados sin duplicar restituciones.`
      );
      if (!ok) return;
    }

    setRunningAction(action);
    try {
      const payload =
        action === "allocate_fefo"
          ? { action, location_id: dispatchLocationId }
          : action === "dispatch"
            ? { action }
            : { action, reason: cancelReason.trim() };

      const res = await jumpsellerFetch<{
        ok: boolean;
        result?: Record<string, unknown>;
      }>(moduleId, `/api/jumpseller/orders/${selectedOrder.id}/actions`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (action === "allocate_fefo") {
        const allocated = Number(res.result?.allocated_units ?? 0);
        const shortage = Number(res.result?.shortage_units ?? 0);
        if (shortage > 0) {
          onNotify(
            "success",
            `Asignación FEFO parcial: ${formatQty(allocated)} unid. reservadas. Faltan ${formatQty(shortage)} unid. con stock/lotes disponibles en la ubicación seleccionada.`
          );
        } else {
          onNotify(
            "success",
            `Lotes FEFO asignados correctamente (${formatQty(allocated)} unid. reservadas).`
          );
        }
      } else if (action === "dispatch") {
        const dispatched = Number(res.result?.dispatched_units ?? 0);
        onNotify(
          "success",
          `Despacho confirmado (${formatQty(dispatched)} unid.). Movimientos registrados en Kardex.`
        );
      } else {
        setCancelReason("");
        const already = Boolean(res.result?.already_processed);
        onNotify(
          "success",
          already
            ? "La restitución de este pedido ya había sido procesada previamente (idempotencia garantizada)."
            : "Pedido cancelado y stock restituido correctamente."
        );
      }

      await Promise.all([
        openOrderDetail(selectedOrder.id),
        loadOrders(),
        onRefreshBootstrap(),
      ]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo ejecutar la operación sobre el pedido."
      );
    } finally {
      setRunningAction(null);
    }
  }

  // ============================================================================
  // VISTA DETALLADA DE UN PEDIDO
  // ============================================================================
  if (selectedOrder) {
    const addressLine = formatAddress(selectedOrder.shipping_address);
    const hasPendingToAllocate = selectedOrder.items.some(
      (i) => i.variant_id && i.quantity - i.allocated_qty - i.dispatched_qty > 0
    );
    const hasAllocatedReadyToDispatch = selectedOrder.allocations.some(
      (a) => a.status === "allocated"
    );
    const isCanceled = selectedOrder.preparation_status === "canceled";
    const isDispatched = selectedOrder.preparation_status === "dispatched";

    return (
      <div className="space-y-4">
        {/* Cabecera */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedOrder(null)}
              className="h-8 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver a pedidos
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#0D1B2A]">
                  Pedido #{selectedOrder.order_number}
                </h3>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${paymentBadgeClass(selectedOrder.status_enum)}`}
                >
                  Pago:{" "}
                  {PAYMENT_STATUS_LABELS[selectedOrder.status_enum] ??
                    selectedOrder.payment_status}
                </Badge>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${prepBadgeClass(selectedOrder.preparation_status)}`}
                >
                  {PREPARATION_STATUS_LABELS[selectedOrder.preparation_status]}
                </Badge>
                {selectedOrder.restock_processed && (
                  <Badge
                    variant="outline"
                    className="border-slate-300 bg-slate-100 text-[10px] text-slate-700"
                  >
                    Restitución aplicada
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-500">
                ID Jumpseller:{" "}
                <span className="font-mono font-semibold text-slate-700">
                  #{selectedOrder.jumpseller_order_id}
                </span>{" "}
                · Fecha: <strong>{formatDateTime(selectedOrder.order_date)}</strong>{" "}
                · Sincronizado: {formatDateTime(selectedOrder.synced_at)}
              </p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-[11px] text-slate-500">Total pedido</p>
            <p className="text-lg font-bold font-mono text-[#0D1B2A]">
              {formatMoney(selectedOrder.total_amount, selectedOrder.currency)}
            </p>
          </div>
        </div>

        {/* Regla de no doble descuento */}
        <div className="rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/65 px-4 py-2.5 text-xs text-[#0D1B2A]">
          <strong>Trazabilidad corporativa e idempotencia:</strong> Jumpseller ya
          descontó su stock publicado al recibir la orden. Al asignar lotes{" "}
          <strong>FEFO</strong> y confirmar despacho aquí, solo se actualiza el
          inventario físico y los lotes de la intranet (sin volver a descontar en
          Jumpseller ni permitir lotes vencidos o bloqueados).
        </div>

        {/* Datos Cliente / Envío + Panel de Flujo FEFO */}
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="border-slate-200/90 lg:col-span-5">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
                <User className="h-4 w-4 text-[#159F91]" />
                Cliente y Despacho
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-500">Cliente</span>
                <span className="font-semibold text-[#0D1B2A]">
                  {selectedOrder.customer_name || "Sin nombre"}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-500">Email</span>
                <span className="font-mono text-slate-700">
                  {selectedOrder.customer_email || "—"}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-500">Teléfono</span>
                <span className="font-mono text-slate-700">
                  {selectedOrder.customer_phone || "—"}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-500">Método de envío</span>
                <span className="text-slate-700">
                  {selectedOrder.shipping_method_name || "Estándar"} (
                  {formatMoney(selectedOrder.shipping_price, selectedOrder.currency)}
                  )
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <span className="text-slate-500">Cumplimiento JS</span>
                <span className="font-mono text-slate-700">
                  {selectedOrder.fulfillment_status || "unfulfilled"} ·{" "}
                  {selectedOrder.shipping_status || "pending"}
                </span>
              </div>
              {addressLine && (
                <div className="pt-1">
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <MapPin className="h-3 w-3 text-[#159F91]" />
                    Dirección de envío
                  </p>
                  <p className="mt-0.5 text-slate-700">{addressLine}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-slate-200/90 lg:col-span-7">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
                <Truck className="h-4 w-4 text-[#159F91]" />
                Operación de Preparación, Lotes FEFO y Despacho
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {!canOperate ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-600">
                  Tu rol actual es de solo consulta para pedidos. Un usuario con
                  rol Administrador, Ventas/Operaciones o Encargado de inventario
                  puede asignar lotes FEFO y confirmar despachos.
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600">
                        Bodega / Ubicación de despacho FEFO
                      </label>
                      <select
                        value={dispatchLocationId}
                        onChange={(e) => setDispatchLocationId(e.target.value)}
                        disabled={isCanceled || isDispatched}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs text-[#0D1B2A]"
                      >
                        {bootstrap.locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({loc.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          runningAction !== null ||
                          isCanceled ||
                          isDispatched ||
                          !hasPendingToAllocate
                        }
                        onClick={() => handleOrderAction("allocate_fefo")}
                        className="h-9 flex-1 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
                      >
                        {runningAction === "allocate_fefo" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Boxes className="h-3.5 w-3.5" />
                        )}
                        1. Asignar lotes (FEFO)
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          runningAction !== null ||
                          isCanceled ||
                          isDispatched ||
                          !hasAllocatedReadyToDispatch
                        }
                        onClick={() => handleOrderAction("dispatch")}
                        className="h-9 flex-1 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                      >
                        {runningAction === "dispatch" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PackageCheck className="h-3.5 w-3.5" />
                        )}
                        2. Confirmar despacho
                      </Button>
                    </div>
                  </div>

                  {/* Restitución / Cancelación idempotente */}
                  <div className="rounded-lg border border-red-200/70 bg-red-50/40 p-3 space-y-2">
                    <p className="text-[11px] font-semibold text-red-800">
                      Cancelación / Devolución y Restitución Idempotente
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        type="text"
                        placeholder="Motivo de cancelación o devolución (opcional)"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        disabled={
                          selectedOrder.restock_processed &&
                          selectedOrder.preparation_status === "canceled"
                        }
                        className="h-8 flex-1 min-w-[200px] bg-white text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={
                          runningAction !== null ||
                          (selectedOrder.restock_processed &&
                            selectedOrder.preparation_status === "canceled")
                        }
                        onClick={() => handleOrderAction("cancel_restock")}
                        className="h-8 border-red-300 text-xs text-red-700 hover:bg-red-100"
                      >
                        {runningAction === "cancel_restock" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" />
                        )}
                        Cancelar / Restituir stock
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Tabla de ítems del pedido */}
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Productos del Pedido ({selectedOrder.items.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Producto / Variante</th>
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5 text-right">Precio Unit.</th>
                  <th className="px-3 py-2.5 text-right">Pedido</th>
                  <th className="px-3 py-2.5 text-right text-sky-700">
                    Reservado / FEFO
                  </th>
                  <th className="px-3 py-2.5 text-right text-emerald-700">
                    Despachado
                  </th>
                  <th className="px-4 py-2.5">Vínculo Catálogo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedOrder.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#0D1B2A]">
                        {item.product_name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {item.variant_option}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-700">
                      {item.sku || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatMoney(item.unit_price, selectedOrder.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {formatQty(item.quantity)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-700">
                      {formatQty(item.allocated_qty)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                      {formatQty(item.dispatched_qty)}
                    </td>
                    <td className="px-4 py-2.5">
                      {item.variant_id ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Vinculado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Sincronizar catálogo
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Tabla de Lotes FEFO asignados */}
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Trazabilidad de Lotes FEFO Asignados ({selectedOrder.allocations.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {selectedOrder.allocations.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                Aún no se han asignado lotes FEFO a este pedido. Selecciona una
                bodega y pulsa «1. Asignar lotes (FEFO)».
              </p>
            ) : (
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Lote</th>
                    <th className="px-3 py-2.5">Vencimiento</th>
                    <th className="px-3 py-2.5">Producto / SKU</th>
                    <th className="px-3 py-2.5">Ubicación</th>
                    <th className="px-3 py-2.5 text-right">Cantidad</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-4 py-2.5">Fecha evento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedOrder.allocations.map((al) => (
                    <tr key={al.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono font-bold text-[#0D1B2A]">
                        {al.lot_code}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {al.expiration_date ?? "Sin venc."}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#0D1B2A]">
                          {al.product_name}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {al.sku || "—"}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {al.location_name}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-[#0F7E73]">
                        {formatQty(al.quantity)}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          variant="outline"
                          className={
                            al.status === "dispatched"
                              ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                              : al.status === "restocked"
                                ? "border-red-200 bg-red-50 text-[10px] text-red-700"
                                : "border-sky-200 bg-sky-50 text-[10px] text-sky-700"
                          }
                        >
                          {al.status === "dispatched"
                            ? "Despachado"
                            : al.status === "restocked"
                              ? "Restituido"
                              : "Reservado FEFO"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                        {formatDateTime(
                          al.restocked_at ?? al.dispatched_at ?? al.created_at
                        )}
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

  // ============================================================================
  // VISTA LISTADO DE PEDIDOS
  // ============================================================================
  return (
    <div className="space-y-4">
      {/* KPIs de Pedidos */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Pedidos sincronizados</p>
            <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
              {formatQty(summary.total)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-amber-200/80 bg-amber-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-amber-800">
              Pagados pend. preparación
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {formatQty(summary.paid_pending_prep)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-sky-200/80 bg-sky-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-sky-800">
              Lotes FEFO asignados
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-900">
              {formatQty(summary.allocated)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-emerald-200/80 bg-emerald-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-emerald-800">
              Despachados
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-900">
              {formatQty(summary.dispatched)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-red-200/80 bg-red-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-red-700">
              Cancelados / Restituidos
            </p>
            <p className="mt-1 text-2xl font-bold text-red-800">
              {formatQty(summary.canceled)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros y Sincronización */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Buscar N° pedido, cliente, SKU..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 text-xs"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Todos los pagos</option>
            <option value="paid">Pagado</option>
            <option value="pending">Pendiente pago</option>
            <option value="canceled">Cancelado</option>
            <option value="abandoned">Abandonado</option>
          </select>

          <select
            value={prepFilter}
            onChange={(e) => setPrepFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Toda preparación</option>
            <option value="pending">Pendiente preparación</option>
            <option value="reserved">Reserva parcial</option>
            <option value="allocated">Lotes FEFO asignados</option>
            <option value="dispatched">Despachado</option>
            <option value="canceled">Cancelado / Restituido</option>
          </select>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 w-36 text-xs"
            title="Desde fecha"
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 w-36 text-xs"
            title="Hasta fecha"
          />
        </div>

        {canOperate && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={syncingMode !== null || !bootstrap.credentialsConfigured}
              onClick={() => handleSyncOrders(false)}
              className="h-9 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingMode === "incremental" ? "animate-spin" : ""}`}
              />
              {syncingMode === "incremental"
                ? "Sincronizando..."
                : "Sincronizar nuevos"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={syncingMode !== null || !bootstrap.credentialsConfigured}
              onClick={() => handleSyncOrders(true)}
              className="h-9 text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingMode === "full" ? "animate-spin" : ""}`}
              />
              {syncingMode === "full" ? "Sincronizando..." : "Sincronización completa"}
            </Button>
          </div>
        )}
      </div>

      {/* Tabla principal de Pedidos */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading || loadingDetail ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              {loadingDetail
                ? "Cargando detalle del pedido y trazabilidad FEFO..."
                : "Cargando pedidos sincronizados..."}
            </div>
          ) : orders.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <ShoppingBag className="mx-auto h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No hay pedidos para mostrar
              </p>
              <p className="mx-auto max-w-md text-xs text-slate-500">
                Ejecuta «Sincronizar nuevos» o «Sincronización completa» para
                importar las ventas de Jumpseller, o configura el webhook HMAC
                SHA-256 en Configuración para recibirlos en tiempo real.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Pedido</th>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5 text-right">Unidades (Asig/Desp)</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Pago</th>
                  <th className="px-3 py-2.5">Preparación Intranet</th>
                  <th className="px-3 py-2.5">Envío JS</th>
                  <th className="px-4 py-2.5 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((ord) => (
                  <tr
                    key={ord.id}
                    onClick={() => void openOrderDetail(ord.id)}
                    className="cursor-pointer hover:bg-slate-50/80"
                  >
                    <td className="px-4 py-2.5 font-mono font-bold text-[#0D1B2A]">
                      #{ord.order_number}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                      {formatDateTime(ord.order_date)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-[#0D1B2A]">
                        {ord.customer_name || "Cliente sin nombre"}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {ord.customer_email || "—"}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      <strong>{formatQty(ord.units_total)}</strong>{" "}
                      <span className="text-[10px] text-slate-500">
                        ({formatQty(ord.units_allocated)} /{" "}
                        {formatQty(ord.units_dispatched)})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0D1B2A]">
                      {formatMoney(ord.total_amount, ord.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${paymentBadgeClass(ord.status_enum)}`}
                      >
                        {PAYMENT_STATUS_LABELS[ord.status_enum] ??
                          ord.payment_status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${prepBadgeClass(ord.preparation_status)}`}
                      >
                        {PREPARATION_STATUS_LABELS[ord.preparation_status]}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-600">
                      {ord.shipping_status || ord.fulfillment_status || "—"}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void openOrderDetail(ord.id)}
                        className="h-7 px-2.5 text-[11px]"
                      >
                        <Eye className="h-3 w-3 text-[#159F91]" />
                        Ver
                      </Button>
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
