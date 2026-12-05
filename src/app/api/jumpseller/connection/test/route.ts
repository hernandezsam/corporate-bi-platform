import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import {
  fetchJumpsellerLocations,
  fetchJumpsellerOrdersCount,
  fetchJumpsellerProductsCount,
  fetchJumpsellerStoreInfo,
  hasJumpsellerCredentials,
} from "@/lib/jumpseller/client";
import type { JumpsellerConnectionTestResult } from "@/types/jumpseller";

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!hasJumpsellerRole(auth.session.jumpsellerRole, ["admin"])) {
    return NextResponse.json(
      { error: "Solo administradores pueden probar la conexión con Jumpseller." },
      { status: 403 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, true);
  const supabase = await createServerSupabaseClient();
  const checkedAt = new Date().toISOString();

  if (!hasJumpsellerCredentials()) {
    const result: JumpsellerConnectionTestResult = {
      ok: false,
      checked_at: checkedAt,
      error:
        "Faltan las variables de entorno JUMPSELLER_LOGIN y JUMPSELLER_AUTHTOKEN en el servidor.",
    };
    return NextResponse.json(result, { status: 200 });
  }

  try {
    const [storeInfo, productsCount, ordersCount, locResult] =
      await Promise.all([
        fetchJumpsellerStoreInfo(),
        fetchJumpsellerProductsCount(),
        fetchJumpsellerOrdersCount(),
        fetchJumpsellerLocations(),
      ]);

    const storeName = storeInfo.name?.trim() || store.store_name;
    const storeUrl = storeInfo.url?.trim() || store.store_url;
    const currency = storeInfo.currency?.trim() || store.currency;
    const storeCode = storeInfo.code?.trim() || store.store_code;

    if (store.id) {
      await supabase
        .from("jumpseller_stores")
        .update({
          store_name: storeName,
          store_url: storeUrl,
          currency,
          multi_location_enabled:
            locResult.supported && locResult.locations.length > 0,
          last_connection_check_at: checkedAt,
          last_connection_status: "connected",
          last_connection_message: `Conectado a ${storeName} (${productsCount ?? 0} productos, ${ordersCount ?? 0} pedidos).`,
          updated_at: checkedAt,
        })
        .eq("id", store.id);

      await supabase.from("jumpseller_sync_logs").insert({
        organization_id: orgId,
        store_id: store.id,
        sync_type: "connection_test",
        trigger_source: "manual",
        status: "success",
        items_processed: productsCount ?? 0,
        items_failed: 0,
        details: {
          store_code: storeCode,
          currency,
          products_count: productsCount,
          orders_count: ordersCount,
          multi_location_supported: locResult.supported,
          locations_count: locResult.locations.length,
        },
        triggered_by: auth.session.userId,
        started_at: checkedAt,
        finished_at: new Date().toISOString(),
      });
    }

    const result: JumpsellerConnectionTestResult = {
      ok: true,
      checked_at: checkedAt,
      store: {
        code: storeCode,
        name: storeName,
        url: storeUrl,
        currency,
      },
      counts: {
        products: productsCount,
        orders: ordersCount,
      },
      locations: {
        supported: locResult.supported,
        count: locResult.locations.length,
        items: locResult.locations.map((l) => ({ id: l.id, name: l.name })),
      },
    };

    return NextResponse.json(result);
  } catch (err) {
    const errorMsg =
      err instanceof Error
        ? err.message
        : "No fue posible conectar con la API de Jumpseller.";

    if (store.id) {
      await supabase
        .from("jumpseller_stores")
        .update({
          last_connection_check_at: checkedAt,
          last_connection_status: "error",
          last_connection_message: errorMsg.slice(0, 300),
          updated_at: checkedAt,
        })
        .eq("id", store.id);

      await supabase.from("jumpseller_sync_logs").insert({
        organization_id: orgId,
        store_id: store.id,
        sync_type: "connection_test",
        trigger_source: "manual",
        status: "error",
        items_processed: 0,
        items_failed: 1,
        error_message: errorMsg.slice(0, 500),
        triggered_by: auth.session.userId,
        started_at: checkedAt,
        finished_at: new Date().toISOString(),
      });
    }

    const result: JumpsellerConnectionTestResult = {
      ok: false,
      checked_at: checkedAt,
      error: errorMsg,
    };
    return NextResponse.json(result, { status: 200 });
  }
}
