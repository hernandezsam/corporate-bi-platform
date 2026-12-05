import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type {
  PurchaseOrderDetail,
  PurchaseOrderItemRow,
  PurchaseOrderStatus,
  PurchaseReceiptItemRow,
  PurchaseReceiptRow,
} from "@/types/jumpseller";

const uuidSchema = z.string().uuid();

const patchPoSchema = z.object({
  status: z.enum(["sent", "canceled"]),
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
    return NextResponse.json({ error: "ID de OC inválido." }, { status: 400 });
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: po, error } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (error || !po) {
    return NextResponse.json(
      { error: "Orden de compra no encontrada." },
      { status: 404 }
    );
  }

  const [itemsRes, receiptsRes, supRes, locsRes] = await Promise.all([
    supabase
      .from("purchase_order_items")
      .select("*")
      .eq("purchase_order_id", id)
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    supabase
      .from("purchase_receipts")
      .select("*")
      .eq("purchase_order_id", id)
      .eq("organization_id", orgId)
      .order("received_at", { ascending: false }),
    supabase
      .from("suppliers")
      .select("id, name")
      .eq("id", po.supplier_id)
      .maybeSingle(),
    supabase
      .from("inventory_locations")
      .select("id, name")
      .eq("organization_id", orgId),
  ]);

  const receiptIds = (receiptsRes.data ?? []).map((r) => String(r.id));
  const { data: recItemRows } =
    receiptIds.length > 0
      ? await supabase
          .from("purchase_receipt_items")
          .select("*")
          .eq("organization_id", orgId)
          .in("purchase_receipt_id", receiptIds)
          .order("created_at", { ascending: true })
      : { data: [] };

  const locMap = new Map(
    (locsRes.data ?? []).map((l) => [String(l.id), String(l.name)])
  );
  const supplierName = supRes.data ? String(supRes.data.name) : "Proveedor";

  const items: PurchaseOrderItemRow[] = (itemsRes.data ?? []).map((it) => {
    const ordered = Number(it.ordered_qty ?? 0);
    const received = Number(it.received_qty ?? 0);
    return {
      id: String(it.id),
      purchase_order_id: String(it.purchase_order_id),
      variant_id: String(it.variant_id),
      sku: String(it.sku ?? ""),
      product_name: String(it.product_name),
      variant_option: String(it.variant_option ?? "Estándar"),
      ordered_qty: ordered,
      received_qty: received,
      pending_qty: Math.max(0, ordered - received),
      unit_cost: Number(it.unit_cost ?? 0),
      line_total: Number(it.line_total ?? ordered * Number(it.unit_cost ?? 0)),
      notes: String(it.notes ?? ""),
    };
  });

  const itemById = new Map(items.map((i) => [i.id, i]));
  const recItemsByRec = new Map<string, PurchaseReceiptItemRow[]>();
  for (const ri of recItemRows ?? []) {
    const recId = String(ri.purchase_receipt_id);
    const poItem = itemById.get(String(ri.purchase_order_item_id));
    const entry: PurchaseReceiptItemRow = {
      id: String(ri.id),
      purchase_receipt_id: recId,
      purchase_order_item_id: String(ri.purchase_order_item_id),
      variant_id: String(ri.variant_id),
      sku: poItem?.sku ?? "",
      product_name: poItem?.product_name ?? "Producto",
      lot_id: ri.lot_id ? String(ri.lot_id) : null,
      lot_code: String(ri.lot_code ?? ""),
      manufactured_date: ri.manufactured_date
        ? String(ri.manufactured_date)
        : null,
      expiration_date: ri.expiration_date ? String(ri.expiration_date) : null,
      received_qty: Number(ri.received_qty ?? 0),
      unit_cost: Number(ri.unit_cost ?? 0),
    };
    const arr = recItemsByRec.get(recId) ?? [];
    arr.push(entry);
    recItemsByRec.set(recId, arr);
  }

  const receipts: PurchaseReceiptRow[] = (receiptsRes.data ?? []).map((r) => ({
    id: String(r.id),
    purchase_order_id: String(r.purchase_order_id),
    supplier_name: supplierName,
    location_name: locMap.get(String(r.location_id)) ?? "Bodega Principal",
    receipt_number: String(r.receipt_number),
    document_type: r.document_type as "factura" | "guia" | "boleta" | "otro",
    document_number: String(r.document_number ?? ""),
    document_storage_path: String(r.document_storage_path ?? ""),
    document_file_name: String(r.document_file_name ?? ""),
    document_mime_type: String(r.document_mime_type ?? ""),
    document_file_size: Number(r.document_file_size ?? 0),
    notes: String(r.notes ?? ""),
    received_at: String(r.received_at),
    items: recItemsByRec.get(String(r.id)) ?? [],
  }));

  const detail: PurchaseOrderDetail = {
    id: String(po.id),
    organization_id: String(po.organization_id),
    supplier_id: String(po.supplier_id),
    supplier_name: supplierName,
    location_id: String(po.location_id),
    location_name: locMap.get(String(po.location_id)) ?? "Bodega Principal",
    po_number: String(po.po_number),
    status: po.status as PurchaseOrderStatus,
    order_date: String(po.order_date),
    expected_date: po.expected_date ? String(po.expected_date) : null,
    currency: String(po.currency ?? "CLP"),
    subtotal: Number(po.subtotal ?? 0),
    tax_amount: Number(po.tax_amount ?? 0),
    total_amount: Number(po.total_amount ?? 0),
    notes: String(po.notes ?? ""),
    items_count: items.length,
    ordered_units: items.reduce((s, i) => s + i.ordered_qty, 0),
    received_units: items.reduce((s, i) => s + i.received_qty, 0),
    receipts_count: receipts.length,
    created_at: String(po.created_at),
    items,
    receipts,
  };

  return NextResponse.json({ order: detail });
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
      { error: "No cuentas con permisos para modificar órdenes de compra." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchPoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: current } = await supabase
    .from("purchase_orders")
    .select("id, status, po_number")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!current) {
    return NextResponse.json({ error: "Orden no encontrada." }, { status: 404 });
  }

  if (
    parsed.data.status === "canceled" &&
    (current.status === "partial" || current.status === "received")
  ) {
    return NextResponse.json(
      {
        error:
          "No se puede anular una orden de compra que ya tiene recepciones ingresadas a inventario.",
      },
      { status: 400 }
    );
  }

  const { error } = await supabase
    .from("purchase_orders")
    .update({
      status: parsed.data.status,
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", orgId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (parsed.data.status === "canceled") {
    await supabase
      .from("inventory_alerts")
      .update({
        status: "resolved",
        resolved_by: auth.session.userId,
        resolved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", orgId)
      .eq("dedupe_key", `pending_receipt:${id}`)
      .in("status", ["open", "acknowledged"]);
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "update_purchase_order_status",
    entity_type: "purchase_order",
    entity_id: id,
    before_data: { status: current.status },
    after_data: parsed.data,
  });

  return NextResponse.json({ ok: true });
}
