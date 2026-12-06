import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import { fetchAllOrgRows } from "@/lib/jumpseller/reports-engine";
import type {
  InventoryMovementItem,
  InventoryMovementType,
} from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const movementType = (url.searchParams.get("type") || "ALL").trim();
  const locationId = (url.searchParams.get("locationId") || "ALL").trim();
  const variantId = (url.searchParams.get("variantId") || "").trim();
  const fromDate = (url.searchParams.get("from") || "").trim();
  const toDate = (url.searchParams.get("to") || "").trim();
  const limit = Math.min(500, Math.max(20, Number(url.searchParams.get("limit") || 200)));

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("inventory_movements")
    .select("*")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (movementType !== "ALL") {
    query = query.eq("movement_type", movementType);
  }
  if (locationId !== "ALL") {
    query = query.eq("location_id", locationId);
  }
  if (variantId) {
    query = query.eq("variant_id", variantId);
  }
  if (fromDate) {
    query = query.gte("created_at", `${fromDate}T00:00:00.000Z`);
  }
  if (toDate) {
    query = query.lte("created_at", `${toDate}T23:59:59.999Z`);
  }

  const [movRes, varData, prodData, locRes, lotData] = await Promise.all([
    query,
    fetchAllOrgRows<{
      id: string;
      product_id: string;
      sku: string | null;
      option_summary: string | null;
    }>(
      supabase,
      "jumpseller_variants",
      orgId,
      "id, product_id, sku, option_summary"
    ),
    fetchAllOrgRows<{ id: string; name: string }>(
      supabase,
      "jumpseller_products",
      orgId,
      "id, name"
    ),
    supabase
      .from("inventory_locations")
      .select("id, name")
      .eq("organization_id", orgId),
    fetchAllOrgRows<{ id: string; lot_code: string }>(
      supabase,
      "inventory_lots",
      orgId,
      "id, lot_code"
    ),
  ]);

  if (movRes.error) {
    return NextResponse.json({ error: movRes.error.message }, { status: 400 });
  }

  const userNameMap = new Map<string, string>();
  try {
    const admin = createAdminSupabaseClient();
    const { data: users } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .eq("organization_id", orgId);
    for (const u of users ?? []) {
      userNameMap.set(
        String(u.id),
        String(u.full_name ?? "").trim() || String(u.email ?? "")
      );
    }
  } catch {
    // Fallback
  }

  const prodMap = new Map(
    prodData.map((p) => [String(p.id), String(p.name)])
  );
  const varMap = new Map(
    varData.map((v) => [
      String(v.id),
      {
        product_id: String(v.product_id),
        sku: String(v.sku ?? ""),
        option: String(v.option_summary ?? "Estándar"),
      },
    ])
  );
  const locMap = new Map(
    (locRes.data ?? []).map((l) => [String(l.id), String(l.name)])
  );
  const lotMap = new Map(
    lotData.map((l) => [String(l.id), String(l.lot_code)])
  );

  const movements: InventoryMovementItem[] = (movRes.data ?? [])
    .map((m) => {
      const v = varMap.get(String(m.variant_id));
      const pid = v?.product_id ?? "";
      return {
        id: String(m.id),
        organization_id: String(m.organization_id),
        variant_id: String(m.variant_id),
        location_id: String(m.location_id),
        lot_id: m.lot_id ? String(m.lot_id) : null,
        lot_code: m.lot_id ? lotMap.get(String(m.lot_id)) ?? null : null,
        product_id: pid,
        product_name: prodMap.get(pid) ?? "Producto",
        variant_sku: v?.sku ?? "",
        variant_option: v?.option ?? "Estándar",
        location_name: locMap.get(String(m.location_id)) ?? "Bodega Principal",
        movement_type: m.movement_type as InventoryMovementType,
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
        created_by_name: m.created_by
          ? userNameMap.get(String(m.created_by)) ?? "Usuario"
          : "Sistema",
        notes: String(m.notes ?? ""),
        created_at: String(m.created_at),
      };
    })
    .filter((m) => {
      if (!search) return true;
      const hay = `${m.product_name} ${m.variant_sku} ${m.variant_option} ${m.lot_code ?? ""} ${m.reason} ${m.reference_document} ${m.supplier_name} ${m.created_by_name}`.toLowerCase();
      return hay.includes(search);
    });

  return NextResponse.json({ movements, total: movements.length });
}
