import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { JumpsellerResolvedCredentials } from "./credentials";
import {
  fetchAllJumpsellerOrders,
  type JumpsellerApiOrder,
} from "./client";
import type { JumpsellerStore } from "@/types/jumpseller";

function toNum(v: number | string | null | undefined, fallback = 0): number {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeStatusEnum(o: JumpsellerApiOrder): string {
  const raw = String(o.status_enum || o.status || "pending")
    .trim()
    .toLowerCase();
  if (raw.includes("paid") || raw.includes("pagad")) return "paid";
  if (raw.includes("cancel") || raw.includes("anulad")) return "canceled";
  if (raw.includes("abandon")) return "abandoned";
  if (raw.includes("created") || raw.includes("open") || raw.includes("abiert")) {
    return "created";
  }
  return "pending";
}

function buildCustomerName(o: JumpsellerApiOrder): string {
  const c = o.customer;
  if (c?.fullname && c.fullname.trim()) return c.fullname.trim();
  const cJoin = [c?.name, c?.surname].filter(Boolean).join(" ").trim();
  if (cJoin) return cJoin;
  const s = o.shipping_address;
  const sJoin = [s?.name, s?.surname].filter(Boolean).join(" ").trim();
  return sJoin || "Cliente sin nombre";
}

interface VariantLookupMaps {
  byJsVariantId: Map<number, { id: string; option: string }>;
  defaultByJsProductId: Map<number, { id: string; option: string }>;
  bySku: Map<string, { id: string; option: string }>;
}

/**
 * Carga paginada (superando el límite de 1,000 filas por consulta) del mapa de variantes
 * para vincular ítems de pedidos por jumpseller_variant_id -> jumpseller_product_id -> sku.
 */
export async function buildVariantLookupMaps(
  supabase: SupabaseClient,
  organizationId: string,
  storeId: string
): Promise<VariantLookupMaps> {
  const byJsVariantId = new Map<number, { id: string; option: string }>();
  const defaultByJsProductId = new Map<number, { id: string; option: string }>();
  const bySku = new Map<string, { id: string; option: string }>();

  const prodJsIdByUuid = new Map<string, number>();
  for (let from = 0; from < 20_000; from += 1000) {
    const { data: prods } = await supabase
      .from("jumpseller_products")
      .select("id, jumpseller_product_id")
      .eq("organization_id", organizationId)
      .eq("store_id", storeId)
      .range(from, from + 999);
    if (!prods || prods.length === 0) break;
    for (const p of prods) {
      prodJsIdByUuid.set(String(p.id), Number(p.jumpseller_product_id));
    }
    if (prods.length < 1000) break;
  }

  for (let from = 0; from < 25_000; from += 1000) {
    const { data: vars } = await supabase
      .from("jumpseller_variants")
      .select("id, product_id, jumpseller_variant_id, is_default, sku, option_summary")
      .eq("organization_id", organizationId)
      .eq("store_id", storeId)
      .eq("active", true)
      .range(from, from + 999);
    if (!vars || vars.length === 0) break;
    for (const v of vars) {
      const entry = {
        id: String(v.id),
        option: String(v.option_summary || "Estándar"),
      };
      if (v.jumpseller_variant_id !== null && v.jumpseller_variant_id !== undefined) {
        byJsVariantId.set(Number(v.jumpseller_variant_id), entry);
      }
      if (v.is_default) {
        const jsPid = prodJsIdByUuid.get(String(v.product_id));
        if (jsPid) defaultByJsProductId.set(jsPid, entry);
      }
      const skuClean = String(v.sku ?? "").trim().toLowerCase();
      if (skuClean && !bySku.has(skuClean)) {
        bySku.set(skuClean, entry);
      }
    }
    if (vars.length < 1000) break;
  }

  return { byJsVariantId, defaultByJsProductId, bySku };
}

/**
 * Upsert idempotente de un pedido Jumpseller y sus ítems.
 * Nunca sobrescribe asignaciones/despachos FEFO ya registrados ni duplica descuentos.
 */
export async function upsertSingleJumpsellerOrder(params: {
  supabase: SupabaseClient;
  organizationId: string;
  storeId: string;
  defaultCurrency: string;
  order: JumpsellerApiOrder;
  lookup: VariantLookupMaps;
}): Promise<{ orderUuid: string; isNew: boolean; statusEnum: string }> {
  const { supabase, organizationId, storeId, defaultCurrency, order, lookup } =
    params;
  const nowIso = new Date().toISOString();
  const statusEnum = normalizeStatusEnum(order);
  const orderNumber = `#${order.id}`;

  const { data: existing } = await supabase
    .from("sales_orders")
    .select("id, preparation_status, restock_processed")
    .eq("store_id", storeId)
    .eq("jumpseller_order_id", order.id)
    .maybeSingle();

  const initialPrepStatus =
    statusEnum === "canceled" || statusEnum === "abandoned"
      ? "canceled"
      : existing?.preparation_status ?? "pending";

  const orderPayload = {
    organization_id: organizationId,
    store_id: storeId,
    jumpseller_order_id: order.id,
    order_number: orderNumber,
    order_date: order.created_at || nowIso,
    customer_name: buildCustomerName(order),
    customer_email: String(order.customer?.email ?? "").trim(),
    customer_phone: String(
      order.customer?.phone ?? order.shipping_address?.phone ?? ""
    ).trim(),
    shipping_address: (order.shipping_address ?? {}) as Record<string, unknown>,
    payment_status: String(order.status ?? statusEnum),
    status_enum: statusEnum,
    preparation_status: existing ? existing.preparation_status : initialPrepStatus,
    fulfillment_status: String(order.fulfillment_status ?? "Unfulfilled"),
    shipping_status: order.shipping_required === false ? "No requiere envío" : String(order.fulfillment_status ?? "Pendiente"),
    shipping_method_name: String(order.shipping_method_name ?? ""),
    shipping_price: toNum(order.shipping_price, 0),
    subtotal: toNum(order.subtotal ?? order.total, 0),
    total_amount: toNum(order.total, 0),
    currency: String(order.currency || defaultCurrency || "CLP"),
    raw_payload: order as unknown as Record<string, unknown>,
    synced_at: nowIso,
    updated_at: nowIso,
  };

  let orderUuid: string;
  const isNew = !existing;

  if (existing) {
    orderUuid = String(existing.id);
    await supabase
      .from("sales_orders")
      .update(orderPayload)
      .eq("id", orderUuid);
  } else {
    const { data: inserted, error: insErr } = await supabase
      .from("sales_orders")
      .insert(orderPayload)
      .select("id")
      .single();
    if (insErr || !inserted) {
      throw new Error(insErr?.message || `No se pudo insertar pedido #${order.id}`);
    }
    orderUuid = String(inserted.id);
  }

  // Insertar ítems solo si el pedido aún no tiene ítems cargados (preserva reservas/asignaciones)
  const { count: existingItemsCount } = await supabase
    .from("sales_order_items")
    .select("id", { count: "exact", head: true })
    .eq("sales_order_id", orderUuid);

  if (!existingItemsCount || existingItemsCount === 0) {
    const lineItems = (order.products ?? [])
      .map((item) => {
        const qty = toNum(item.qty ?? item.quantity, 0);
        if (qty <= 0) return null;
        const jsVarId = item.variant_id ? Number(item.variant_id) : null;
        const jsProdId = item.id ? Number(item.id) : null;
        const sku = String(item.sku ?? "").trim();

        const matched =
          (jsVarId ? lookup.byJsVariantId.get(jsVarId) : undefined) ||
          (jsProdId ? lookup.defaultByJsProductId.get(jsProdId) : undefined) ||
          (sku ? lookup.bySku.get(sku.toLowerCase()) : undefined);

        return {
          organization_id: organizationId,
          sales_order_id: orderUuid,
          variant_id: matched?.id ?? null,
          jumpseller_product_id: jsProdId,
          jumpseller_variant_id: jsVarId,
          sku,
          product_name: String(item.name || "Producto").trim(),
          variant_option: matched?.option ?? "Estándar",
          quantity: qty,
          unit_price: toNum(item.price, 0),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (lineItems.length > 0) {
      await supabase.from("sales_order_items").insert(lineItems);
    }
  }

  // Generar alerta de pedido pagado pendiente de preparación
  if (
    statusEnum === "paid" &&
    (!existing ||
      existing.preparation_status === "pending" ||
      existing.preparation_status === "reserved")
  ) {
    await supabase.from("inventory_alerts").upsert(
      {
        organization_id: organizationId,
        alert_type: "pending_order",
        severity: "warning",
        reference_id: orderUuid,
        title: `Pedido pagado pendiente de preparación: ${orderNumber}`,
        message: `Cliente: ${orderPayload.customer_name} · Total: ${orderPayload.currency} ${orderPayload.total_amount}. Asigna lotes FEFO y confirma despacho.`,
        dedupe_key: `pending_order:${orderUuid}`,
        status: "open",
        updated_at: nowIso,
      },
      { onConflict: "organization_id,dedupe_key", ignoreDuplicates: true }
    );
  }

  return { orderUuid, isNew, statusEnum };
}

export interface SyncOrdersSummary {
  syncLogId: string;
  status: "success" | "partial" | "error";
  ordersSynced: number;
  ordersCreated: number;
  itemsFailed: number;
  mode: "incremental" | "full";
}

export async function syncJumpsellerOrders(params: {
  organizationId: string;
  store: JumpsellerStore;
  credentials: JumpsellerResolvedCredentials;
  userId: string;
  fullSync?: boolean;
  triggerSource?: "manual" | "webhook" | "scheduled";
}): Promise<SyncOrdersSummary> {
  const {
    organizationId,
    store,
    credentials,
    userId,
    fullSync = false,
    triggerSource = "manual",
  } = params;

  const supabase = await createServerSupabaseClient();
  const startedAt = new Date().toISOString();

  const { data: logRow, error: logErr } = await supabase
    .from("jumpseller_sync_logs")
    .insert({
      organization_id: organizationId,
      store_id: store.id,
      sync_type: "orders",
      trigger_source: triggerSource,
      status: "running",
      triggered_by: userId,
      started_at: startedAt,
    })
    .select("id")
    .single();

  if (logErr || !logRow) {
    throw new Error(
      logErr?.message || "No se pudo crear el log de sincronización de pedidos."
    );
  }

  const syncLogId = String(logRow.id);
  let ordersSynced = 0;
  let ordersCreated = 0;
  let itemsFailed = 0;

  try {
    let afterId: number | null = null;
    if (!fullSync) {
      const { data: latest } = await supabase
        .from("sales_orders")
        .select("jumpseller_order_id")
        .eq("store_id", store.id)
        .eq("organization_id", organizationId)
        .order("jumpseller_order_id", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latest?.jumpseller_order_id) {
        afterId = Number(latest.jumpseller_order_id);
      }
    }

    const lookup = await buildVariantLookupMaps(
      supabase,
      organizationId,
      store.id
    );

    const apiOrders = await fetchAllJumpsellerOrders(credentials, {
      afterId,
      maxPages: fullSync ? 20 : 10,
    });

    for (const o of apiOrders) {
      try {
        const res = await upsertSingleJumpsellerOrder({
          supabase,
          organizationId,
          storeId: store.id,
          defaultCurrency: store.currency,
          order: o,
          lookup,
        });
        ordersSynced++;
        if (res.isNew) ordersCreated++;
      } catch {
        itemsFailed++;
      }
    }

    const finalStatus: "success" | "partial" =
      itemsFailed > 0 ? "partial" : "success";
    const finishedAt = new Date().toISOString();

    await supabase
      .from("jumpseller_stores")
      .update({ last_orders_sync_at: finishedAt, updated_at: finishedAt })
      .eq("id", store.id);

    await supabase
      .from("jumpseller_sync_logs")
      .update({
        status: finalStatus,
        items_processed: ordersSynced,
        items_failed: itemsFailed,
        details: {
          mode: afterId ? "incremental" : "full",
          after_id: afterId,
          orders_synced: ordersSynced,
          orders_created: ordersCreated,
        },
        finished_at: finishedAt,
      })
      .eq("id", syncLogId);

    await supabase.from("inventory_audit_logs").insert({
      organization_id: organizationId,
      actor_id: userId,
      action: "sync_sales_orders",
      entity_type: "jumpseller_store",
      entity_id: store.id,
      after_data: {
        mode: afterId ? "incremental" : "full",
        orders_synced: ordersSynced,
        orders_created: ordersCreated,
        items_failed: itemsFailed,
      },
    });

    return {
      syncLogId,
      status: finalStatus,
      ordersSynced,
      ordersCreated,
      itemsFailed,
      mode: afterId ? "incremental" : "full",
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Error al sincronizar pedidos.";
    await supabase
      .from("jumpseller_sync_logs")
      .update({
        status: "error",
        items_processed: ordersSynced,
        items_failed: itemsFailed + 1,
        error_message: errorMessage.slice(0, 500),
        finished_at: new Date().toISOString(),
      })
      .eq("id", syncLogId);
    throw err;
  }
}
