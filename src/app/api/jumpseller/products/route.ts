import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import { fetchAllOrgRows } from "@/lib/jumpseller/reports-engine";
import type {
  InventoryBalance,
  JumpsellerProduct,
  JumpsellerProductWithVariants,
  JumpsellerVariant,
} from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const category = (url.searchParams.get("category") || "ALL").trim();
  const status = (url.searchParams.get("status") || "ALL").trim().toLowerCase();
  const stockFilter = (url.searchParams.get("stockFilter") || "ALL").trim();

  const supabase = await createServerSupabaseClient();

  const [productsData, variantsData, balancesData, locationsRes] =
    await Promise.all([
      fetchAllOrgRows<Record<string, unknown>>(
        supabase,
        "jumpseller_products",
        orgId,
        "id, organization_id, store_id, jumpseller_product_id, name, description, permalink, sku, category_name, categories_json, brand, image_url, images_json, price, compare_at_price, cost, status, stock_unlimited, published_stock, has_variants, synced_at, updated_at"
      ),
      fetchAllOrgRows<Record<string, unknown>>(
        supabase,
        "jumpseller_variants",
        orgId,
        "id, organization_id, store_id, product_id, jumpseller_variant_id, is_default, sku, barcode, option_summary, options_json, price, compare_at_price, cost, published_stock, stock_unlimited, min_stock, track_lots, active, synced_at"
      ),
      fetchAllOrgRows<Record<string, unknown>>(
        supabase,
        "inventory_balances",
        orgId,
        "id, organization_id, variant_id, location_id, physical_qty, reserved_qty, blocked_qty, available_qty, published_qty, last_reconciled_at"
      ),
      supabase
        .from("inventory_locations")
        .select("id, name, code")
        .eq("organization_id", orgId),
    ]);

  productsData.sort((a, b) =>
    String(a.name ?? "").localeCompare(String(b.name ?? ""))
  );

  const locMap = new Map(
    (locationsRes.data ?? []).map((l) => [
      String(l.id),
      { name: String(l.name), code: String(l.code) },
    ])
  );

  const balancesByVariant = new Map<string, InventoryBalance[]>();
  for (const b of balancesData) {
    const vid = String(b.variant_id);
    const loc = locMap.get(String(b.location_id));
    const avail = Number(b.available_qty ?? 0);
    const pub = Number(b.published_qty ?? 0);
    const item: InventoryBalance = {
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
    arr.push(item);
    balancesByVariant.set(vid, arr);
  }

  const variantsByProduct = new Map<string, JumpsellerVariant[]>();
  for (const v of variantsData) {
    if (!v.active) continue;
    const vid = String(v.id);
    const pid = String(v.product_id);
    const vBalances = balancesByVariant.get(vid) ?? [];
    const physical = vBalances.reduce((s, b) => s + b.physical_qty, 0);
    const reserved = vBalances.reduce((s, b) => s + b.reserved_qty, 0);
    const blocked = vBalances.reduce((s, b) => s + b.blocked_qty, 0);
    const available = vBalances.reduce((s, b) => s + b.available_qty, 0);
    const published =
      vBalances.length > 0
        ? vBalances.reduce((s, b) => s + b.published_qty, 0)
        : Number(v.published_stock ?? 0);

    const variantObj: JumpsellerVariant = {
      id: vid,
      organization_id: String(v.organization_id),
      store_id: String(v.store_id),
      product_id: pid,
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
      balances: vBalances,
      totals: {
        physical_qty: physical,
        reserved_qty: reserved,
        blocked_qty: blocked,
        available_qty: available,
        published_qty: published,
        stock_diff: available - published,
      },
    };
    const arr = variantsByProduct.get(pid) ?? [];
    arr.push(variantObj);
    variantsByProduct.set(pid, arr);
  }

  const enriched: JumpsellerProductWithVariants[] = productsData.map((raw) => {
    const p = raw as unknown as JumpsellerProduct;
    const pid = String(p.id);
    const pVariants = variantsByProduct.get(pid) ?? [];

    const physical = pVariants.reduce(
      (s, v) => s + (v.totals?.physical_qty ?? 0),
      0
    );
    const reserved = pVariants.reduce(
      (s, v) => s + (v.totals?.reserved_qty ?? 0),
      0
    );
    const blocked = pVariants.reduce(
      (s, v) => s + (v.totals?.blocked_qty ?? 0),
      0
    );
    const available = pVariants.reduce(
      (s, v) => s + (v.totals?.available_qty ?? 0),
      0
    );
    const published =
      pVariants.length > 0
        ? pVariants.reduce((s, v) => s + (v.totals?.published_qty ?? 0), 0)
        : Number(p.published_stock ?? 0);

    const hasOutOfStock = pVariants.some((v) => {
      const eff =
        (v.totals?.physical_qty ?? 0) > 0
          ? v.totals?.available_qty ?? 0
          : v.totals?.published_qty ?? 0;
      return eff <= 0;
    });

    const hasLowStock = pVariants.some((v) => {
      const eff =
        (v.totals?.physical_qty ?? 0) > 0
          ? v.totals?.available_qty ?? 0
          : v.totals?.published_qty ?? 0;
      return eff > 0 && v.min_stock > 0 && eff <= v.min_stock;
    });

    return {
      ...p,
      price: Number(p.price ?? 0),
      compare_at_price:
        p.compare_at_price !== null ? Number(p.compare_at_price) : null,
      cost: p.cost !== null ? Number(p.cost) : null,
      published_stock: Number(p.published_stock ?? 0),
      variants: pVariants,
      summary: {
        variants_count: pVariants.length,
        physical_qty: physical,
        reserved_qty: reserved,
        blocked_qty: blocked,
        available_qty: available,
        published_qty: published,
        stock_diff: available - published,
        has_low_stock: hasLowStock,
        has_out_of_stock: hasOutOfStock,
      },
    };
  });

  const filtered = enriched.filter((p) => {
    if (category !== "ALL" && p.category_name !== category) return false;
    if (status !== "all" && p.status.toLowerCase() !== status) return false;

    if (stockFilter === "out_of_stock" && !p.summary.has_out_of_stock) {
      return false;
    }
    if (stockFilter === "low_stock" && !p.summary.has_low_stock) {
      return false;
    }
    if (stockFilter === "diff" && p.summary.stock_diff === 0) {
      return false;
    }

    if (search) {
      const matchProd =
        p.name.toLowerCase().includes(search) ||
        p.sku.toLowerCase().includes(search) ||
        p.brand.toLowerCase().includes(search) ||
        p.category_name.toLowerCase().includes(search) ||
        String(p.jumpseller_product_id).includes(search);
      const matchVar = p.variants.some(
        (v) =>
          v.sku.toLowerCase().includes(search) ||
          v.barcode.toLowerCase().includes(search) ||
          v.option_summary.toLowerCase().includes(search)
      );
      if (!matchProd && !matchVar) return false;
    }

    return true;
  });

  return NextResponse.json({
    products: filtered,
    total: filtered.length,
  });
}
