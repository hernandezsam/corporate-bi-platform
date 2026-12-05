"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Eye,
  Loader2,
  Paperclip,
  Plus,
  Receipt,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  INVOICE_STATUS_LABELS,
  type JumpsellerBootstrapData,
  type JumpsellerProductWithVariants,
  type PurchaseOrderSummary,
  type SupplierInvoiceDetail,
  type SupplierInvoicePaymentStatus,
  type SupplierInvoiceSummary,
  type SupplierItem,
} from "@/types/jumpseller";
import {
  formatMoney,
  formatQty,
  jumpsellerFetch,
} from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

interface FacturasViewProps {
  moduleId: string;
  bootstrap: JumpsellerBootstrapData;
  onRefreshBootstrap: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

interface DraftInvoiceLine {
  variant_id: string;
  sku: string;
  product_name: string;
  variant_option: string;
  quantity: string;
  unit_cost: string;
  lot_code: string;
  manufactured_date: string;
  expiration_date: string;
}

function addDays(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function invoiceBadgeClass(status: SupplierInvoicePaymentStatus): string {
  switch (status) {
    case "paid":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "overdue":
      return "border-red-200 bg-red-50 text-red-700";
    case "partial":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "canceled":
      return "border-slate-200 bg-slate-100 text-slate-500";
    default:
      return "border-amber-200 bg-amber-50 text-amber-800";
  }
}

export function FacturasView({
  moduleId,
  bootstrap,
  onRefreshBootstrap,
  onNotify,
}: FacturasViewProps) {
  const [invoices, setInvoices] = useState<SupplierInvoiceSummary[]>([]);
  const [summary, setSummary] = useState({
    total_count: 0,
    overdue_count: 0,
    due_soon_count: 0,
    pending_count: 0,
    paid_count: 0,
    total_balance_due: 0,
    overdue_balance_due: 0,
  });
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderSummary[]>(
    []
  );
  const [loading, setLoading] = useState(true);

  // Filtros
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [supplierFilter, setSupplierFilter] = useState("ALL");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");

  // Creación de nueva factura con lotes
  const [creating, setCreating] = useState(false);
  const todayIso = new Date().toISOString().slice(0, 10);
  const [invSupplierId, setInvSupplierId] = useState("");
  const [invLocationId, setInvLocationId] = useState(
    bootstrap.locations.find((l) => l.is_default)?.id ??
      bootstrap.locations[0]?.id ??
      ""
  );
  const [invPoId, setInvPoId] = useState("");
  const [invType, setInvType] = useState<
    "factura" | "factura_exenta" | "boleta" | "nota_debito" | "otro"
  >("factura");
  const [invNumber, setInvNumber] = useState("");
  const [invIssueDate, setInvIssueDate] = useState(todayIso);
  const [invDueDate, setInvDueDate] = useState(addDays(todayIso, 30));
  const [invTaxAmount, setInvTaxAmount] = useState("0");
  const [invIngestStock, setInvIngestStock] = useState(true);
  const [invInitialPaid, setInvInitialPaid] = useState("0");
  const [invInitialMethod, setInvInitialMethod] = useState<
    "transferencia" | "efectivo" | "cheque" | "tarjeta" | "compensacion" | "otro"
  >("transferencia");
  const [invInitialRef, setInvInitialRef] = useState("");
  const [invNotes, setInvNotes] = useState("");
  const [draftLines, setDraftLines] = useState<DraftInvoiceLine[]>([]);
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
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadedAttachment, setUploadedAttachment] = useState<{
    storage_path: string;
    file_name: string;
    mime_type: string;
    file_size: number;
  } | null>(null);
  const [savingInvoice, setSavingInvoice] = useState(false);

  // Detalle de factura + pago
  const [selectedInv, setSelectedInv] = useState<SupplierInvoiceDetail | null>(
    null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showPayForm, setShowPayForm] = useState(false);
  const [payDate, setPayDate] = useState(todayIso);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<
    "transferencia" | "efectivo" | "cheque" | "tarjeta" | "compensacion" | "otro"
  >("transferencia");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);

  const canManage = bootstrap.currentUser.permissions.canManagePurchasing;
  const currency = bootstrap.store.currency || "CLP";

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (supplierFilter !== "ALL") params.set("supplierId", supplierFilter);
      if (dueFrom) params.set("dueFrom", dueFrom);
      if (dueTo) params.set("dueTo", dueTo);

      const [invRes, supRes, poRes] = await Promise.all([
        jumpsellerFetch<{
          invoices: SupplierInvoiceSummary[];
          summary: typeof summary;
        }>(moduleId, `/api/jumpseller/invoices?${params.toString()}`),
        jumpsellerFetch<{ suppliers: SupplierItem[] }>(
          moduleId,
          "/api/jumpseller/suppliers"
        ),
        jumpsellerFetch<{ orders: PurchaseOrderSummary[] }>(
          moduleId,
          "/api/jumpseller/purchases"
        ),
      ]);

      setInvoices(invRes.invoices);
      setSummary(invRes.summary);
      setSuppliers(supRes.suppliers);
      setPurchaseOrders(poRes.orders);
      if (!invSupplierId && supRes.suppliers.length > 0) {
        setInvSupplierId(supRes.suppliers[0].id);
      }
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudieron cargar las facturas de proveedores."
      );
    } finally {
      setLoading(false);
    }
  }, [
    moduleId,
    search,
    statusFilter,
    supplierFilter,
    dueFrom,
    dueTo,
    invSupplierId,
    onNotify,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 160);
    return () => clearTimeout(t);
  }, [loadData]);

  // Buscador de variantes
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

  const openInvoiceDetail = useCallback(
    async (invoiceId: string) => {
      setLoadingDetail(true);
      try {
        const res = await jumpsellerFetch<{ invoice: SupplierInvoiceDetail }>(
          moduleId,
          `/api/jumpseller/invoices/${invoiceId}`
        );
        setSelectedInv(res.invoice);
        setPayAmount(String(res.invoice.balance_due));
        setShowPayForm(false);
      } catch (err) {
        onNotify(
          "error",
          err instanceof Error
            ? err.message
            : "No se pudo cargar el detalle de la factura."
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [moduleId, onNotify]
  );

  function addDraftLine(v: (typeof variantResults)[number]) {
    setDraftLines((prev) => [
      ...prev,
      {
        variant_id: v.variant_id,
        sku: v.sku,
        product_name: v.product_name,
        variant_option: v.variant_option,
        quantity: "10",
        unit_cost: String(v.cost ?? v.price ?? 0),
        lot_code: "",
        manufactured_date: "",
        expiration_date: "",
      },
    ]);
    setVariantQuery("");
    setVariantResults([]);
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
      onNotify("success", `Factura "${json.file_name}" adjuntada.`);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo adjuntar la factura."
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

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!invSupplierId) {
      onNotify("error", "Selecciona o registra primero un proveedor.");
      return;
    }
    if (draftLines.length === 0) {
      onNotify("error", "Agrega al menos un producto a la factura.");
      return;
    }

    setSavingInvoice(true);
    try {
      const res = await jumpsellerFetch<{
        ok: boolean;
        result?: {
          invoice_number?: string;
          lots_created?: number;
        };
      }>(moduleId, "/api/jumpseller/invoices", {
        method: "POST",
        body: JSON.stringify({
          supplier_id: invSupplierId,
          location_id: invLocationId,
          purchase_order_id: invPoId || null,
          invoice_type: invType,
          invoice_number: invNumber.trim(),
          issue_date: invIssueDate,
          due_date: invDueDate,
          tax_amount: Number(invTaxAmount) || 0,
          ingest_inventory: invIngestStock,
          initial_paid_amount: Number(invInitialPaid) || 0,
          initial_payment_method: invInitialMethod,
          initial_payment_ref: invInitialRef.trim(),
          document_storage_path: uploadedAttachment?.storage_path ?? "",
          document_file_name: uploadedAttachment?.file_name ?? "",
          document_mime_type: uploadedAttachment?.mime_type ?? "",
          document_file_size: uploadedAttachment?.file_size ?? 0,
          notes: invNotes.trim(),
          items: draftLines.map((l) => ({
            variant_id: l.variant_id,
            quantity: Number(l.quantity) || 1,
            unit_cost: Number(l.unit_cost) || 0,
            lot_code: l.lot_code.trim(),
            manufactured_date: l.manufactured_date,
            expiration_date: l.expiration_date,
          })),
        }),
      });

      const lotsMsg = invIngestStock
        ? ` Stock ingresado y ${res.result?.lots_created ?? 0} lote(s) creados en Kardex.`
        : "";
      onNotify(
        "success",
        `Factura ${res.result?.invoice_number ?? invNumber} registrada.${lotsMsg}`
      );
      setCreating(false);
      setInvNumber("");
      setInvPoId("");
      setInvTaxAmount("0");
      setInvInitialPaid("0");
      setInvInitialRef("");
      setInvNotes("");
      setDraftLines([]);
      setUploadedAttachment(null);
      await Promise.all([loadData(), onRefreshBootstrap()]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo registrar la factura."
      );
    } finally {
      setSavingInvoice(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedInv) return;
    setSavingPayment(true);
    try {
      const res = await jumpsellerFetch<{
        ok: boolean;
        result?: { balance_due?: number; payment_status?: string };
      }>(moduleId, `/api/jumpseller/invoices/${selectedInv.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          payment_date: payDate,
          amount: Number(payAmount) || 0,
          payment_method: payMethod,
          reference_number: payRef.trim(),
          notes: payNotes.trim(),
        }),
      });

      onNotify(
        "success",
        res.result?.payment_status === "paid"
          ? `Factura ${selectedInv.invoice_number} marcada como PAGADA en su totalidad.`
          : `Abono registrado. Saldo pendiente: ${formatMoney(
              res.result?.balance_due ?? 0,
              selectedInv.currency
            )}.`
      );
      setPayRef("");
      setPayNotes("");
      setShowPayForm(false);
      await Promise.all([
        openInvoiceDetail(selectedInv.id),
        loadData(),
        onRefreshBootstrap(),
      ]);
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo registrar el pago."
      );
    } finally {
      setSavingPayment(false);
    }
  }

  // ============================================================================
  // DETALLE DE FACTURA + CONTROL DE PAGOS + LOTES INGRESADOS
  // ============================================================================
  if (selectedInv) {
    const pctPaid =
      selectedInv.total_amount > 0
        ? Math.min(
            100,
            Math.round((selectedInv.paid_amount / selectedInv.total_amount) * 100)
          )
        : 100;
    const canPay =
      canManage &&
      selectedInv.effective_status !== "paid" &&
      selectedInv.effective_status !== "canceled";

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedInv(null)}
              className="h-8 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver a facturas
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#0D1B2A]">
                  {selectedInv.invoice_type.toUpperCase()} #{selectedInv.invoice_number}
                </h3>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${invoiceBadgeClass(
                    selectedInv.effective_status
                  )}`}
                >
                  {INVOICE_STATUS_LABELS[selectedInv.effective_status]}
                </Badge>
                {selectedInv.inventory_ingested && (
                  <Badge
                    variant="outline"
                    className="border-[#159F91]/40 bg-[#EBF7F5] text-[10px] text-[#0F7E73]"
                  >
                    Stock y lotes ingresados
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Proveedor: <strong>{selectedInv.supplier_name}</strong> · Emisión:{" "}
                <strong>{selectedInv.issue_date}</strong> · Vencimiento:{" "}
                <strong
                  className={
                    selectedInv.effective_status === "overdue"
                      ? "text-red-600"
                      : "text-[#0D1B2A]"
                  }
                >
                  {selectedInv.due_date}
                </strong>
                {selectedInv.po_number ? ` · OC: ${selectedInv.po_number}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedInv.document_storage_path && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void handleOpenAttachment(selectedInv.document_storage_path)
                }
                className="h-8 text-xs"
              >
                <Paperclip className="h-3.5 w-3.5 text-[#159F91]" />
                {selectedInv.document_file_name || "Ver factura"}
              </Button>
            )}
            {canPay && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setPayAmount(String(selectedInv.balance_due));
                  setShowPayForm((v) => !v);
                }}
                className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
              >
                <CreditCard className="h-3.5 w-3.5" />
                Registrar pago / abono
              </Button>
            )}
          </div>
        </div>

        {/* Barra de estado financiero y vencimiento */}
        <Card className="border-slate-200/90">
          <CardContent className="p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  Total:{" "}
                  <strong className="font-mono text-sm text-[#0D1B2A]">
                    {formatMoney(selectedInv.total_amount, selectedInv.currency)}
                  </strong>
                </span>
                <span>
                  Pagado:{" "}
                  <strong className="font-mono text-emerald-700">
                    {formatMoney(selectedInv.paid_amount, selectedInv.currency)}
                  </strong>
                </span>
                <span>
                  Saldo pendiente:{" "}
                  <strong className="font-mono text-red-700">
                    {formatMoney(selectedInv.balance_due, selectedInv.currency)}
                  </strong>
                </span>
              </div>
              <span className="font-semibold text-slate-600">
                {selectedInv.effective_status === "paid"
                  ? "Pagada 100%"
                  : selectedInv.days_to_due < 0
                    ? `Vencida hace ${Math.abs(selectedInv.days_to_due)} día(s)`
                    : selectedInv.days_to_due === 0
                      ? "Vence HOY"
                      : `Vence en ${selectedInv.days_to_due} día(s)`}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#159F91] transition-all"
                style={{ width: `${pctPaid}%` }}
              />
            </div>
          </CardContent>
        </Card>

        {/* Formulario Registrar Pago / Abono */}
        {showPayForm && canPay && (
          <Card className="border-[#159F91] bg-white shadow-sm">
            <CardHeader className="py-3 border-b border-slate-100">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
                <CreditCard className="h-4 w-4 text-[#159F91]" />
                Registrar Pago o Abono — Factura #{selectedInv.invoice_number}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label className="text-xs">Fecha de pago *</Label>
                    <Input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">
                      Monto a pagar ({selectedInv.currency}) *
                    </Label>
                    <Input
                      type="number"
                      required
                      min={0.01}
                      max={selectedInv.balance_due}
                      step="0.01"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="h-9 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Método de pago</Label>
                    <select
                      value={payMethod}
                      onChange={(e) =>
                        setPayMethod(e.target.value as typeof payMethod)
                      }
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                    >
                      <option value="transferencia">Transferencia bancaria</option>
                      <option value="cheque">Cheque</option>
                      <option value="efectivo">Efectivo</option>
                      <option value="tarjeta">Tarjeta</option>
                      <option value="compensacion">Compensación / Nota crédito</option>
                      <option value="otro">Otro</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">N° Comprobante / Operación</Label>
                    <Input
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder="Ej. TRF-99812"
                      className="h-9 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Input
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Observaciones del pago (banco, cuenta, etc.)"
                    className="h-9 flex-1 min-w-[220px] text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowPayForm(false)}
                      className="h-9 text-xs"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingPayment}
                      className="h-9 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                    >
                      {savingPayment ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Confirmar pago
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Ítems y Lotes ingresados */}
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Productos Facturados y Lotes Asociados ({selectedInv.items.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Producto / Variante</th>
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">Código Lote</th>
                  <th className="px-3 py-2.5">Fab. / Vencimiento</th>
                  <th className="px-3 py-2.5 text-right">Cantidad</th>
                  <th className="px-3 py-2.5 text-right">Costo U.</th>
                  <th className="px-4 py-2.5 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedInv.items.map((it) => (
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
                    <td className="px-3 py-2.5 font-mono font-bold text-[#0F7E73]">
                      {it.lot_code || "Sin lote"}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                      {it.manufactured_date ? `Fab: ${it.manufactured_date} · ` : ""}
                      {it.expiration_date ?? "Sin venc."}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold">
                      {formatQty(it.quantity)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatMoney(it.unit_cost, selectedInv.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatMoney(it.line_total, selectedInv.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Historial de Pagos */}
        <Card className="border-slate-200/90 overflow-hidden">
          <CardHeader className="py-3 border-b border-slate-100">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Historial de Pagos y Abonos ({selectedInv.payments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {selectedInv.payments.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                Aún no se han registrado pagos para esta factura.
              </p>
            ) : (
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2">Fecha Pago</th>
                    <th className="px-3 py-2">Método</th>
                    <th className="px-3 py-2">Comprobante</th>
                    <th className="px-3 py-2 text-right">Monto</th>
                    <th className="px-4 py-2">Notas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedInv.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2 font-mono text-slate-600">
                        {p.payment_date}
                      </td>
                      <td className="px-3 py-2 capitalize text-[#0D1B2A]">
                        {p.payment_method}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {p.reference_number || "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">
                        {formatMoney(p.amount, selectedInv.currency)}
                      </td>
                      <td className="px-4 py-2 text-slate-500">
                        {p.notes || "—"}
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
  // FORMULARIO: INGRESAR FACTURA DE PROVEEDOR + LOTES + VENCIMIENTO DE PAGO
  // ============================================================================
  if (creating) {
    const draftSubtotal = draftLines.reduce(
      (s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_cost) || 0),
      0
    );
    const draftTotal = draftSubtotal + (Number(invTaxAmount) || 0);

    return (
      <Card className="border-slate-200/90 bg-white">
        <CardHeader className="py-3 border-b border-slate-100 flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
            <Receipt className="h-4 w-4 text-[#159F91]" />
            Ingresar Factura de Proveedor (con Vencimiento de Pago y Lotes)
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
          <form onSubmit={handleCreateInvoice} className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Proveedor *</Label>
                <select
                  required
                  value={invSupplierId}
                  onChange={(e) => setInvSupplierId(e.target.value)}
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
                <Label className="text-xs">Tipo de documento</Label>
                <select
                  value={invType}
                  onChange={(e) => setInvType(e.target.value as typeof invType)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="factura">Factura afecta</option>
                  <option value="factura_exenta">Factura exenta</option>
                  <option value="boleta">Boleta</option>
                  <option value="nota_debito">Nota de débito</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">N° Factura *</Label>
                <Input
                  required
                  value={invNumber}
                  onChange={(e) => setInvNumber(e.target.value)}
                  placeholder="Ej. FAC-004512"
                  className="h-9 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label className="text-xs">Fecha emisión *</Label>
                <Input
                  type="date"
                  required
                  value={invIssueDate}
                  onChange={(e) => setInvIssueDate(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fecha vencimiento pago *</Label>
                <Input
                  type="date"
                  required
                  value={invDueDate}
                  onChange={(e) => setInvDueDate(e.target.value)}
                  className="h-9 text-xs"
                />
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {[
                    { label: "Contado", d: 0 },
                    { label: "+15d", d: 15 },
                    { label: "+30d", d: 30 },
                    { label: "+60d", d: 60 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setInvDueDate(addDays(invIssueDate, opt.d))}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bodega de ingreso *</Label>
                <select
                  required
                  value={invLocationId}
                  onChange={(e) => setInvLocationId(e.target.value)}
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
                <Label className="text-xs">Orden de Compra (opcional)</Label>
                <select
                  value={invPoId}
                  onChange={(e) => setInvPoId(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="">Factura directa (sin OC)</option>
                  {purchaseOrders.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.po_number} · {po.supplier_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">IVA / Impuestos ({currency})</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={invTaxAmount}
                  onChange={(e) => setInvTaxAmount(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  Adjuntar PDF / Foto de factura (opcional)
                </Label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                    {uploadingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5 text-[#159F91]" />
                    )}
                    {uploadedAttachment
                      ? uploadedAttachment.file_name.slice(0, 26)
                      : "Subir factura (PDF/JPG/PNG)"}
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
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Observaciones</Label>
                <Input
                  value={invNotes}
                  onChange={(e) => setInvNotes(e.target.value)}
                  placeholder="Condiciones, cuenta bancaria, etc."
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Opción de ingreso automático a stock + lotes */}
            <div className="rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/60 p-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer font-medium text-[#0D1B2A]">
                <input
                  type="checkbox"
                  checked={invIngestStock}
                  onChange={(e) => setInvIngestStock(e.target.checked)}
                />
                <span>
                  <strong>Ingresar stock y crear lotes automáticamente</strong> en
                  la bodega seleccionada + Kardex inmutable (desmarca si esta
                  mercadería ya fue recepcionada por una OC previa).
                </span>
              </label>
            </div>

            {/* Buscador de variantes */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <Label className="text-xs font-semibold text-[#0D1B2A]">
                Agregar productos / variantes e información de lotes
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={variantQuery}
                  onChange={(e) => setVariantQuery(e.target.value)}
                  placeholder="Busca producto o SKU (mínimo 2 caracteres)..."
                  className="h-9 bg-white pl-8 text-xs"
                />
              </div>
              {searchingVariants && (
                <p className="text-[11px] text-slate-500">Buscando...</p>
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
                      <span className="font-mono text-[#0F7E73]">+ Agregar</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Tabla editable de líneas + datos de lote */}
            {draftLines.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[920px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Producto / SKU</th>
                      <th className="px-2 py-2 text-right">Cant. *</th>
                      <th className="px-2 py-2 text-right">Costo U. *</th>
                      <th className="px-2 py-2">Código Lote</th>
                      <th className="px-2 py-2">F. Fabricación</th>
                      <th className="px-2 py-2">F. Vencimiento Lote</th>
                      <th className="px-2 py-2 text-right">Subtotal</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftLines.map((line, idx) => (
                      <tr key={`${line.variant_id}-${idx}`}>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-[#0D1B2A]">
                            {line.product_name}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {line.sku || line.variant_option}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <Input
                            type="number"
                            min={0.01}
                            step="any"
                            value={line.quantity}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, quantity: e.target.value }
                                    : l
                                )
                              )
                            }
                            className="ml-auto h-8 w-20 text-right font-mono text-xs"
                          />
                        </td>
                        <td className="px-2 py-2 text-right">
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
                            className="ml-auto h-8 w-24 text-right font-mono text-xs"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            placeholder="Auto si vacío"
                            value={line.lot_code}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, lot_code: e.target.value }
                                    : l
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
                              setDraftLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, manufactured_date: e.target.value }
                                    : l
                                )
                              )
                            }
                            className="h-8 w-36 text-xs"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            type="date"
                            value={line.expiration_date}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, expiration_date: e.target.value }
                                    : l
                                )
                              )
                            }
                            className="h-8 w-36 text-xs"
                          />
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-semibold">
                          {formatMoney(
                            (Number(line.quantity) || 0) *
                              (Number(line.unit_cost) || 0),
                            currency
                          )}
                        </td>
                        <td className="px-2 py-2 text-right">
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

            {/* Pago inicial opcional */}
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">
                  Abono / Pago inicial (0 si queda por pagar)
                </Label>
                <div className="flex gap-1.5">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={invInitialPaid}
                    onChange={(e) => setInvInitialPaid(e.target.value)}
                    className="h-8 bg-white font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setInvInitialPaid(String(draftTotal))}
                    className="h-8 shrink-0 text-[10px]"
                  >
                    Pagada 100%
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Método pago inicial</Label>
                <select
                  value={invInitialMethod}
                  onChange={(e) =>
                    setInvInitialMethod(e.target.value as typeof invInitialMethod)
                  }
                  className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="transferencia">Transferencia</option>
                  <option value="efectivo">Efectivo</option>
                  <option value="cheque">Cheque</option>
                  <option value="tarjeta">Tarjeta</option>
                  <option value="compensacion">Compensación</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">N° Comprobante pago inicial</Label>
                <Input
                  value={invInitialRef}
                  onChange={(e) => setInvInitialRef(e.target.value)}
                  placeholder="Opcional"
                  className="h-8 bg-white font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="text-xs text-slate-600">
                Subtotal:{" "}
                <strong className="font-mono">
                  {formatMoney(draftSubtotal, currency)}
                </strong>{" "}
                · Total Factura:{" "}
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
                  disabled={savingInvoice || draftLines.length === 0}
                  className="h-9 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                >
                  {savingInvoice ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Guardar factura{invIngestStock ? " e ingresar lotes" : ""}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>
    );
  }

  // ============================================================================
  // LISTADO DE FACTURAS Y CONTROL DE VENCIMIENTOS DE PAGO
  // ============================================================================
  return (
    <div className="space-y-4">
      {/* KPIs Cuentas por Pagar */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="border-slate-200/90">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-slate-500">Saldo total por pagar</p>
            <p className="mt-1 text-lg font-bold text-[#0D1B2A]">
              {formatMoney(summary.total_balance_due, currency)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-red-200/80 bg-red-50/50">
          <CardContent className="p-3.5">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-red-700">
              <AlertTriangle className="h-3.5 w-3.5" />
              Facturas vencidas
            </p>
            <p className="mt-1 text-2xl font-bold text-red-800">
              {formatQty(summary.overdue_count)}
            </p>
            <p className="text-[10px] font-mono text-red-700">
              {formatMoney(summary.overdue_balance_due, currency)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-amber-200/80 bg-amber-50/50">
          <CardContent className="p-3.5">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-amber-800">
              <CalendarClock className="h-3.5 w-3.5" />
              Vencen en ≤7 días
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {formatQty(summary.due_soon_count)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-sky-200/80 bg-sky-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-sky-800">
              Pendientes / Parciales
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-900">
              {formatQty(summary.pending_count)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-emerald-200/80 bg-emerald-50/40">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-emerald-800">Pagadas</p>
            <p className="mt-1 text-2xl font-bold text-emerald-900">
              {formatQty(summary.paid_count)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros + Nueva Factura */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Buscar N° factura, proveedor, SKU, lote..."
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
            <option value="overdue">Vencidas</option>
            <option value="due_soon">Vencen en ≤7 días</option>
            <option value="pending">Pendiente de pago</option>
            <option value="partial">Abono parcial</option>
            <option value="paid">Pagadas</option>
            <option value="canceled">Anuladas</option>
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

          <Input
            type="date"
            value={dueFrom}
            onChange={(e) => setDueFrom(e.target.value)}
            className="h-9 w-36 text-xs"
            title="Vencimiento desde"
          />
          <Input
            type="date"
            value={dueTo}
            onChange={(e) => setDueTo(e.target.value)}
            className="h-9 w-36 text-xs"
            title="Vencimiento hasta"
          />
        </div>

        {canManage && (
          <Button
            type="button"
            size="sm"
            onClick={() => setCreating(true)}
            className="h-9 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
          >
            <Plus className="h-3.5 w-3.5" />
            Ingresar Factura
          </Button>
        )}
      </div>

      {/* Tabla de Facturas */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading || loadingDetail ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#159F91]" />
              {loadingDetail
                ? "Cargando factura, lotes e historial de pagos..."
                : "Cargando facturas y vencimientos..."}
            </div>
          ) : invoices.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Receipt className="mx-auto h-9 w-9 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No hay facturas registradas
              </p>
              <p className="mx-auto max-w-md text-xs text-slate-500">
                Ingresa facturas de proveedores para controlar pagos según fecha
                de vencimiento e incorporar automáticamente los productos y lotes
                a tu inventario.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Factura</th>
                  <th className="px-3 py-2.5">Proveedor</th>
                  <th className="px-3 py-2.5">Vencimiento</th>
                  <th className="px-3 py-2.5">Lotes</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Pagado</th>
                  <th className="px-3 py-2.5 text-right">Saldo Pend.</th>
                  <th className="px-3 py-2.5">Estado Pago</th>
                  <th className="px-4 py-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => void openInvoiceDetail(inv.id)}
                    className="cursor-pointer hover:bg-slate-50/80"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-bold text-[#0D1B2A]">
                        #{inv.invoice_number}
                      </div>
                      <div className="text-[10px] text-slate-500 uppercase">
                        {inv.invoice_type} · {inv.issue_date}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-[#0D1B2A]">
                        {inv.supplier_name}
                      </div>
                      {inv.po_number && (
                        <div className="font-mono text-[10px] text-slate-500">
                          OC: {inv.po_number}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      <div
                        className={
                          inv.effective_status === "overdue"
                            ? "font-bold text-red-700"
                            : inv.effective_status !== "paid" &&
                                inv.days_to_due <= 7
                              ? "font-bold text-amber-700"
                              : "text-slate-700"
                        }
                      >
                        {inv.due_date}
                      </div>
                      {inv.effective_status !== "paid" &&
                        inv.effective_status !== "canceled" && (
                          <div className="text-[10px] text-slate-500">
                            {inv.days_to_due < 0
                              ? `Vencida ${Math.abs(inv.days_to_due)}d`
                              : inv.days_to_due === 0
                                ? "Vence hoy"
                                : `En ${inv.days_to_due}d`}
                          </div>
                        )}
                    </td>
                    <td className="px-3 py-2.5">
                      {inv.inventory_ingested ? (
                        <span className="rounded bg-[#EBF7F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F7E73]">
                          {inv.lots_count} lote(s)
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">
                          Solo documento
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatMoney(inv.total_amount, inv.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-700">
                      {formatMoney(inv.paid_amount, inv.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-[#0D1B2A]">
                      {formatMoney(inv.balance_due, inv.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${invoiceBadgeClass(
                          inv.effective_status
                        )}`}
                      >
                        {INVOICE_STATUS_LABELS[inv.effective_status]}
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
                        onClick={() => void openInvoiceDetail(inv.id)}
                        className="h-7 px-2.5 text-[11px]"
                      >
                        <Eye className="h-3 w-3 text-[#159F91]" />
                        {inv.effective_status !== "paid" &&
                        inv.effective_status !== "canceled"
                          ? "Pagar / Ver"
                          : "Ver"}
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
