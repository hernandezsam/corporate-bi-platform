import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type { InventoryStockRow } from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const locationFilter = (url.searchParams.get("locationId") || "ALL").trim();
  const condition = (url.searchParams.get("condition") || "ALL").trim();

  const { locations } = await ensureJumpsellerDefaults(orgId, false);
  const defaultLoc = locations.find((l) => l.is_default) ?? locations[0];

  const supabase = await createServerSupabaseClient();

  const [productsRes, variantsRes, balancesRes, lotsRes] = await Promise.all([
    supabase
      .from("jumpseller_products")
      .select("id, name, category_name")
      .eq("organization_id", orgId),
    supabase
      .from("jumpseller_variants")
      .select(
        "id, product_id, sku, option_summary, price, cost, min_stock, track_lots, published_stock"
      )
      .eq("organization_id", orgId)
      .eq("active", true),
    supabase
      .from("inventory_balances")
      .select(
        "variant_id, location_id, physical_qty, reserved_qty, blocked_qty, available_qty, published_qty"
      )
      .eq("organization_id", orgId),
    supabase
      .from("inventory_lots")
      .select("variant_id, location_id, expiration_date, available_qty, status")
      .eq("organization_id", orgId)
      .gt("available_qty", 0),
  ]);

  const prodMap = new Map(
    (productsRes.data ?? []).map((p) => [
      String(p.id),
      { name: String(p.name), category: String(p.category_name || "Sin categoría") },
    ])
  );

  const locMap = new Map(
    locations.map((l) => [String(l.id), String(l.name)])
  );

  const lotMetaByKey = new Map<
    string,
    { count: number; nextExp: string | null }
  >();
  for (const l of lotsRes.data ?? []) {
    const key = `${l.variant_id}||${l.location_id}`;
    const cur = lotMetaByKey.get(key) ?? { count: 0, nextExp: null };
    cur.count++;
    const exp = l.expiration_date ? String(l.expiration_date) : null;
    if (exp && (!cur.nextExp || exp < cur.nextExp)) {
      cur.nextExp = exp;
    }
    lotMetaByKey.set(key, cur);
  }

  const balByVariant = new Map<
    string,
    {
      location_id: string;
      physical_qty: number;
      reserved_qty: number;
      blocked_qty: number;
      available_qty: number;
      published_qty: number;
    }[]
  >();

  for (const b of balancesRes.data ?? []) {
    const vid = String(b.variant_id);
    const arr = balByVariant.get(vid) ?? [];
    arr.push({
      location_id: String(b.location_id),
      physical_qty: Number(b.physical_qty ?? 0),
      reserved_qty: Number(b.reserved_qty ?? 0),
      blocked_qty: Number(b.blocked_qty ?? 0),
      available_qty: Number(b.available_qty ?? 0),
      published_qty: Number(b.published_qty ?? 0),
    });
    balByVariant.set(vid, arr);
  }

  const rows: InventoryStockRow[] = [];

  for (const v of variantsRes.data ?? []) {
    const vid = String(v.id);
    const pid = String(v.product_id);
    const prod = prodMap.get(pid);
    if (!prod) continue;

    const bals = balByVariant.get(vid);
    const entries =
      bals && bals.length > 0
        ? bals
        : defaultLoc
          ? [
              {
                location_id: defaultLoc.id,
                physical_qty: 0,
                reserved_qty: 0,
                blocked_qty: 0,
                available_qty: 0,
                published_qty: Number(v.published_stock ?? 0),
              },
            ]
          : [];

    for (const e of entries) {
      const lotMeta = lotMetaByKey.get(`${vid}||${e.location_id}`);
      rows.push({
        variant_id: vid,
        product_id: pid,
        product_name: prod.name,
        category_name: prod.category,
        variant_sku: String(v.sku ?? ""),
        variant_option: String(v.option_summary ?? "Estándar"),
        location_id: e.location_id,
        location_name: locMap.get(e.location_id) ?? "Bodega Principal",
        price: Number(v.price ?? 0),
        cost: v.cost !== null ? Number(v.cost) : null,
        min_stock: Number(v.min_stock ?? 0),
        track_lots: Boolean(v.track_lots),
        physical_qty: e.physical_qty,
        reserved_qty: e.reserved_qty,
        blocked_qty: e.blocked_qty,
        available_qty: e.available_qty,
        published_qty: e.published_qty,
        stock_diff: e.available_qty - e.published_qty,
        next_expiration_date: lotMeta?.nextExp ?? null,
        active_lots_count: lotMeta?.count ?? 0,
      });
    }
  }

  const filtered = rows
    .filter((r) => {
      if (locationFilter !== "ALL" && r.location_id !== locationFilter) {
        return false;
      }
      if (condition === "out_of_stock" && r.available_qty > 0) return false;
      if (
        condition === "low_stock" &&
        !(r.available_qty > 0 && r.min_stock > 0 && r.available_qty <= r.min_stock)
      ) {
        return false;
      }
      if (condition === "blocked" && r.blocked_qty <= 0) return false;
      if (condition === "diff" && r.stock_diff === 0) return false;

      if (search) {
        const hay = `${r.product_name} ${r.variant_sku} ${r.variant_option} ${r.category_name}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => a.product_name.localeCompare(b.product_name));

  return NextResponse.json({ rows: filtered, total: filtered.length });
}
