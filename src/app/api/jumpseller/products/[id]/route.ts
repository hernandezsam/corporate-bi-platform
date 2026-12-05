import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type {
  InventoryBalance,
  JumpsellerProduct,
  JumpsellerProductWithVariants,
  JumpsellerVariant,
  OrderPreparationStatus,
  ProductRelatedOrderRow,
} from "@/types/jumpseller";

const uuidSchema = z.string().uuid();

const updateVariantCorporateSchema = z.object({
  variant_id: z.string().uuid(),
  min_stock: z.coerce.number().min(0).max(999999).optional(),
  track_lots: z.boolean().optional(),
  cost: z.coerce.number().min(0).max(999999999).nullable().optional(),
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
    return NextResponse.json({ error: "ID de producto inválido." }, { status: 400 });
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: prodRow, error: prodErr } = await supabase
    .from("jumpseller_products")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (prodErr || !prodRow) {
    return NextResponse.json(
      { error: "Producto no encontrado." },
      { status: 404 }
    );
  }

  const [{ data: varRows }, { data: locRows }] = await Promise.all([
    supabase
      .from("jumpseller_variants")
      .select("*")
      .eq("product_id", id)
      .eq("organization_id", orgId)
      .eq("active", true)
      .order("is_default", { ascending: false })
      .order("option_summary", { ascending: true }),
    supabase
      .from("inventory_locations")
      .select("id, name, code")
      .eq("organization_id", orgId),
  ]);

  const variantIds = (varRows ?? []).map((v) => String(v.id));
  const [balRes, lotsRes, movRes, orderItemsRes, allocRes] =
    variantIds.length > 0
      ? await Promise.all([
          supabase
            .from("inventory_balances")
            .select("*")
            .eq("organization_id", orgId)
            .in("variant_id", variantIds),
          supabase
            .from("inventory_lots")
            .select("*")
            .eq("organization_id", orgId)
            .in("variant_id", variantIds)
            .order("expiration_date", { ascending: true, nullsFirst: false }),
          supabase
            .from("inventory_movements")
            .select("*")
            .eq("organization_id", orgId)
            .in("variant_id", variantIds)
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("sales_order_items")
            .select(
              "id, sales_order_id, variant_id, sku, variant_option, quantity, unit_price, allocated_qty, dispatched_qty"
            )
            .eq("organization_id", orgId)
            .in("variant_id", variantIds)
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("sales_order_lot_allocations")
            .select("sales_order_item_id, lot_id, quantity, status")
            .eq("organization_id", orgId)
            .in("variant_id", variantIds),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const balRows = balRes.data;

  const locMap = new Map(
    (locRows ?? []).map((l) => [
      String(l.id),
      { name: String(l.name), code: String(l.code) },
    ])
  );

  const balancesByVariant = new Map<string, InventoryBalance[]>();
  for (const b of balRows ?? []) {
    const vid = String(b.variant_id);
    const loc = locMap.get(String(b.location_id));
    const avail = Number(b.available_qty ?? 0);
    const pub = Number(b.published_qty ?? 0);
    const entry: InventoryBalance = {
      id: String(b.id),
      organization_id: String(b.organization_id),
      variant_id: vid,
      location_id: String(b.location_id),
      location_name: loc?.name ?? "Bodega Principal",
      location_code: loc?.code ?? "PRINCIPAL",
      physical_qty: Number(b.physical_qty ?? 0),
      reserved_qty: Number(b.reserved_qty ?? 0),
      blocked_qty: Number(b.blocked_qty ?? 0),
      available_qty: avail,
      published_qty: pub,
      stock_diff: avail - pub,
      last_reconciled_at: b.last_reconciled_at
        ? String(b.last_reconciled_at)
        : null,
    };
    const arr = balancesByVariant.get(vid) ?? [];
    arr.push(entry);
    balancesByVariant.set(vid, arr);
  }

  const variants: JumpsellerVariant[] = (varRows ?? []).map((v) => {
    const vid = String(v.id);
    const vBal = balancesByVariant.get(vid) ?? [];
    const physical = vBal.reduce((s, b) => s + b.physical_qty, 0);
    const reserved = vBal.reduce((s, b) => s + b.reserved_qty, 0);
    const blocked = vBal.reduce((s, b) => s + b.blocked_qty, 0);
    const available = vBal.reduce((s, b) => s + b.available_qty, 0);
    const published =
      vBal.length > 0
        ? vBal.reduce((s, b) => s + b.published_qty, 0)
        : Number(v.published_stock ?? 0);

    return {
      id: vid,
      organization_id: String(v.organization_id),
      store_id: String(v.store_id),
      product_id: String(v.product_id),
      jumpseller_variant_id:
        v.jumpseller_variant_id !== null
          ? Number(v.jumpseller_variant_id)
          : null,
      is_default: Boolean(v.is_default),
      sku: String(v.sku ?? ""),
      barcode: String(v.barcode ?? ""),
      option_summary: String(v.option_summary ?? "Estándar"),
      options_json: Array.isArray(v.options_json) ? v.options_json : [],
      price: Number(v.price ?? 0),
      compare_at_price:
        v.compare_at_price !== null ? Number(v.compare_at_price) : null,
      cost: v.cost !== null ? Number(v.cost) : null,
      published_stock: Number(v.published_stock ?? 0),
      stock_unlimited: Boolean(v.stock_unlimited),
      min_stock: Number(v.min_stock ?? 0),
      track_lots: Boolean(v.track_lots),
      active: Boolean(v.active),
      synced_at: String(v.synced_at),
      balances: vBal,
      totals: {
        physical_qty: physical,
        reserved_qty: reserved,
        blocked_qty: blocked,
        available_qty: available,
        published_qty: published,
        stock_diff: available - published,
      },
    };
  });

  const base = prodRow as unknown as JumpsellerProduct;
  const physical = variants.reduce(
    (s, v) => s + (v.totals?.physical_qty ?? 0),
    0
  );
  const reserved = variants.reduce(
    (s, v) => s + (v.totals?.reserved_qty ?? 0),
    0
  );
  const blocked = variants.reduce((s, v) => s + (v.totals?.blocked_qty ?? 0), 0);
  const available = variants.reduce(
    (s, v) => s + (v.totals?.available_qty ?? 0),
    0
  );
  const published =
    variants.length > 0
      ? variants.reduce((s, v) => s + (v.totals?.published_qty ?? 0), 0)
      : Number(base.published_stock ?? 0);

  const product: JumpsellerProductWithVariants = {
    ...base,
    price: Number(base.price ?? 0),
    compare_at_price:
      base.compare_at_price !== null ? Number(base.compare_at_price) : null,
    cost: base.cost !== null ? Number(base.cost) : null,
    published_stock: Number(base.published_stock ?? 0),
    variants,
    summary: {
      variants_count: variants.length,
      physical_qty: physical,
      reserved_qty: reserved,
      blocked_qty: blocked,
      available_qty: available,
      published_qty: published,
      stock_diff: available - published,
      has_low_stock: variants.some((v) => {
        const eff =
          (v.totals?.physical_qty ?? 0) > 0
            ? v.totals?.available_qty ?? 0
            : v.totals?.published_qty ?? 0;
        return eff > 0 && v.min_stock > 0 && eff <= v.min_stock;
      }),
      has_out_of_stock: variants.some((v) => {
        const eff =
          (v.totals?.physical_qty ?? 0) > 0
            ? v.totals?.available_qty ?? 0
            : v.totals?.published_qty ?? 0;
        return eff <= 0;
      }),
    },
  };

  const varLookup = new Map(
    variants.map((v) => [
      v.id,
      { sku: v.sku, option: v.option_summary, cost: v.cost },
    ])
  );
  const lotCodeMap = new Map(
    (lotsRes.data ?? []).map((l) => [String(l.id), String(l.lot_code)])
  );

  const productLots = (lotsRes.data ?? []).map((l) => {
    const vInfo = varLookup.get(String(l.variant_id));
    const loc = locMap.get(String(l.location_id));
    const exp = l.expiration_date ? String(l.expiration_date) : null;
    let daysToExpiry: number | null = null;
    if (exp) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const d = new Date(`${exp}T00:00:00`);
      if (!Number.isNaN(d.getTime())) {
        daysToExpiry = Math.round((d.getTime() - today.getTime()) / 86_400_000);
      }
    }
    const avail = Number(l.available_qty ?? 0);
    const resv = Number(l.reserved_qty ?? 0);
    const blkd = Number(l.blocked_qty ?? 0);
    const unitCost =
      l.unit_cost !== null ? Number(l.unit_cost) : vInfo?.cost ?? null;

    return {
      id: String(l.id),
      organization_id: String(l.organization_id),
      variant_id: String(l.variant_id),
      location_id: String(l.location_id),
      product_id: String(base.id),
      product_name: String(base.name),
      variant_sku: vInfo?.sku ?? "",
      variant_option: vInfo?.option ?? "Estándar",
      location_name: loc?.name ?? "Bodega Principal",
      lot_code: String(l.lot_code),
      received_date: String(l.received_date),
      manufactured_date: l.manufactured_date
        ? String(l.manufactured_date)
        : null,
      expiration_date: exp,
      days_to_expiry: daysToExpiry,
      received_qty: Number(l.received_qty ?? 0),
      available_qty: avail,
      reserved_qty: resv,
      blocked_qty: blkd,
      unit_cost: unitCost,
      risk_value:
        unitCost !== null
          ? Math.round((avail + resv + blkd) * unitCost * 100) / 100
          : 0,
      supplier_name: String(l.supplier_name ?? ""),
      purchase_document_ref: String(l.purchase_document_ref ?? ""),
      manual_status: l.manual_status ?? null,
      status: String(l.status),
      created_by_name: "",
      notes: String(l.notes ?? ""),
      created_at: String(l.created_at),
    };
  });

  const productMovements = (movRes.data ?? []).map((m) => {
    const vInfo = varLookup.get(String(m.variant_id));
    const loc = locMap.get(String(m.location_id));
    return {
      id: String(m.id),
      organization_id: String(m.organization_id),
      variant_id: String(m.variant_id),
      location_id: String(m.location_id),
      lot_id: m.lot_id ? String(m.lot_id) : null,
      lot_code: m.lot_id ? lotCodeMap.get(String(m.lot_id)) ?? null : null,
      product_id: String(base.id),
      product_name: String(base.name),
      variant_sku: vInfo?.sku ?? "",
      variant_option: vInfo?.option ?? "Estándar",
      location_name: loc?.name ?? "Bodega Principal",
      movement_type: String(m.movement_type),
      quantity: Number(m.quantity ?? 0),
      signed_delta: Number(m.signed_delta ?? 0),
      previous_stock: Number(m.previous_stock ?? 0),
      new_stock: Number(m.new_stock ?? 0),
      unit_cost: m.unit_cost !== null ? Number(m.unit_cost) : null,
      reason: String(m.reason ?? ""),
      reference_type: String(m.reference_type ?? ""),
      reference_id: String(m.reference_id ?? ""),
      reference_document: String(m.reference_document ?? ""),
      supplier_name: String(m.supplier_name ?? ""),
      created_by_name: "",
      notes: String(m.notes ?? ""),
      created_at: String(m.created_at),
    };
  });

  const relatedOrderIds = Array.from(
    new Set((orderItemsRes.data ?? []).map((i) => String(i.sales_order_id)))
  );
  const { data: orderHeaderRows } =
    relatedOrderIds.length > 0
      ? await supabase
          .from("sales_orders")
          .select(
            "id, order_number, order_date, customer_name, status_enum, preparation_status, currency"
          )
          .eq("organization_id", orgId)
          .in("id", relatedOrderIds)
      : { data: [] };

  const orderHeaderMap = new Map(
    (orderHeaderRows ?? []).map((o) => [String(o.id), o])
  );

  const lotCodesByOrderItem = new Map<string, string[]>();
  for (const al of allocRes.data ?? []) {
    const itemId = String(al.sales_order_item_id);
    const code = lotCodeMap.get(String(al.lot_id));
    if (!code) continue;
    const arr = lotCodesByOrderItem.get(itemId) ?? [];
    if (!arr.includes(code)) arr.push(code);
    lotCodesByOrderItem.set(itemId, arr);
  }

  const productOrders: ProductRelatedOrderRow[] = (orderItemsRes.data ?? [])
    .map((it) => {
      const ord = orderHeaderMap.get(String(it.sales_order_id));
      if (!ord) return null;
      const vInfo = it.variant_id
        ? varLookup.get(String(it.variant_id))
        : undefined;
      return {
        sales_order_id: String(ord.id),
        order_number: String(ord.order_number),
        order_date: String(ord.order_date),
        customer_name: String(ord.customer_name ?? ""),
        status_enum: String(ord.status_enum ?? "pending"),
        preparation_status: ord.preparation_status as OrderPreparationStatus,
        currency: String(ord.currency ?? "CLP"),
        variant_sku: String(it.sku ?? vInfo?.sku ?? ""),
        variant_option: String(it.variant_option ?? vInfo?.option ?? "Estándar"),
        quantity: Number(it.quantity ?? 0),
        unit_price: Number(it.unit_price ?? 0),
        allocated_qty: Number(it.allocated_qty ?? 0),
        dispatched_qty: Number(it.dispatched_qty ?? 0),
        lot_codes: lotCodesByOrderItem.get(String(it.id)) ?? [],
      };
    })
    .filter((row): row is ProductRelatedOrderRow => row !== null)
    .sort((a, b) => b.order_date.localeCompare(a.order_date));

  return NextResponse.json({
    product,
    lots: productLots,
    movements: productMovements,
    orders: productOrders,
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      {
        error:
          "Solo Administrador o Encargado de inventario pueden editar parámetros corporativos de variantes.",
      },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateVariantCorporateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();
  const { variant_id, ...updates } = parsed.data;

  const { data: beforeRow } = await supabase
    .from("jumpseller_variants")
    .select("id, min_stock, track_lots, cost")
    .eq("id", variant_id)
    .eq("product_id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!beforeRow) {
    return NextResponse.json(
      { error: "Variante no encontrada." },
      { status: 404 }
    );
  }

  const { data: updated, error } = await supabase
    .from("jumpseller_variants")
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq("id", variant_id)
    .eq("organization_id", orgId)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || "No se pudo actualizar la variante." },
      { status: 400 }
    );
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "update_variant_corporate_config",
    entity_type: "jumpseller_variant",
    entity_id: variant_id,
    before_data: beforeRow,
    after_data: updates,
  });

  return NextResponse.json({ ok: true, variant: updated });
}
