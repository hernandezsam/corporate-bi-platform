import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import type {
  OrderPreparationStatus,
  SalesOrderDetail,
  SalesOrderItemRow,
  SalesOrderLotAllocationRow,
} from "@/types/jumpseller";

const uuidSchema = z.string().uuid();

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
    return NextResponse.json({ error: "ID de pedido inválido." }, { status: 400 });
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: orderRow, error } = await supabase
    .from("sales_orders")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (error || !orderRow) {
    return NextResponse.json(
      { error: "Pedido no encontrado." },
      { status: 404 }
    );
  }

  const [itemsRes, allocsRes, locsRes] = await Promise.all([
    supabase
      .from("sales_order_items")
      .select("*")
      .eq("sales_order_id", id)
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    supabase
      .from("sales_order_lot_allocations")
      .select("*")
      .eq("sales_order_id", id)
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    supabase
      .from("inventory_locations")
      .select("id, name")
      .eq("organization_id", orgId),
  ]);

  const lotIds = Array.from(
    new Set((allocsRes.data ?? []).map((a) => String(a.lot_id)))
  );
  const { data: lotRows } =
    lotIds.length > 0
      ? await supabase
          .from("inventory_lots")
          .select("id, lot_code, expiration_date")
          .in("id", lotIds)
      : { data: [] };

  const locMap = new Map(
    (locsRes.data ?? []).map((l) => [String(l.id), String(l.name)])
  );
  const lotMap = new Map(
    (lotRows ?? []).map((l) => [
      String(l.id),
      {
        lot_code: String(l.lot_code),
        expiration_date: l.expiration_date ? String(l.expiration_date) : null,
      },
    ])
  );

  const items: SalesOrderItemRow[] = (itemsRes.data ?? []).map((it) => ({
    id: String(it.id),
    sales_order_id: String(it.sales_order_id),
    variant_id: it.variant_id ? String(it.variant_id) : null,
    jumpseller_product_id:
      it.jumpseller_product_id !== null
        ? Number(it.jumpseller_product_id)
        : null,
    jumpseller_variant_id:
      it.jumpseller_variant_id !== null
        ? Number(it.jumpseller_variant_id)
        : null,
    sku: String(it.sku ?? ""),
    product_name: String(it.product_name),
    variant_option: String(it.variant_option ?? "Estándar"),
    quantity: Number(it.quantity ?? 0),
    unit_price: Number(it.unit_price ?? 0),
    reserved_qty: Number(it.reserved_qty ?? 0),
    allocated_qty: Number(it.allocated_qty ?? 0),
    dispatched_qty: Number(it.dispatched_qty ?? 0),
  }));

  const itemById = new Map(items.map((i) => [i.id, i]));

  const allocations: SalesOrderLotAllocationRow[] = (allocsRes.data ?? []).map(
    (a) => {
      const lotInfo = lotMap.get(String(a.lot_id));
      const it = itemById.get(String(a.sales_order_item_id));
      return {
        id: String(a.id),
        sales_order_id: String(a.sales_order_id),
        sales_order_item_id: String(a.sales_order_item_id),
        variant_id: String(a.variant_id),
        location_id: String(a.location_id),
        location_name: locMap.get(String(a.location_id)) ?? "Bodega Principal",
        lot_id: String(a.lot_id),
        lot_code: lotInfo?.lot_code ?? "LOTE",
        expiration_date: lotInfo?.expiration_date ?? null,
        sku: it?.sku ?? "",
        product_name: it?.product_name ?? "Producto",
        quantity: Number(a.quantity ?? 0),
        status: a.status as "allocated" | "dispatched" | "restocked",
        dispatched_at: a.dispatched_at ? String(a.dispatched_at) : null,
        restocked_at: a.restocked_at ? String(a.restocked_at) : null,
        created_at: String(a.created_at),
      };
    }
  );

  const detail: SalesOrderDetail = {
    id: String(orderRow.id),
    organization_id: String(orderRow.organization_id),
    store_id: String(orderRow.store_id),
    jumpseller_order_id: Number(orderRow.jumpseller_order_id),
    order_number: String(orderRow.order_number),
    order_date: String(orderRow.order_date),
    customer_name: String(orderRow.customer_name ?? ""),
    customer_email: String(orderRow.customer_email ?? ""),
    customer_phone: String(orderRow.customer_phone ?? ""),
    shipping_address: (orderRow.shipping_address ?? {}) as Record<
      string,
      unknown
    >,
    payment_status: String(orderRow.payment_status ?? ""),
    status_enum: String(orderRow.status_enum ?? "pending"),
    preparation_status: orderRow.preparation_status as OrderPreparationStatus,
    fulfillment_status: String(orderRow.fulfillment_status ?? ""),
    shipping_status: String(orderRow.shipping_status ?? ""),
    shipping_method_name: String(orderRow.shipping_method_name ?? ""),
    shipping_price: Number(orderRow.shipping_price ?? 0),
    subtotal: Number(orderRow.subtotal ?? 0),
    total_amount: Number(orderRow.total_amount ?? 0),
    currency: String(orderRow.currency ?? "CLP"),
    stock_reconciled: Boolean(orderRow.stock_reconciled),
    restock_processed: Boolean(orderRow.restock_processed),
    items_count: items.length,
    units_total: items.reduce((s, i) => s + i.quantity, 0),
    units_allocated: items.reduce((s, i) => s + i.allocated_qty, 0),
    units_dispatched: items.reduce((s, i) => s + i.dispatched_qty, 0),
    synced_at: String(orderRow.synced_at),
    items,
    allocations,
  };

  return NextResponse.json({ order: detail });
}
