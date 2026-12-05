import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { JumpsellerResolvedCredentials } from "./credentials";
import {
  fetchAllJumpsellerProducts,
  fetchJumpsellerLocations,
  fetchJumpsellerStoreInfo,
  type JumpsellerApiProduct,
} from "./client";
import type {
  InventoryLocation,
  InventorySettings,
  JumpsellerStore,
} from "@/types/jumpseller";

function toNum(value: number | string | null | undefined, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNum(
  value: number | string | null | undefined
): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function extractBrand(p: JumpsellerApiProduct): string {
  if (p.brand && typeof p.brand === "string" && p.brand.trim()) {
    return p.brand.trim();
  }
  const brandField = (p.fields ?? []).find((f) =>
    /^(marca|brand)$/i.test(String(f.label ?? "").trim())
  );
  return brandField?.value?.trim() ?? "";
}

function formatOptionSummary(
  options?: { name?: string; value?: string }[]
): string {
  if (!Array.isArray(options) || options.length === 0) return "Estándar";
  const parts = options
    .map((o) => {
      const v = String(o.value ?? "").trim();
      const n = String(o.name ?? "").trim();
      if (!v) return "";
      return n ? `${n}: ${v}` : v;
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Estándar";
}

export interface SyncProductsSummary {
  syncLogId: string;
  status: "success" | "partial" | "error";
  productsSynced: number;
  variantsSynced: number;
  locationsSynced: number;
  itemsFailed: number;
  multiLocationEnabled: boolean;
  errorMessage?: string;
}

/**
 * Sincronización de lectura de catálogo y variantes desde Jumpseller.
 * Regla de integridad:
 * - Actualiza catálogo maestro, variantes y published_qty en inventory_balances.
 * - NUNCA sobrescribe physical_qty, reserved_qty ni blocked_qty corporativos.
 */
export async function syncJumpsellerProducts(params: {
  organizationId: string;
  store: JumpsellerStore;
  settings: InventorySettings;
  credentials: JumpsellerResolvedCredentials;
  userId: string;
  triggerSource?: "manual" | "webhook" | "scheduled";
}): Promise<SyncProductsSummary> {
  const {
    organizationId,
    store,
    settings,
    credentials,
    userId,
    triggerSource = "manual",
  } = params;

  const supabase = await createServerSupabaseClient();
  const startedAt = new Date().toISOString();

  const { data: logRow, error: logErr } = await supabase
    .from("jumpseller_sync_logs")
    .insert({
      organization_id: organizationId,
      store_id: store.id,
      sync_type: "products",
      trigger_source: triggerSource,
      status: "running",
      triggered_by: userId,
      started_at: startedAt,
    })
    .select("id")
    .single();

  if (logErr || !logRow) {
    throw new Error(
      logErr?.message || "No se pudo inicializar el log de sincronización."
    );
  }

  const syncLogId = String(logRow.id);
  let productsSynced = 0;
  let variantsSynced = 0;
  let locationsSynced = 0;
  let itemsFailed = 0;
  let multiLocationEnabled = store.multi_location_enabled;

  try {
    // 1. Metadata actualizada de la tienda
    const storeInfo = await fetchJumpsellerStoreInfo(credentials);
    const locResult = await fetchJumpsellerLocations(credentials);
    multiLocationEnabled = locResult.supported && locResult.locations.length > 0;

    await supabase
      .from("jumpseller_stores")
      .update({
        store_name: storeInfo.name?.trim() || store.store_name,
        store_url: storeInfo.url?.trim() || store.store_url,
        currency: storeInfo.currency?.trim() || store.currency,
        multi_location_enabled: multiLocationEnabled,
        last_connection_check_at: new Date().toISOString(),
        last_connection_status: "connected",
        last_connection_message: "Conexión verificada durante sincronización de catálogo.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", store.id)
      .eq("organization_id", organizationId);

    // 2. Ubicaciones de inventario
    const { data: existingLocs } = await supabase
      .from("inventory_locations")
      .select("*")
      .eq("store_id", store.id)
      .eq("organization_id", organizationId);

    const locByJsId = new Map<number, InventoryLocation>();
    let defaultLoc = (existingLocs ?? []).find((l) => l.is_default) as
      | InventoryLocation
      | undefined;

    for (const l of (existingLocs ?? []) as InventoryLocation[]) {
      if (l.jumpseller_location_id !== null) {
        locByJsId.set(Number(l.jumpseller_location_id), l);
      }
    }

    if (locResult.supported && locResult.locations.length > 0) {
      for (const jsLoc of locResult.locations) {
        const existing = locByJsId.get(jsLoc.id);
        if (existing) {
          await supabase
            .from("inventory_locations")
            .update({
              name: jsLoc.name || existing.name,
              active: true,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
          locationsSynced++;
        } else {
          const { data: inserted } = await supabase
            .from("inventory_locations")
            .insert({
              organization_id: organizationId,
              store_id: store.id,
              jumpseller_location_id: jsLoc.id,
              code: `JS-${jsLoc.id}`,
              name: jsLoc.name || `Ubicación ${jsLoc.id}`,
              is_default: !defaultLoc,
              active: true,
            })
            .select("*")
            .single();
          if (inserted) {
            const locObj = inserted as InventoryLocation;
            locByJsId.set(jsLoc.id, locObj);
            if (!defaultLoc) defaultLoc = locObj;
            locationsSynced++;
          }
        }
      }
    }

    if (!defaultLoc) {
      const { data: insertedDef } = await supabase
        .from("inventory_locations")
        .upsert(
          {
            organization_id: organizationId,
            store_id: store.id,
            code: "PRINCIPAL",
            name: "Bodega Principal",
            is_default: true,
            active: true,
          },
          { onConflict: "store_id,code" }
        )
        .select("*")
        .single();
      if (insertedDef) defaultLoc = insertedDef as InventoryLocation;
    }

    if (!defaultLoc) {
      throw new Error("No se pudo resolver la ubicación principal de inventario.");
    }

    // 3. Descarga paginada del catálogo desde Jumpseller
    const apiProducts = await fetchAllJumpsellerProducts(credentials, 50);
    const nowIso = new Date().toISOString();

    for (const p of apiProducts) {
      try {
        const categories = Array.isArray(p.categories)
          ? p.categories.map((c) => ({
              id: c.id,
              name: String(c.name ?? "").trim(),
            }))
          : [];
        const categoryName =
          categories.find((c) => c.name)?.name || "Sin categoría";

        const images = Array.isArray(p.images)
          ? p.images
              .filter((img) => Boolean(img?.url))
              .map((img) => ({
                id: img.id,
                url: String(img.url),
                position: img.position,
              }))
          : [];
        const imageUrl = images[0]?.url ?? null;

        const apiVariants = Array.isArray(p.variants) ? p.variants : [];
        const hasVariants = apiVariants.length > 0;
        const productStock = hasVariants
          ? apiVariants.reduce((sum, v) => sum + toNum(v.stock, 0), 0)
          : toNum(p.stock ?? p.qty, 0);

        const { data: savedProd, error: prodErr } = await supabase
          .from("jumpseller_products")
          .upsert(
            {
              organization_id: organizationId,
              store_id: store.id,
              jumpseller_product_id: p.id,
              name: String(p.name || `Producto #${p.id}`).trim(),
              description: String(p.description ?? ""),
              permalink: String(p.permalink ?? ""),
              sku: String(p.sku ?? "").trim(),
              category_name: categoryName,
              categories_json: categories,
              brand: extractBrand(p),
              image_url: imageUrl,
              images_json: images,
              price: toNum(p.price, 0),
              compare_at_price: toNullableNum(p.compare_at_price),
              cost: toNullableNum(p.cost_per_item),
              status: String(p.status || "available").toLowerCase(),
              stock_unlimited: Boolean(p.stock_unlimited),
              published_stock: productStock,
              has_variants: hasVariants,
              raw_payload: p as unknown as Record<string, unknown>,
              synced_at: nowIso,
              updated_at: nowIso,
            },
            { onConflict: "store_id,jumpseller_product_id" }
          )
          .select("id")
          .single();

        if (prodErr || !savedProd) {
          itemsFailed++;
          continue;
        }

        const productId = String(savedProd.id);
        productsSynced++;

        // 4. Sincronización a nivel de Variante / SKU
        const syncedVariantTargets: {
          variantId: string;
          publishedStock: number;
          locations?: { id: number; stock?: number }[];
        }[] = [];

        if (hasVariants) {
          // Desactivar variante sintética previa si ahora el producto tiene variantes reales
          await supabase
            .from("jumpseller_variants")
            .update({ active: false, updated_at: nowIso })
            .eq("product_id", productId)
            .eq("is_default", true);

          for (const v of apiVariants) {
            const vStock = toNum(v.stock, 0);
            const vPrice = toNum(v.price ?? p.price, 0);
            const vCost = toNullableNum(v.cost_per_item ?? p.cost_per_item);

            const { data: existingVar } = await supabase
              .from("jumpseller_variants")
              .select("id, min_stock, track_lots")
              .eq("store_id", store.id)
              .eq("jumpseller_variant_id", v.id)
              .maybeSingle();

            if (existingVar) {
              await supabase
                .from("jumpseller_variants")
                .update({
                  product_id: productId,
                  sku: String(v.sku ?? p.sku ?? "").trim(),
                  barcode: String(v.barcode ?? "").trim(),
                  option_summary: formatOptionSummary(v.options),
                  options_json: v.options ?? [],
                  price: vPrice,
                  compare_at_price: toNullableNum(v.compare_at_price),
                  cost: vCost,
                  published_stock: vStock,
                  stock_unlimited: Boolean(
                    v.stock_unlimited ?? p.stock_unlimited
                  ),
                  active: true,
                  raw_payload: v as unknown as Record<string, unknown>,
                  synced_at: nowIso,
                  updated_at: nowIso,
                })
                .eq("id", existingVar.id);

              syncedVariantTargets.push({
                variantId: String(existingVar.id),
                publishedStock: vStock,
                locations: v.locations,
              });
              variantsSynced++;
            } else {
              const { data: insertedVar } = await supabase
                .from("jumpseller_variants")
                .insert({
                  organization_id: organizationId,
                  store_id: store.id,
                  product_id: productId,
                  jumpseller_variant_id: v.id,
                  is_default: false,
                  sku: String(v.sku ?? p.sku ?? "").trim(),
                  barcode: String(v.barcode ?? "").trim(),
                  option_summary: formatOptionSummary(v.options),
                  options_json: v.options ?? [],
                  price: vPrice,
                  compare_at_price: toNullableNum(v.compare_at_price),
                  cost: vCost,
                  published_stock: vStock,
                  stock_unlimited: Boolean(
                    v.stock_unlimited ?? p.stock_unlimited
                  ),
                  min_stock: settings.default_min_stock,
                  track_lots: true,
                  active: true,
                  raw_payload: v as unknown as Record<string, unknown>,
                  synced_at: nowIso,
                  updated_at: nowIso,
                })
                .select("id")
                .single();

              if (insertedVar) {
                syncedVariantTargets.push({
                  variantId: String(insertedVar.id),
                  publishedStock: vStock,
                  locations: v.locations,
                });
                variantsSynced++;
              }
            }
          }
        } else {
          // Producto simple: variante sintética por defecto (is_default = true)
          const { data: existingDef } = await supabase
            .from("jumpseller_variants")
            .select("id")
            .eq("product_id", productId)
            .eq("is_default", true)
            .maybeSingle();

          if (existingDef) {
            await supabase
              .from("jumpseller_variants")
              .update({
                sku: String(p.sku ?? "").trim(),
                barcode: String(p.barcode ?? "").trim(),
                option_summary: "Estándar",
                price: toNum(p.price, 0),
                compare_at_price: toNullableNum(p.compare_at_price),
                cost: toNullableNum(p.cost_per_item),
                published_stock: productStock,
                stock_unlimited: Boolean(p.stock_unlimited),
                active: true,
                synced_at: nowIso,
                updated_at: nowIso,
              })
              .eq("id", existingDef.id);

            syncedVariantTargets.push({
              variantId: String(existingDef.id),
              publishedStock: productStock,
              locations: p.locations,
            });
            variantsSynced++;
          } else {
            const { data: insertedDef } = await supabase
              .from("jumpseller_variants")
              .insert({
                organization_id: organizationId,
                store_id: store.id,
                product_id: productId,
                jumpseller_variant_id: null,
                is_default: true,
                sku: String(p.sku ?? "").trim(),
                barcode: String(p.barcode ?? "").trim(),
                option_summary: "Estándar",
                options_json: [],
                price: toNum(p.price, 0),
                compare_at_price: toNullableNum(p.compare_at_price),
                cost: toNullableNum(p.cost_per_item),
                published_stock: productStock,
                stock_unlimited: Boolean(p.stock_unlimited),
                min_stock: settings.default_min_stock,
                track_lots: true,
                active: true,
                synced_at: nowIso,
                updated_at: nowIso,
              })
              .select("id")
              .single();

            if (insertedDef) {
              syncedVariantTargets.push({
                variantId: String(insertedDef.id),
                publishedStock: productStock,
                locations: p.locations,
              });
              variantsSynced++;
            }
          }
        }

        // 5. Actualizar SOLO published_qty en inventory_balances (nunca pisa physical_qty)
        for (const target of syncedVariantTargets) {
          const perLoc =
            multiLocationEnabled &&
            Array.isArray(target.locations) &&
            target.locations.length > 0
              ? target.locations
                  .map((l) => {
                    const mapped = locByJsId.get(l.id);
                    return mapped
                      ? { locationId: mapped.id, qty: toNum(l.stock, 0) }
                      : null;
                  })
                  .filter(
                    (x): x is { locationId: string; qty: number } => x !== null
                  )
              : [{ locationId: defaultLoc.id, qty: target.publishedStock }];

          for (const entry of perLoc) {
            const { data: existingBal } = await supabase
              .from("inventory_balances")
              .select("id")
              .eq("variant_id", target.variantId)
              .eq("location_id", entry.locationId)
              .maybeSingle();

            if (existingBal) {
              await supabase
                .from("inventory_balances")
                .update({
                  published_qty: entry.qty,
                  last_reconciled_at: nowIso,
                  updated_at: nowIso,
                })
                .eq("id", existingBal.id);
            } else {
              await supabase.from("inventory_balances").insert({
                organization_id: organizationId,
                variant_id: target.variantId,
                location_id: entry.locationId,
                physical_qty: 0,
                reserved_qty: 0,
                blocked_qty: 0,
                published_qty: entry.qty,
                last_reconciled_at: nowIso,
              });
            }
          }
        }
      } catch {
        itemsFailed++;
      }
    }

    const finalStatus: "success" | "partial" =
      itemsFailed > 0 ? "partial" : "success";
    const finishedAt = new Date().toISOString();

    await supabase
      .from("jumpseller_stores")
      .update({
        last_products_sync_at: finishedAt,
        updated_at: finishedAt,
      })
      .eq("id", store.id);

    await supabase
      .from("jumpseller_sync_logs")
      .update({
        status: finalStatus,
        items_processed: productsSynced,
        items_failed: itemsFailed,
        details: {
          products_synced: productsSynced,
          variants_synced: variantsSynced,
          locations_synced: locationsSynced,
          multi_location_enabled: multiLocationEnabled,
        },
        finished_at: finishedAt,
      })
      .eq("id", syncLogId);

    await supabase.from("inventory_audit_logs").insert({
      organization_id: organizationId,
      actor_id: userId,
      action: "sync_products_catalog",
      entity_type: "jumpseller_store",
      entity_id: store.id,
      after_data: {
        status: finalStatus,
        products_synced: productsSynced,
        variants_synced: variantsSynced,
        items_failed: itemsFailed,
      },
    });

    return {
      syncLogId,
      status: finalStatus,
      productsSynced,
      variantsSynced,
      locationsSynced,
      itemsFailed,
      multiLocationEnabled,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error
        ? err.message
        : "Error inesperado al sincronizar catálogo Jumpseller.";
    const finishedAt = new Date().toISOString();

    await supabase
      .from("jumpseller_sync_logs")
      .update({
        status: "error",
        items_processed: productsSynced,
        items_failed: itemsFailed + 1,
        error_message: errorMessage,
        finished_at: finishedAt,
      })
      .eq("id", syncLogId);

    await supabase
      .from("jumpseller_stores")
      .update({
        last_connection_check_at: finishedAt,
        last_connection_status: "error",
        last_connection_message: errorMessage.slice(0, 300),
        updated_at: finishedAt,
      })
      .eq("id", store.id);

    throw err;
  }
}
