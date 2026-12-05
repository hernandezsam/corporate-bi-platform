import crypto from "crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { resolveStoreCredentials } from "./credentials";
import {
  buildVariantLookupMaps,
  upsertSingleJumpsellerOrder,
} from "./sync-orders";
import type { JumpsellerApiOrder, JumpsellerApiProduct } from "./client";

/**
 * Validación oficial HMAC SHA-256 de Webhooks Jumpseller.
 * Cabecera: Jumpseller-Hmac-Sha256 = Base64(HMAC-SHA256(hooks_token, raw_body))
 */
export function verifyJumpsellerWebhookHmac(
  rawBody: Buffer,
  hmacHeader: string | null,
  hooksToken: string
): boolean {
  if (!hmacHeader || !hooksToken) return false;
  const computed = crypto
    .createHmac("sha256", hooksToken)
    .update(rawBody)
    .digest("base64");

  const expectedBuf = Buffer.from(computed, "utf8");
  const receivedBuf = Buffer.from(hmacHeader.trim(), "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export interface WebhookProcessResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

export async function handleJumpsellerWebhook(params: {
  rawBody: Buffer;
  storeIdParam: string | null;
  storeCodeHeader: string | null;
  eventHeader: string | null;
  deliveryIdHeader: string | null;
  hmacHeader: string | null;
}): Promise<WebhookProcessResult> {
  const {
    rawBody,
    storeIdParam,
    storeCodeHeader,
    eventHeader,
    deliveryIdHeader,
    hmacHeader,
  } = params;

  const admin = createAdminSupabaseClient();

  // 1. Resolver tienda destino (multi-empresa) por ?store_id= o Jumpseller-Store-Code
  let storeQuery = admin
    .from("jumpseller_stores")
    .select("id, organization_id, store_code, currency, active");

  if (storeIdParam) {
    storeQuery = storeQuery.eq("id", storeIdParam);
  } else if (storeCodeHeader) {
    storeQuery = storeQuery.eq("store_code", storeCodeHeader.trim());
  } else {
    storeQuery = storeQuery.eq("active", true).limit(1);
  }

  const { data: store } = await storeQuery.maybeSingle();
  if (!store || !store.active) {
    return {
      httpStatus: 404,
      body: { error: "Tienda Jumpseller no encontrada o inactiva." },
    };
  }

  const storeId = String(store.id);
  const organizationId = String(store.organization_id);
  const creds = await resolveStoreCredentials(organizationId, storeId);
  const hooksToken = creds?.hooksToken || process.env.JUMPSELLER_HOOKS_TOKEN?.trim() || "";

  if (!hooksToken) {
    return {
      httpStatus: 503,
      body: {
        error:
          "No hay Hooks Token configurado para validar webhooks de esta tienda.",
      },
    };
  }

  // 2. Validar firma HMAC SHA-256 estricta sobre el cuerpo crudo (raw bytes)
  const hmacValid = verifyJumpsellerWebhookHmac(rawBody, hmacHeader, hooksToken);
  if (!hmacValid) {
    return {
      httpStatus: 401,
      body: { error: "Firma HMAC SHA-256 inválida." },
    };
  }

  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");
  const deliveryId =
    deliveryIdHeader?.trim() || `hash-${payloadHash.slice(0, 32)}`;
  const eventName = (eventHeader || "unknown").trim().toLowerCase();

  let parsedPayload: Record<string, unknown> = {};
  try {
    parsedPayload = JSON.parse(rawBody.toString("utf8")) as Record<
      string,
      unknown
    >;
  } catch {
    return { httpStatus: 400, body: { error: "Payload JSON inválido." } };
  }

  const orderObj = (parsedPayload.order ?? null) as JumpsellerApiOrder | null;
  const productObj = (parsedPayload.product ??
    null) as JumpsellerApiProduct | null;
  const resourceId = String(orderObj?.id ?? productObj?.id ?? "");

  // 3. Idempotencia estricta por (store_id, delivery_id)
  const { data: existingEvent } = await admin
    .from("jumpseller_webhook_events")
    .select("id, status")
    .eq("store_id", storeId)
    .eq("delivery_id", deliveryId)
    .maybeSingle();

  if (existingEvent) {
    return {
      httpStatus: 200,
      body: { ok: true, duplicate: true, event_id: existingEvent.id },
    };
  }

  const { data: insertedEvent, error: insertErr } = await admin
    .from("jumpseller_webhook_events")
    .insert({
      organization_id: organizationId,
      store_id: storeId,
      delivery_id: deliveryId,
      event_name: eventName,
      resource_id: resourceId,
      payload_hash: payloadHash,
      hmac_verified: true,
      status: "received",
      raw_payload: parsedPayload,
    })
    .select("id")
    .single();

  if (insertErr || !insertedEvent) {
    // Colisión concurrente del mismo delivery_id => idempotente
    return { httpStatus: 200, body: { ok: true, duplicate: true } };
  }

  const eventId = String(insertedEvent.id);

  try {
    // 4. Procesar según tipo de evento sin jamás sobrescribir physical_qty
    if (eventName.startsWith("order_") && orderObj && orderObj.id) {
      const lookup = await buildVariantLookupMaps(admin, organizationId, storeId);
      await upsertSingleJumpsellerOrder({
        supabase: admin,
        organizationId,
        storeId,
        defaultCurrency: String(store.currency || "CLP"),
        order: orderObj,
        lookup,
      });
    } else if (eventName.startsWith("product_") && productObj && productObj.id) {
      const nowIso = new Date().toISOString();
      if (eventName === "product_deleted") {
        await admin
          .from("jumpseller_products")
          .update({ status: "disabled", synced_at: nowIso, updated_at: nowIso })
          .eq("store_id", storeId)
          .eq("jumpseller_product_id", productObj.id);
      } else {
        // Actualizar solo stock publicado y datos de catálogo (preserva physical_qty)
        const variants = Array.isArray(productObj.variants)
          ? productObj.variants
          : [];
        const totalPub =
          variants.length > 0
            ? variants.reduce((s, v) => s + Number(v.stock ?? 0), 0)
            : Number(productObj.stock ?? productObj.qty ?? 0);

        const { data: localProd } = await admin
          .from("jumpseller_products")
          .select("id")
          .eq("store_id", storeId)
          .eq("jumpseller_product_id", productObj.id)
          .maybeSingle();

        if (localProd) {
          await admin
            .from("jumpseller_products")
            .update({
              name: productObj.name || undefined,
              price:
                productObj.price !== undefined
                  ? Number(productObj.price)
                  : undefined,
              status: productObj.status
                ? String(productObj.status).toLowerCase()
                : undefined,
              published_stock: totalPub,
              synced_at: nowIso,
              updated_at: nowIso,
            })
            .eq("id", localProd.id);

          if (variants.length > 0) {
            for (const v of variants) {
              const vStock = Number(v.stock ?? 0);
              const { data: localVar } = await admin
                .from("jumpseller_variants")
                .select("id")
                .eq("store_id", storeId)
                .eq("jumpseller_variant_id", v.id)
                .maybeSingle();
              if (localVar) {
                await admin
                  .from("jumpseller_variants")
                  .update({
                    published_stock: vStock,
                    synced_at: nowIso,
                    updated_at: nowIso,
                  })
                  .eq("id", localVar.id);
                await admin
                  .from("inventory_balances")
                  .update({
                    published_qty: vStock,
                    last_reconciled_at: nowIso,
                    updated_at: nowIso,
                  })
                  .eq("variant_id", localVar.id);
              }
            }
          } else {
            const { data: defVar } = await admin
              .from("jumpseller_variants")
              .select("id")
              .eq("product_id", localProd.id)
              .eq("is_default", true)
              .maybeSingle();
            if (defVar) {
              await admin
                .from("jumpseller_variants")
                .update({
                  published_stock: totalPub,
                  synced_at: nowIso,
                  updated_at: nowIso,
                })
                .eq("id", defVar.id);
              await admin
                .from("inventory_balances")
                .update({
                  published_qty: totalPub,
                  last_reconciled_at: nowIso,
                  updated_at: nowIso,
                })
                .eq("variant_id", defVar.id);
            }
          }
        }
      }
    }

    await admin
      .from("jumpseller_webhook_events")
      .update({ status: "processed", processed_at: new Date().toISOString() })
      .eq("id", eventId);

    return {
      httpStatus: 200,
      body: { ok: true, event_id: eventId, event: eventName },
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Error procesando webhook.";
    await admin
      .from("jumpseller_webhook_events")
      .update({
        status: "failed",
        error_message: msg.slice(0, 400),
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventId);

    // Responder 200 o 500? Respondemos 500 en fallo transitorio para que Jumpseller reintente
    return { httpStatus: 500, body: { error: msg } };
  }
}
