import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type {
  SupplierInvoiceDetail,
  SupplierInvoiceItemRow,
  SupplierInvoicePaymentRow,
  SupplierInvoicePaymentStatus,
} from "@/types/jumpseller";

const uuidSchema = z.string().uuid();

const patchInvoiceSchema = z.object({
  action: z.enum(["cancel", "update_due_date"]),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  notes: z.string().trim().max(500).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de factura inválido." }, { status: 400 });
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: inv, error } = await supabase
    .from("supplier_invoices")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (error || !inv) {
    return NextResponse.json({ error: "Factura no encontrada." }, { status: 404 });
  }

  const [itemsRes, paysRes, supRes, locRes, poRes] = await Promise.all([
    supabase
      .from("supplier_invoice_items")
      .select("*")
      .eq("invoice_id", id)
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    supabase
      .from("supplier_invoice_payments")
      .select("*")
      .eq("invoice_id", id)
      .eq("organization_id", orgId)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("suppliers")
      .select("id, name")
      .eq("id", inv.supplier_id)
      .maybeSingle(),
    supabase
      .from("inventory_locations")
      .select("id, name")
      .eq("id", inv.location_id)
      .maybeSingle(),
    inv.purchase_order_id
      ? supabase
          .from("purchase_orders")
          .select("id, po_number")
          .eq("id", inv.purchase_order_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const items: SupplierInvoiceItemRow[] = (itemsRes.data ?? []).map((it) => ({
    id: String(it.id),
    invoice_id: String(it.invoice_id),
    variant_id: it.variant_id ? String(it.variant_id) : null,
    sku: String(it.sku ?? ""),
    product_name: String(it.product_name),
    variant_option: String(it.variant_option ?? "Estándar"),
    quantity: Number(it.quantity ?? 0),
    unit_cost: Number(it.unit_cost ?? 0),
    line_total: Number(it.line_total ?? 0),
    lot_id: it.lot_id ? String(it.lot_id) : null,
    lot_code: String(it.lot_code ?? ""),
    manufactured_date: it.manufactured_date ? String(it.manufactured_date) : null,
    expiration_date: it.expiration_date ? String(it.expiration_date) : null,
  }));

  const payments: SupplierInvoicePaymentRow[] = (paysRes.data ?? []).map(
    (p) => ({
      id: String(p.id),
      invoice_id: String(p.invoice_id),
      payment_date: String(p.payment_date),
      amount: Number(p.amount ?? 0),
      payment_method: String(p.payment_method),
      reference_number: String(p.reference_number ?? ""),
      notes: String(p.notes ?? ""),
      created_at: String(p.created_at),
    })
  );

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${String(inv.due_date)}T00:00:00`);
  const daysToDue = Number.isNaN(due.getTime())
    ? 0
    : Math.round((due.getTime() - today.getTime()) / 86_400_000);

  const total = Number(inv.total_amount ?? 0);
  const paid = Number(inv.paid_amount ?? 0);
  const rawStatus = inv.payment_status as SupplierInvoicePaymentStatus;
  const effectiveStatus: SupplierInvoicePaymentStatus =
    rawStatus !== "paid" && rawStatus !== "canceled" && daysToDue < 0
      ? "overdue"
      : rawStatus;

  const detail: SupplierInvoiceDetail = {
    id: String(inv.id),
    organization_id: String(inv.organization_id),
    supplier_id: String(inv.supplier_id),
    supplier_name: supRes.data ? String(supRes.data.name) : "Proveedor",
    purchase_order_id: inv.purchase_order_id
      ? String(inv.purchase_order_id)
      : null,
    po_number: poRes.data ? String(poRes.data.po_number) : null,
    location_id: String(inv.location_id),
    location_name: locRes.data ? String(locRes.data.name) : "Bodega Principal",
    invoice_type: inv.invoice_type as SupplierInvoiceDetail["invoice_type"],
    invoice_number: String(inv.invoice_number),
    issue_date: String(inv.issue_date),
    due_date: String(inv.due_date),
    days_to_due: daysToDue,
    currency: String(inv.currency ?? "CLP"),
    subtotal: Number(inv.subtotal ?? 0),
    tax_amount: Number(inv.tax_amount ?? 0),
    total_amount: total,
    paid_amount: paid,
    balance_due: Math.max(0, Math.round((total - paid) * 100) / 100),
    payment_status: rawStatus,
    effective_status: effectiveStatus,
    inventory_ingested: Boolean(inv.inventory_ingested),
    document_storage_path: String(inv.document_storage_path ?? ""),
    document_file_name: String(inv.document_file_name ?? ""),
    notes: String(inv.notes ?? ""),
    items_count: items.length,
    lots_count: items.filter((i) => Boolean(i.lot_id || i.lot_code)).length,
    payments_count: payments.length,
    created_at: String(inv.created_at),
    items,
    payments,
  };

  return NextResponse.json({ invoice: detail });
}

export async function PATCH(request: Request, context: RouteContext) {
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
      { error: "No cuentas con permisos para modificar facturas." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: inv } = await supabase
    .from("supplier_invoices")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!inv) {
    return NextResponse.json({ error: "Factura no encontrada." }, { status: 404 });
  }

  if (parsed.data.action === "cancel") {
    if (Number(inv.paid_amount ?? 0) > 0 || inv.inventory_ingested) {
      return NextResponse.json(
        {
          error:
            "No se puede anular una factura que ya tiene pagos registrados o stock/lotes ingresados a inventario (usa un ajuste compensatorio en Inventario).",
        },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("supplier_invoices")
      .update({
        payment_status: "canceled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("organization_id", orgId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await supabase
      .from("inventory_alerts")
      .update({
        status: "resolved",
        resolved_by: auth.session.userId,
        resolved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", orgId)
      .eq("dedupe_key", `invoice_due:${id}`)
      .in("status", ["open", "acknowledged"]);

    return NextResponse.json({ ok: true });
  }

  // update_due_date
  if (!parsed.data.due_date) {
    return NextResponse.json(
      { error: "Indica la nueva fecha de vencimiento." },
      { status: 400 }
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  let nextStatus = String(inv.payment_status);
  if (nextStatus === "overdue" && parsed.data.due_date >= todayIso) {
    nextStatus = Number(inv.paid_amount ?? 0) > 0 ? "partial" : "pending";
  }

  const { error } = await supabase
    .from("supplier_invoices")
    .update({
      due_date: parsed.data.due_date,
      payment_status: nextStatus,
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", orgId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
