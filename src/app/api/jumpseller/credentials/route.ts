import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import {
  deleteStoreCredentials,
  resolveStoreCredentials,
  saveStoreCredentials,
} from "@/lib/jumpseller/credentials";
import {
  fetchJumpsellerLocations,
  fetchJumpsellerOrdersCount,
  fetchJumpsellerProductsCount,
  fetchJumpsellerStoreInfo,
} from "@/lib/jumpseller/client";
import type { JumpsellerConnectionTestResult } from "@/types/jumpseller";

const saveCredentialsSchema = z.object({
  login: z.string().trim().min(2, "Ingresa el API Login de Jumpseller.").max(200),
  authtoken: z
    .string()
    .trim()
    .min(6, "Ingresa el Auth Token de Jumpseller.")
    .max(300),
  hooks_token: z.string().trim().max(300).optional(),
  test_after_save: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!hasJumpsellerRole(auth.session.jumpsellerRole, ["admin"])) {
    return NextResponse.json(
      {
        error:
          "Solo administradores pueden guardar credenciales de conexión con Jumpseller.",
      },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = saveCredentialsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Credenciales inválidas." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, true);
  if (!store.id) {
    return NextResponse.json(
      { error: "No se pudo inicializar la tienda Jumpseller de esta empresa." },
      { status: 400 }
    );
  }

  try {
    const status = await saveStoreCredentials({
      organizationId: orgId,
      storeId: store.id,
      login: parsed.data.login,
      authtoken: parsed.data.authtoken,
      hooksToken:
        parsed.data.hooks_token && parsed.data.hooks_token.length > 0
          ? parsed.data.hooks_token
          : undefined,
      userId: auth.session.userId,
    });

    let testResult: JumpsellerConnectionTestResult | null = null;
    if (parsed.data.test_after_save) {
      const creds = await resolveStoreCredentials(orgId, store.id);
      const checkedAt = new Date().toISOString();
      const supabase = await createServerSupabaseClient();

      if (creds) {
        try {
          const [storeInfo, productsCount, ordersCount, locResult] =
            await Promise.all([
              fetchJumpsellerStoreInfo(creds),
              fetchJumpsellerProductsCount(creds),
              fetchJumpsellerOrdersCount(creds),
              fetchJumpsellerLocations(creds),
            ]);

          const storeName = storeInfo.name?.trim() || store.store_name;
          const storeUrl = storeInfo.url?.trim() || store.store_url;
          const currency = storeInfo.currency?.trim() || store.currency;
          const storeCode = storeInfo.code?.trim() || store.store_code;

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

          testResult = {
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
              items: locResult.locations.map((l) => ({
                id: l.id,
                name: l.name,
              })),
            },
          };
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : "Credenciales guardadas, pero la prueba de conexión falló.";
          await supabase
            .from("jumpseller_stores")
            .update({
              last_connection_check_at: checkedAt,
              last_connection_status: "error",
              last_connection_message: msg.slice(0, 300),
              updated_at: checkedAt,
            })
            .eq("id", store.id);
          testResult = {
            ok: false,
            checked_at: checkedAt,
            error: msg,
          };
        }
      }
    }

    return NextResponse.json({
      ok: true,
      credentialsStatus: status,
      testResult,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "No se pudieron guardar las credenciales cifradas.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!hasJumpsellerRole(auth.session.jumpsellerRole, ["admin"])) {
    return NextResponse.json(
      {
        error:
          "Solo administradores pueden eliminar credenciales de conexión.",
      },
      { status: 403 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, false);
  if (!store.id) {
    return NextResponse.json({ ok: true });
  }

  try {
    await deleteStoreCredentials({
      organizationId: orgId,
      storeId: store.id,
      userId: auth.session.userId,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "No se pudieron eliminar las credenciales.",
      },
      { status: 500 }
    );
  }
}
