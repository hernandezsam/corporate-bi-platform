"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  PackagePlus,
  Paperclip,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { FacturasView } from "./FacturasView";
import {
  PURCHASE_STATUS_LABELS,
  type JumpsellerBootstrapData,
  type JumpsellerProductWithVariants,
  type PurchaseOrderDetail,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
  type SupplierItem,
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
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

interface ComprasViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

interface DraftPoLine {
  variant_id: string;
  sku: string;
  product_name: string;
  variant_option: string;
  ordered_qty: string;
  unit_cost: string;
}

interface ReceiveLineDraft {
  purchase_order_item_id: string;
  sku: string;
  product_name: string;
  variant_option: string;
  pending_qty: number;
  received_qty: string;
  unit_cost: string;
  lot_code: string;
  manufactured_date: string;
  expiration_date: string;
}

function poBadgeClass(status: PurchaseOrderStatus): string {
  switch (status) {
    case "received":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "partial":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "sent":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "canceled":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-slate-200 bg-slate-100 text-slate-600";
  }
}

export function ComprasView({
  moduleId,
  bootstrap,
  onRefreshBootstrap,
  onNotify,
}: ComprasViewProps) {
  const [subTab, setSubTab] = useState<"orders" | "invoices">("orders");
  const [orders, setOrders] = useState<PurchaseOrderSummary[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    partial: 0,
    received: 0,
    total_amount: 0,
  });
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [supplierFilter, setSupplierFilter] = useState("ALL");

  // Modal / Vista creación OC
  const [creating, setCreating] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poLocationId, setPoLocationId] = useState(
    bootstrap.locations.find((l) => l.is_default)?.id ??
      bootstrap.locations[0]?.id ??
      ""
  );
  const [poNumber, setPoNumber] = useState("");
  const [poStatus, setPoStatus] = useState<"draft" | "sent">("sent");
  const [poExpectedDate, setPoExpectedDate] = useState("");
  const [poTaxAmount, setPoTaxAmount] = useState("0");
  const [poNotes, setPoNotes] = useState("");
  const [draftLines, setDraftLines] = useState<DraftPoLine[]>([]);
  const [variantQuery, setVariantQuery] = useState("");
  const [variantResults, setVariantResults] = useState<
    {
      variant_id: string;
      sku: string;
      product_name: string;
      variant_option: string;
      cost: number | null;
      price: number;
    }[]
  >([]);
  const [searchingVariants, setSearchingVariants] = useState(false);
  const [savingPo, setSavingPo] = useState(false);

  // Detalle OC y recepción
  const [selectedPo, setSelectedPo] = useState<PurchaseOrderDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showReceivePanel, setShowReceivePanel] = useState(false);
  const [recLocationId, setRecLocationId] = useState(
    bootstrap.locations.find((l) => l.is_default)?.id ??
      bootstrap.locations[0]?.id ??
      ""
  );
  const [recDocType, setRecDocType] = useState<
    "factura" | "guia" | "boleta" | "otro"
  >("factura");
  const [recDocNumber, setRecDocNumber] = useState("");
  const [recNotes, setRecNotes] = useState("");
  const [recLines, setRecLines] = useState<ReceiveLineDraft[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadedAttachment, setUploadedAttachment] = useState<{
    storage_path: string;
    file_name: string;
    mime_type: string;
    file_size: number;
  } | null>(null);
  const [submittingReceive, setSubmittingReceive] = useState(false);

  const canManage = bootstrap.currentUser.permissions.canManagePurchasing;
  const currency = bootstrap.store.currency || "CLP";

  const loadOrdersAndSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (supplierFilter !== "ALL") params.set("supplierId", supplierFilter);

      const [poRes, supRes] = await Promise.all([
        jumpsellerFetch<{
          orders: PurchaseOrderSummary[];
          summary: {
            total: number;
            pending: number;
            partial: number;
            received: number;
            total_amount: number;
          };
        }>(moduleId, `/api/jumpseller/purchases?${params.toString()}`),
        jumpsellerFetch<{ suppliers: SupplierItem[] }>(
          moduleId,
          "/api/jumpseller/suppliers"
        ),
      ]);

      setOrders(poRes.orders);
      setSummary(poRes.summary);
      setSuppliers(supRes.suppliers);
      if (!poSupplierId && supRes.suppliers.length > 0) {
        setPoSupplierId(supRes.suppliers[0].id);
      }
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudieron cargar las órdenes de compra."
      );
    } finally {
      setLoading(false);
    }
  }, [moduleId, search, statusFilter, supplierFilter, poSupplierId, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOrdersAndSuppliers();
    }, 150);
    return () => clearTimeout(t);
  }, [loadOrdersAndSuppliers]);

  // Buscador de variantes para nueva OC
  useEffect(() => {
    if (!creating) return;
    const q = variantQuery.trim();
    if (q.length < 2) {
      setVariantResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearchingVariants(true);
      try {
        const res = await jumpsellerFetch<{
          products: JumpsellerProductWithVariants[];
        }>(
          moduleId,
          `/api/jumpseller/products?search=${encodeURIComponent(q)}`
        );
        const flat: typeof variantResults = [];
        for (const p of res.products.slice(0, 12)) {
          for (const v of p.variants) {
            flat.push({
              variant_id: v.id,
              sku: v.sku || p.sku || "",
              product_name: p.name,
              variant_option: v.option_summary,
              cost: v.cost,
              price: v.price,
            });
          }
        }
        setVariantResults(flat.slice(0, 20));
      } catch {
        setVariantResults([]);
      } finally {
        setSearchingVariants(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [creating, variantQuery, moduleId]);

  const openPoDetail = useCallback(
    async (poId: string) => {
      setLoadingDetail(true);
      try {
        const res = await jumpsellerFetch<{ order: PurchaseOrderDetail }>(
          moduleId,
          `/api/jumpseller/purchases/${poId}`
        );
        setSelectedPo(res.order);
        setRecLocationId(res.order.location_id);
        setShowReceivePanel(false);
      } catch (err) {
        onNotify(
          "error",
          err instanceof Error
            ? err.message
            : "No se pudo abrir la orden de compra."
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [moduleId, onNotify]
  );

  function addDraftLine(v: (typeof variantResults)[number]) {
    if (draftLines.some((l) => l.variant_id === v.variant_id)) {
      onNotify("error", "Esta variante ya está agregada en la orden.");
      return;
    }
    setDraftLines((prev) => [
      ...prev,
      {
        variant_id: v.variant_id,
        sku: v.sku,
        product_name: v.product_name,
        variant_option: v.variant_option,
        ordered_qty: "10",
        unit_cost: String(v.cost ?? v.price ?? 0),
      },
    ]);
    setVariantQuery("");
    setVariantResults([]);
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    if (!poSupplierId) {
      onNotify("error", "Selecciona o registra primero un proveedor.");
      return;
    }
    if (draftLines.length === 0) {
      onNotify("error", "Agrega al menos un producto a la orden de compra.");
      return;
    }
    setSavingPo(true);
    try {
      await jumpsellerFetch(moduleId, "/api/jumpseller/purchases", {
        method: "POST",
        body: JSON.stringify({
          supplier_id: poSupplierId,
          location_id: poLocationId,
          po_number: poNumber.trim(),
          status: poStatus,
          expected_date: poExpectedDate || null,
          tax_amount: Number(poTaxAmount) || 0,
          notes: poNotes.trim(),
          items: draftLines.map((l) => ({
            variant_id: l.variant_id,
            ordered_qty: Number(l.ordered_qty) || 1,
            unit_cost: Number(l.unit_cost) || 0,
          })),
        }),
      });
      onNotify("success", "Orden de compra creada correctamente.");
      setCreating(false);
      setPoNumber("");
      setPoExpectedDate("");
      setPoTaxAmount("0");
      setPoNotes("");
      setDraftLines([]);
      await Promise.all([loadOrdersAndSuppliers(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo crear la orden de compra."
      );
    } finally {
      setSavingPo(false);
    }
  }

  function startReceiving() {
    if (!selectedPo) return;
    const pending = selectedPo.items
      .filter((it) => it.pending_qty > 0)
      .map((it) => ({
        purchase_order_item_id: it.id,
        sku: it.sku,
        product_name: it.product_name,
        variant_option: it.variant_option,
        pending_qty: it.pending_qty,
        received_qty: String(it.pending_qty),
        unit_cost: String(it.unit_cost),
        lot_code: "",
        manufactured_date: "",
        expiration_date: "",
      }));
    setRecLines(pending);
    setRecDocType("factura");
    setRecDocNumber("");
    setRecNotes("");
    setUploadedAttachment(null);
    setShowReceivePanel(true);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/jumpseller/purchases/upload", {
        method: "POST",
        headers: { "x-module-id": moduleId },
        body: fd,
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        storage_path?: string;
        file_name?: string;
        mime_type?: string;
        file_size?: number;
      };
      if (!res.ok || !json.storage_path) {
        throw new Error(json.error || "Error al subir el documento.");
      }
      setUploadedAttachment({
        storage_path: json.storage_path,
        file_name: json.file_name || file.name,
        mime_type: json.mime_type || file.type,
        file_size: json.file_size || file.size,
      });
      onNotify("success", `Documento "${json.file_name}" adjuntado.`);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo adjuntar el archivo."
      );
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  }

  async function handleOpenAttachment(storagePath: string) {
    try {
      const res = await jumpsellerFetch<{ url: string }>(
        moduleId,
        `/api/jumpseller/purchases/upload?path=${encodeURIComponent(storagePath)}`
      );
      window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo abrir el documento adjunto."
      );
    }
  }

  async function handleSubmitReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPo) return;
    const validItems = recLines
      .map((l) => ({
        purchase_order_item_id: l.purchase_order_item_id,
        received_qty: Number(l.received_qty) || 0,
        unit_cost: Number(l.unit_cost) || 0,
        lot_code: l.lot_code.trim(),
        manufactured_date: l.manufactured_date,
        expiration_date: l.expiration_date,
      }))
      .filter((i) => i.received_qty > 0);

    if (validItems.length === 0) {
      onNotify("error", "Indica al menos una cantidad mayor a 0 para recibir.");
      return;
    }

    setSubmittingReceive(true);
    try {
      const res = await jumpsellerFetch<{
        ok: boolean;
        result?: {
          receipt_number?: string;
          total_received_units?: number;
          lots_created?: number;
        };
      }>(moduleId, `/api/jumpseller/purchases/${selectedPo.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          location_id: recLocationId,
          document_type: recDocType,
          document_number: recDocNumber.trim(),
          document_storage_path: uploadedAttachment?.storage_path ?? "",
          document_file_name: uploadedAttachment?.file_name ?? "",
          document_mime_type: uploadedAttachment?.mime_type ?? "",
          document_file_size: uploadedAttachment?.file_size ?? 0,
          notes: recNotes.trim(),
          items: validItems,
        }),
      });

      onNotify(
        "success",
        `Recepción ${res.result?.receipt_number ?? ""} confirmada: ${formatQty(
          res.result?.total_received_units ?? 0
        )} unid. ingresadas a inventario y ${res.result?.lots_created ?? 0} lote(s) generados en Kardex.`
      );
      setShowReceivePanel(false);
      setUploadedAttachment(null);
      await Promise.all([
        openPoDetail(selectedPo.id),
        loadOrdersAndSuppliers(),
        onRefreshBootstrap(),
      ]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo confirmar la recepción."
      );
    } finally {
      setSubmittingReceive(false);
    }
  }

  async function handleUpdateStatus(status: "sent" | "canceled") {
    if (!selectedPo) return;
    if (
      status === "canceled" &&
      !window.confirm(`¿Anular la orden de compra ${selectedPo.po_number}?`)
    ) {
      return;
    }
    try {
      await jumpsellerFetch(moduleId, `/api/jumpseller/purchases/${selectedPo.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      onNotify("success", `Estado de OC actualizado a ${PURCHASE_STATUS_LABELS[status]}.`);
      await Promise.all([
        openPoDetail(selectedPo.id),
        loadOrdersAndSuppliers(),
        onRefreshBootstrap(),
      ]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo actualizar la orden."
      );
    }
  }

  // ============================================================================
  // SUB-PESTAÑA FACTURAS Y CONTROL DE PAGOS
  // ============================================================================
  const subTabBar = (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-2">
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => {
            setSubTab("orders");
            setSelectedPo(null);
            setCreating(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            subTab === "orders"
              ? "bg-[#0D1B2A] text-white shadow-sm"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <ShoppingCart className="h-3.5 w-3.5" />
          Órdenes de Compra ({summary.total})
        </button>
        <button
          type="button"
          onClick={() => {
            setSubTab("invoices");
            setSelectedPo(null);
            setCreating(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            subTab === "invoices"
              ? "bg-[#159F91] text-white shadow-sm"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <Receipt className="h-3.5 w-3.5" />
          Facturas, Lotes y Control de Pagos
          {bootstrap.kpis.overdue_invoices_count > 0 && (
            <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
              {bootstrap.kpis.overdue_invoices_count} venc.
            </span>
          )}
        </button>
      </div>
    </div>
  );

  if (subTab === "invoices") {
    return (
      <div className="space-y-4">
        {subTabBar}
        <FacturasView
          moduleId={moduleId}
          bootstrap={bootstrap}
          onRefreshBootstrap={onRefreshBootstrap}
          onNotify={onNotify}
        />
      </div>
    );
  }

  // ============================================================================
  // VISTA DETALLADA DE ORDEN DE COMPRA + RECEPCIÓN CON LOTES Y ADJUNTOS
  // ============================================================================
  if (selectedPo) {
    const canReceive =
      canManage &&
      selectedPo.status !== "received" &&
      selectedPo.status !== "canceled" &&
      selectedPo.items.some((i) => i.pending_qty > 0);

    return (
      <div className="space-y-4">
        {subTabBar}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedPo(null)}
              className="h-8 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver a compras
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#0D1B2A]">
                  Orden de Compra {selectedPo.po_number}
                </h3>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${poBadgeClass(selectedPo.status)}`}
                >
                  {PURCHASE_STATUS_LABELS[selectedPo.status]}
                </Badge>
              </div>
              <p className="text-xs text-slate-500">
                Proveedor: <strong>{selectedPo.supplier_name}</strong> · Bodega:{" "}
                <strong>{selectedPo.location_name}</strong> · Emisión:{" "}
                {selectedPo.order_date}
                {selectedPo.expected_date
                  ? ` · Estimada: ${selectedPo.expected_date}`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage && selectedPo.status === "draft" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleUpdateStatus("sent")}
                className="h-8 text-xs"
              >
                Marcar como enviada
              </Button>
            )}
            {canReceive && (
              <Button
                type="button"
                size="sm"
                onClick={startReceiving}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                Registrar recepción (parcial/completa)
              </Button>
            )}
            {canManage &&
              (selectedPo.status === "draft" || selectedPo.status === "sent") && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleUpdateStatus("canceled")}
                  className="h-8 border-red-200 text-xs text-red-600 hover:bg-red-50"
                >
                  Anular OC
                </Button>
              )}
          </div>
        </div>

        {/* Panel de Recepción de Mercadería con Lotes y Documento Adjunto */}
        {showReceivePanel && (
          <Card className="border-[#159F91] bg-white shadow-sm">
            <CardHeader className="py-3 border-b border-slate-100 flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
                <PackagePlus className="h-4 w-4 text-[#159F91]" />
                Recepción de Mercadería · Genera Ingreso, Lotes y Kardex Automático
              </CardTitle>
              <button
                type="button"
                onClick={() => setShowReceivePanel(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="pt-4">
              <form onSubmit={handleSubmitReceive} className="space-y-4 text-xs">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label className="text-xs">Bodega de ingreso *</Label>
                    <select
                      value={recLocationId}
                      onChange={(e) => setRecLocationId(e.target.value)}
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                    >
                      {bootstrap.locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Tipo de documento</Label>
                    <select
                      value={recDocType}
                      onChange={(e) =>
                        setRecDocType(
                          e.target.value as "factura" | "guia" | "boleta" | "otro"
                        )
                      }
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                    >
                      <option value="factura">Factura</option>
                      <option value="guia">Guía de despacho</option>
                      <option value="boleta">Boleta</option>
                      <option value="otro">Otro documento</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">N° Factura / Guía</Label>
                    <Input
                      value={recDocNumber}
                      onChange={(e) => setRecDocNumber(e.target.value)}
                      placeholder="Ej. FAC-001482"
                      className="h-9 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">
                      Adjuntar factura / guía (PDF, PNG, JPG)
                    </Label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                        {uploadingFile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5 text-[#159F91]" />
                        )}
                        {uploadedAttachment
                          ? uploadedAttachment.file_name.slice(0, 22)
                          : "Subir archivo"}
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp"
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                      </label>
                      {uploadedAttachment && (
                        <button
                          type="button"
                          onClick={() => setUploadedAttachment(null)}
                          className="text-red-500 hover:text-red-700"
                          title="Quitar adjunto"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Detalle por ítem + lote + fechas */}
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Producto / SKU</th>
                        <th className="px-2 py-2 text-right">Pend.</th>
                        <th className="px-2 py-2 text-right">Recibir ahora *</th>
                        <th className="px-2 py-2 text-right">Costo U.</th>
                        <th className="px-2 py-2">Código de Lote</th>
                        <th className="px-2 py-2">Fabricación</th>
                        <th className="px-3 py-2">Vencimiento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recLines.map((line, idx) => (
                        <tr key={line.purchase_order_item_id}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-[#0D1B2A]">
                              {line.product_name}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {line.sku || line.variant_option}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-slate-600">
                            {formatQty(line.pending_qty)}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <Input
                              type="number"
                              min={0}
                              max={line.pending_qty}
                              step="any"
                              value={line.received_qty}
                              onChange={(e) =>
                                setRecLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, received_qty: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="ml-auto h-8 w-24 text-right font-mono text-xs"
                            />
                          </td>
                          <td className="px-2 py-2 text-right">
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={line.unit_cost}
                              onChange={(e) =>
                                setRecLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, unit_cost: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="ml-auto h-8 w-24 text-right font-mono text-xs"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <Input
                              placeholder="Auto si vacío"
                              value={line.lot_code}
                              onChange={(e) =>
                                setRecLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, lot_code: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="h-8 w-32 font-mono text-xs"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <Input
                              type="date"
                              value={line.manufactured_date}
                              onChange={(e) =>
                                setRecLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, manufactured_date: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="h-8 w-36 text-xs"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <Input
                              type="date"
                              value={line.expiration_date}
                              onChange={(e) =>
                                setRecLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, expiration_date: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="h-8 w-36 text-xs"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Input
                    value={recNotes}
                    onChange={(e) => setRecNotes(e.target.value)}
                    placeholder="Observaciones de recepción (estado bultos, diferencias, etc.)"
                    className="h-9 flex-1 min-w-[240px] text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowReceivePanel(false)}
                      className="h-9 text-xs"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={submittingReceive}
                      className="h-9 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                    >
                      {submittingReceive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Confirmar recepción e ingresar stock
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Líneas de la OC */}
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Productos Solicitados ({selectedPo.items.length})
            </CardTitle>
            <span className="font-mono text-xs font-bold text-[#0D1B2A]">
              Total OC: {formatMoney(selectedPo.total_amount, selectedPo.currency)}
            </span>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Producto / Variante</th>
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5 text-right">Solicitado</th>
                  <th className="px-3 py-2.5 text-right text-emerald-700">
                    Recibido
                  </th>
                  <th className="px-3 py-2.5 text-right text-amber-700">
                    Pendiente
                  </th>
                  <th className="px-3 py-2.5 text-right">Costo Unit.</th>
                  <th className="px-4 py-2.5 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedPo.items.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#0D1B2A]">
                        {it.product_name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {it.variant_option}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">
                      {it.sku || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold">
                      {formatQty(it.ordered_qty)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                      {formatQty(it.received_qty)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                      {formatQty(it.pending_qty)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatMoney(it.unit_cost, selectedPo.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatMoney(it.line_total, selectedPo.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Historial de Recepciones y Lotes Generados */}
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Recepciones Registradas y Documentos Adjuntos ({selectedPo.receipts.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            {selectedPo.receipts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Aún no se han registrado recepciones para esta orden de compra.
              </p>
            ) : (
              selectedPo.receipts.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-[#0D1B2A]">
                        {rec.receipt_number}
                      </span>{" "}
                      ·{" "}
                      <span className="uppercase font-semibold text-[#0F7E73]">
                        {rec.document_type}
                      </span>{" "}
                      {rec.document_number || "S/N"} · Bodega:{" "}
                      <strong>{rec.location_name}</strong> ·{" "}
                      <span className="text-slate-500">
                        {formatDateTime(rec.received_at)}
                      </span>
                    </div>
                    {rec.document_storage_path && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void handleOpenAttachment(rec.document_storage_path)
                        }
                        className="h-7 text-[11px]"
                      >
                        <Paperclip className="h-3 w-3 text-[#159F91]" />
                        {rec.document_file_name || "Ver documento"}
                      </Button>
                    )}
                  </div>
                  <div className="overflow-x-auto rounded border border-slate-200 bg-white">
                    <table className="w-full min-w-[600px] text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-1.5">Producto / SKU</th>
                          <th className="px-3 py-1.5">Lote generado</th>
                          <th className="px-3 py-1.5">Vencimiento</th>
                          <th className="px-3 py-1.5 text-right">Cantidad</th>
                          <th className="px-3 py-1.5 text-right">Costo U.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rec.items.map((ri) => (
                          <tr key={ri.id}>
                            <td className="px-3 py-1.5 font-medium text-[#0D1B2A]">
                              {ri.product_name}{" "}
                              <span className="font-mono text-slate-500">
                                ({ri.sku || "—"})
                              </span>
                            </td>
                            <td className="px-3 py-1.5 font-mono font-bold text-[#0F7E73]">
                              {ri.lot_code || "Sin lote"}
                            </td>
                            <td className="px-3 py-1.5 font-mono">
                              {ri.expiration_date ?? "Sin venc."}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono font-bold">
                              +{formatQty(ri.received_qty)}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono">
                              {formatMoney(ri.unit_cost, selectedPo.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ============================================================================
  // VISTA CREACIÓN DE NUEVA ORDEN DE COMPRA
  // ============================================================================
  if (creating) {
    const draftSubtotal = draftLines.reduce(
      (s, l) => s + (Number(l.ordered_qty) || 0) * (Number(l.unit_cost) || 0),
      0
    );
    const draftTotal = draftSubtotal + (Number(poTaxAmount) || 0);

    return (
      <div className="space-y-4">
      {subTabBar}
      <Card className="border-slate-200/90 bg-white">
        <CardHeader className="py-3 border-b border-slate-100 flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
            <FileText className="h-4 w-4 text-[#159F91]" />
            Nueva Orden de Compra Interna
          </CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setCreating(false)}
            className="h-8 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver
          </Button>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={handleCreatePo} className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Proveedor *</Label>
                <select
                  required
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="">Selecciona proveedor...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.tax_id ? `(${s.tax_id})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bodega destino *</Label>
                <select
                  required
                  value={poLocationId}
                  onChange={(e) => setPoLocationId(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {bootstrap.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Estado inicial</Label>
                <select
                  value={poStatus}
                  onChange={(e) =>
                    setPoStatus(e.target.value as "draft" | "sent")
                  }
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="sent">Enviada (pendiente recepción)</option>
                  <option value="draft">Borrador</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">N° Orden (auto si vacío)</Label>
                <Input
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="OC-2026-001"
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fecha estimada recepción</Label>
                <Input
                  type="date"
                  value={poExpectedDate}
                  onChange={(e) => setPoExpectedDate(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Impuestos / IVA ({currency})</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={poTaxAmount}
                  onChange={(e) => setPoTaxAmount(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Notas</Label>
                <Input
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Referencia interna..."
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Buscador para añadir SKUs */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <Label className="text-xs font-semibold text-[#0D1B2A]">
                Agregar productos / variantes del catálogo Jumpseller
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={variantQuery}
                  onChange={(e) => setVariantQuery(e.target.value)}
                  placeholder="Escribe al menos 2 caracteres (nombre o SKU)..."
                  className="h-9 bg-white pl-8 text-xs"
                />
              </div>
              {searchingVariants && (
                <p className="text-[11px] text-slate-500">Buscando variantes...</p>
              )}
              {variantResults.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white divide-y divide-slate-100">
                  {variantResults.map((v) => (
                    <button
                      key={v.variant_id}
                      type="button"
                      onClick={() => addDraftLine(v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#EBF7F5]"
                    >
                      <span>
                        <strong className="text-[#0D1B2A]">
                          {v.product_name}
                        </strong>{" "}
                        · {v.variant_option}{" "}
                        <span className="font-mono text-slate-500">
                          ({v.sku || "Sin SKU"})
                        </span>
                      </span>
                      <span className="font-mono text-[#0F7E73]">
                        + Agregar
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Líneas agregadas */}
            {draftLines.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Producto / Variante</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2 text-right">Cantidad *</th>
                      <th className="px-3 py-2 text-right">Costo Unit. *</th>
                      <th className="px-3 py-2 text-right">Subtotal</th>
                      <th className="px-3 py-2 text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftLines.map((line, idx) => (
                      <tr key={line.variant_id}>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-[#0D1B2A]">
                            {line.product_name}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {line.variant_option}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600">
                          {line.sku || "—"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0.01}
                            step="any"
                            value={line.ordered_qty}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, ordered_qty: e.target.value }
                                    : l
                                )
                              )
                            }
                            className="ml-auto h-8 w-24 text-right font-mono text-xs"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={line.unit_cost}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, unit_cost: e.target.value }
                                    : l
                                )
                              )
                            }
                            className="ml-auto h-8 w-28 text-right font-mono text-xs"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">
                          {formatMoney(
                            (Number(line.ordered_qty) || 0) *
                              (Number(line.unit_cost) || 0),
                            currency
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftLines((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="rounded p-1 text-red-500 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="text-xs text-slate-600">
                Subtotal:{" "}
                <strong className="font-mono">
                  {formatMoney(draftSubtotal, currency)}
                </strong>{" "}
                · Total OC:{" "}
                <strong className="font-mono text-sm text-[#0D1B2A]">
                  {formatMoney(draftTotal, currency)}
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCreating(false)}
                  className="h-9 text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingPo || draftLines.length === 0}
                  className="h-9 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                >
                  {savingPo ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Emitir orden de compra
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>
      </div>
    );
  }

  // ============================================================================
  // LISTADO PRINCIPAL DE ÓRDENES DE COMPRA
  // ============================================================================
  return (
    <div className="space-y-4">
      {subTabBar}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Órdenes de compra</p>
            <p className="mt-1 text-2xl font-bold text-[#0D1B2A]">
              {formatQty(summary.total)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-amber-200/80 bg-amber-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-amber-800">
              Pendientes recepción
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {formatQty(summary.pending)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-sky-200/80 bg-sky-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-sky-800">
              Recepción parcial
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-900">
              {formatQty(summary.partial)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-emerald-200/80 bg-emerald-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-emerald-800">
              Recibidas completas
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-900">
              {formatQty(summary.received)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Monto acumulado</p>
            <p className="mt-1 text-lg font-bold text-[#0D1B2A]">
              {formatMoney(summary.total_amount, currency)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros + Crear OC */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Buscar N° OC, proveedor o SKU..."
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
            <option value="ALL">Todos los estados</option>
            <option value="draft">Borrador</option>
            <option value="sent">Enviada</option>
            <option value="partial">Recepción parcial</option>
            <option value="received">Recibida completa</option>
            <option value="canceled">Anulada</option>
          </select>

          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">Todos los proveedores</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {canManage && (
          <Button
            type="button"
            size="sm"
            onClick={() => setCreating(true)}
            className="h-9 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
          >
            <Plus className="h-3.5 w-3.5" />
            Nueva Orden de Compra
          </Button>
        )}
      </div>

      {/* Tabla de Órdenes de Compra */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading || loadingDetail ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              {loadingDetail
                ? "Cargando orden de compra y recepciones..."
                : "Cargando órdenes de compra..."}
            </div>
          ) : orders.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <ShoppingCart className="mx-auto h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No hay órdenes de compra registradas
              </p>
              <p className="text-xs text-slate-500">
                Crea tu primera orden de compra para recepcionar mercadería y
                generar lotes automáticamente.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">N° OC</th>
                  <th className="px-3 py-2.5">Fecha / Est.</th>
                  <th className="px-3 py-2.5">Proveedor</th>
                  <th className="px-3 py-2.5">Bodega</th>
                  <th className="px-3 py-2.5 text-right">Avance (Rec/Sol)</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-4 py-2.5 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((po) => (
                  <tr
                    key={po.id}
                    onClick={() => void openPoDetail(po.id)}
                    className="cursor-pointer hover:bg-slate-50/80"
                  >
                    <td className="px-4 py-2.5 font-mono font-bold text-[#0D1B2A]">
                      {po.po_number}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                      <div>{po.order_date}</div>
                      {po.expected_date && (
                        <div className="text-[10px]">Est: {po.expected_date}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[#0D1B2A]">
                      {po.supplier_name}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {po.location_name}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      <strong className="text-emerald-700">
                        {formatQty(po.received_units)}
                      </strong>{" "}
                      / {formatQty(po.ordered_units)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0D1B2A]">
                      {formatMoney(po.total_amount, po.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${poBadgeClass(po.status)}`}
                      >
                        {PURCHASE_STATUS_LABELS[po.status]}
                      </Badge>
                    </td>
                    <td
                      className="px-4 py-2.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void openPoDetail(po.id)}
                        className="h-7 px-2.5 text-[11px]"
                      >
                        <Eye className="h-3 w-3 text-[#159F91]" />
                        Abrir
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
