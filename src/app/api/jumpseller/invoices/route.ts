import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type {
  SupplierInvoicePaymentStatus,
  SupplierInvoiceSummary,
} from "@/types/jumpseller";

const createInvoiceSchema = z.object({
  supplier_id: z.string().uuid("Selecciona un proveedor."),
  location_id: z.string().uuid("Selecciona una bodega de destino."),
  purchase_order_id: z.string().uuid().nullable().optional(),
  invoice_type: z
    .enum(["factura", "factura_exenta", "boleta", "nota_debito", "otro"])
    .optional()
    .default("factura"),
  invoice_number: z
    .string()
    .trim()
    .min(1, "Ingresa el número de factura.")
    .max(80),
  issue_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de emisión inválida."),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de vencimiento inválida."),
  tax_amount: z.coerce.number().min(0).max(999999999).optional().default(0),
  ingest_inventory: z.boolean().optional().default(true),
  initial_paid_amount: z.coerce
    .number()
    .min(0)
    .max(999999999)
    .optional()
    .default(0),
  initial_payment_method: z
    .enum(["transferencia", "efectivo", "cheque", "tarjeta", "compensacion", "otro"])
    .optional()
    .default("transferencia"),
  initial_payment_ref: z.string().trim().max(80).optional().default(""),
  document_storage_path: z.string().trim().max(320).optional().default(""),
  document_file_name: z.string().trim().max(180).optional().default(""),
  document_mime_type: z.string().trim().max(100).optional().default(""),
  document_file_size: z.coerce.number().int().min(0).optional().default(0),
  notes: z.string().trim().max(500).optional().default(""),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid("Variante inválida."),
        quantity: z.coerce.number().positive("Cantidad debe ser mayor a 0."),
        unit_cost: z.coerce.number().min(0, "Costo inválido."),
        lot_code: z.string().trim().max(80).optional().default(""),
        manufactured_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .or(z.literal(""))
          .optional()
          .default(""),
        expiration_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .or(z.literal(""))
          .optional()
          .default(""),
      })
    )
    .min(1, "Agrega al menos un producto a la factura."),
});

function computeDaysToDue(dueDateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${dueDateStr}T00:00:00`);
  if (Number.isNaN(due.getTime())) return 0;
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const statusFilter = (url.searchParams.get("status") || "ALL").trim();
  const supplierId = (url.searchParams.get("supplierId") || "ALL").trim();
  const dueFrom = (url.searchParams.get("dueFrom") || "").trim();
  const dueTo = (url.searchParams.get("dueTo") || "").trim();

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("supplier_invoices")
    .select("*")
    .eq("organization_id", orgId)
    .order("due_date", { ascending: true })
    .limit(300);

  if (supplierId !== "ALL") query = query.eq("supplier_id", supplierId);
  if (dueFrom) query = query.gte("due_date", dueFrom);
  if (dueTo) query = query.lte("due_date", dueTo);

  const [{ data: invRows, error }, { data: supRows }, { data: locRows }, { data: poRows }] =
    await Promise.all([
      query,
      supabase.from("suppliers").select("id, name").eq("organization_id", orgId),
      supabase
        .from("inventory_locations")
        .select("id, name")
        .eq("organization_id", orgId),
      supabase
        .from("purchase_orders")
        .select("id, po_number")
        .eq("organization_id", orgId),
    ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const invIds = (invRows ?? []).map((i) => String(i.id));
  const [{ data: itemRows }, { data: payRows }] =
    invIds.length > 0
      ? await Promise.all([
          supabase
            .from("supplier_invoice_items")
            .select("invoice_id, sku, product_name, lot_code, lot_id")
            .eq("organization_id", orgId)
            .in("invoice_id", invIds),
          supabase
            .from("supplier_invoice_payments")
            .select("invoice_id")
            .eq("organization_id", orgId)
            .in("invoice_id", invIds),
        ])
      : [{ data: [] }, { data: [] }];

  const supMap = new Map(
    (supRows ?? []).map((s) => [String(s.id), String(s.name)])
  );
  const locMap = new Map(
    (locRows ?? []).map((l) => [String(l.id), String(l.name)])
  );
  const poMap = new Map(
    (poRows ?? []).map((p) => [String(p.id), String(p.po_number)])
  );

  const itemsStats = new Map<
    string,
    { count: number; lots: number; search: string }
  >();
  for (const it of itemRows ?? []) {
    const iid = String(it.invoice_id);
    const cur = itemsStats.get(iid) ?? { count: 0, lots: 0, search: "" };
    cur.count++;
    if (it.lot_id || it.lot_code) cur.lots++;
    cur.search += ` ${it.sku ?? ""} ${it.product_name ?? ""} ${it.lot_code ?? ""}`;
    itemsStats.set(iid, cur);
  }

  const payCount = new Map<string, number>();
  for (const p of payRows ?? []) {
    const iid = String(p.invoice_id);
    payCount.set(iid, (payCount.get(iid) ?? 0) + 1);
  }

  const allInvoices: SupplierInvoiceSummary[] = (invRows ?? []).map((inv) => {
    const id = String(inv.id);
    const total = Number(inv.total_amount ?? 0);
    const paid = Number(inv.paid_amount ?? 0);
    const balance = Math.max(0, Math.round((total - paid) * 100) / 100);
    const dueDate = String(inv.due_date);
    const daysToDue = computeDaysToDue(dueDate);
    const rawStatus = inv.payment_status as SupplierInvoicePaymentStatus;
    const effectiveStatus: SupplierInvoicePaymentStatus =
      rawStatus !== "paid" && rawStatus !== "canceled" && daysToDue < 0
        ? "overdue"
        : rawStatus;

    const st = itemsStats.get(id);
    return {
      id,
      organization_id: String(inv.organization_id),
      supplier_id: String(inv.supplier_id),
      supplier_name: supMap.get(String(inv.supplier_id)) ?? "Proveedor",
      purchase_order_id: inv.purchase_order_id
        ? String(inv.purchase_order_id)
        : null,
      po_number: inv.purchase_order_id
        ? poMap.get(String(inv.purchase_order_id)) ?? null
        : null,
      location_id: String(inv.location_id),
      location_name: locMap.get(String(inv.location_id)) ?? "Bodega Principal",
      invoice_type: inv.invoice_type as SupplierInvoiceSummary["invoice_type"],
      invoice_number: String(inv.invoice_number),
      issue_date: String(inv.issue_date),
      due_date: dueDate,
      days_to_due: daysToDue,
      currency: String(inv.currency ?? "CLP"),
      subtotal: Number(inv.subtotal ?? 0),
      tax_amount: Number(inv.tax_amount ?? 0),
      total_amount: total,
      paid_amount: paid,
      balance_due: balance,
      payment_status: rawStatus,
      effective_status: effectiveStatus,
      inventory_ingested: Boolean(inv.inventory_ingested),
      document_storage_path: String(inv.document_storage_path ?? ""),
      document_file_name: String(inv.document_file_name ?? ""),
      notes: String(inv.notes ?? ""),
      items_count: st?.count ?? 0,
      lots_count: st?.lots ?? 0,
      payments_count: payCount.get(id) ?? 0,
      created_at: String(inv.created_at),
    };
  });

  const filtered = allInvoices.filter((inv) => {
    if (statusFilter === "due_soon") {
      if (
        inv.effective_status === "paid" ||
        inv.effective_status === "canceled" ||
        inv.days_to_due < 0 ||
        inv.days_to_due > 7
      ) {
        return false;
      }
    } else if (statusFilter !== "ALL" && inv.effective_status !== statusFilter) {
      return false;
    }

    if (search) {
      const st = itemsStats.get(inv.id);
      const hay = `${inv.invoice_number} ${inv.supplier_name} ${inv.po_number ?? ""} ${st?.search ?? ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const summary = {
    total_count: filtered.length,
    overdue_count: filtered.filter((i) => i.effective_status === "overdue").length,
    due_soon_count: filtered.filter(
      (i) =>
        i.effective_status !== "paid" &&
        i.effective_status !== "canceled" &&
        i.days_to_due >= 0 &&
        i.days_to_due <= 7
    ).length,
    pending_count: filtered.filter(
      (i) =>
        i.effective_status === "pending" || i.effective_status === "partial"
    ).length,
    paid_count: filtered.filter((i) => i.effective_status === "paid").length,
    total_balance_due:
      Math.round(
        filtered
          .filter((i) => i.effective_status !== "canceled")
          .reduce((s, i) => s + i.balance_due, 0) * 100
      ) / 100,
    overdue_balance_due:
      Math.round(
        filtered
          .filter((i) => i.effective_status === "overdue")
          .reduce((s, i) => s + i.balance_due, 0) * 100
      ) / 100,
  };

  return NextResponse.json({ invoices: filtered, summary });
}

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "purchasing",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      { error: "No cuentas con permisos para registrar facturas de proveedores." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const orgId = auth.session.organizationId;

  if (
    d.document_storage_path &&
    !d.document_storage_path.startsWith(`jumpseller/purchases/${orgId}/`)
  ) {
    return NextResponse.json(
      { error: "Ruta de documento adjunto inválida para esta empresa." },
      { status: 400 }
    );
  }

  const { store } = await ensureJumpsellerDefaults(orgId, true);
  const supabase = await createServerSupabaseClient();

  const { data: result, error } = await supabase.rpc(
    "jumpseller_create_supplier_invoice",
    {
      p_org_id: orgId,
      p_store_id: store.id,
      p_supplier_id: d.supplier_id,
      p_location_id: d.location_id,
      p_purchase_order_id: d.purchase_order_id ?? null,
      p_invoice_type: d.invoice_type,
      p_invoice_number: d.invoice_number,
      p_issue_date: d.issue_date,
      p_due_date: d.due_date,
      p_currency: store.currency || "CLP",
      p_tax_amount: d.tax_amount,
      p_ingest_inventory: d.ingest_inventory,
      p_initial_paid_amount: d.initial_paid_amount,
      p_initial_payment_method: d.initial_payment_method,
      p_initial_payment_ref: d.initial_payment_ref,
      p_document_storage_path: d.document_storage_path,
      p_document_file_name: d.document_file_name,
      p_document_mime_type: d.document_mime_type,
      p_document_file_size: d.document_file_size,
      p_notes: d.notes,
      p_items: d.items,
    }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (d.ingest_inventory) {
    await supabase.rpc("jumpseller_refresh_lots_and_alerts", { p_org_id: orgId });
  }

  return NextResponse.json({ ok: true, result }, { status: 201 });
}
