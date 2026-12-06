import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import { fetchAllOrgRows } from "@/lib/jumpseller/reports-engine";
import type {
  FefoSuggestionItem,
  InventoryLotItem,
  InventoryLotStatus,
} from "@/types/jumpseller";

function diffDaysFromToday(iso: string | null): number | null {
  if (!iso) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(exp.getTime())) return null;
  return Math.round((exp.getTime() - today.getTime()) / 86_400_000);
}

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const statusFilter = (url.searchParams.get("status") || "ALL").trim();
  const windowDays = Number(url.searchParams.get("windowDays") || 0);
  const variantFilter = (url.searchParams.get("variantId") || "").trim();
  const locationFilter = (url.searchParams.get("locationId") || "ALL").trim();
  const fefoVariantId = (url.searchParams.get("fefoVariantId") || "").trim();
  const fefoLocationId = (url.searchParams.get("fefoLocationId") || "").trim();
  const fefoQty = Number(url.searchParams.get("fefoQty") || 0);

  const supabase = await createServerSupabaseClient();

  // Mantener estados de lotes y bloqueos de vencidos actualizados para roles operativos
  if (auth.session.jumpsellerRole !== "management") {
    await supabase.rpc("jumpseller_refresh_lots_and_alerts", {
      p_org_id: orgId,
    });
  }

  const [lotsData, variantsData, productsData, locsRes] = await Promise.all([
    fetchAllOrgRows<Record<string, unknown>>(
      supabase,
      "inventory_lots",
      orgId,
      "*"
    ),
    fetchAllOrgRows<{
      id: string;
      product_id: string;
      sku: string | null;
      option_summary: string | null;
      cost: number | null;
    }>(
      supabase,
      "jumpseller_variants",
      orgId,
      "id, product_id, sku, option_summary, cost"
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
  ]);

  // Ordenar FEFO: fecha de vencimiento más próxima primero (sin fecha al final), luego fecha recepción
  lotsData.sort((a, b) => {
    const expA = a.expiration_date ? String(a.expiration_date) : "9999-12-31";
    const expB = b.expiration_date ? String(b.expiration_date) : "9999-12-31";
    if (expA !== expB) return expA.localeCompare(expB);
    return String(a.received_date ?? "").localeCompare(String(b.received_date ?? ""));
  });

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
    // Fallback vacío
  }

  const prodMap = new Map(
    productsData.map((p) => [String(p.id), String(p.name)])
  );
  const varMap = new Map(
    variantsData.map((v) => [
      String(v.id),
      {
        product_id: String(v.product_id),
        sku: String(v.sku ?? ""),
        option: String(v.option_summary ?? "Estándar"),
        cost: v.cost !== null ? Number(v.cost) : null,
      },
    ])
  );
  const locMap = new Map(
    (locsRes.data ?? []).map((l) => [String(l.id), String(l.name)])
  );

  const allLots: InventoryLotItem[] = lotsData.map((l) => {
    const vInfo = varMap.get(String(l.variant_id));
    const prodId = vInfo?.product_id ?? "";
    const exp = l.expiration_date ? String(l.expiration_date) : null;
    const avail = Number(l.available_qty ?? 0);
    const resv = Number(l.reserved_qty ?? 0);
    const blkd = Number(l.blocked_qty ?? 0);
    const unitCost =
      l.unit_cost !== null ? Number(l.unit_cost) : vInfo?.cost ?? null;
    const totalActiveUnits = avail + resv + blkd;

    return {
      id: String(l.id),
      organization_id: String(l.organization_id),
      variant_id: String(l.variant_id),
      location_id: String(l.location_id),
      product_id: prodId,
      product_name: prodMap.get(prodId) ?? "Producto",
      variant_sku: vInfo?.sku ?? "",
      variant_option: vInfo?.option ?? "Estándar",
      location_name: locMap.get(String(l.location_id)) ?? "Bodega Principal",
      lot_code: String(l.lot_code),
      received_date: String(l.received_date),
      manufactured_date: l.manufactured_date
        ? String(l.manufactured_date)
        : null,
      expiration_date: exp,
      days_to_expiry: diffDaysFromToday(exp),
      received_qty: Number(l.received_qty ?? 0),
      available_qty: avail,
      reserved_qty: resv,
      blocked_qty: blkd,
      unit_cost: unitCost,
      risk_value:
        unitCost !== null ? Math.round(totalActiveUnits * unitCost * 100) / 100 : 0,
      supplier_name: String(l.supplier_name ?? ""),
      purchase_document_ref: String(l.purchase_document_ref ?? ""),
      manual_status: (l.manual_status as "blocked" | "quarantine" | null) ?? null,
      status: l.status as InventoryLotStatus,
      created_by_name: l.created_by
        ? userNameMap.get(String(l.created_by)) ?? "Usuario"
        : "Sistema",
      notes: String(l.notes ?? ""),
      created_at: String(l.created_at),
    };
  });

  // Proyección mensual de vencimientos (próximos 6 meses + vencidos)
  const monthlyMap = new Map<
    string,
    { month: string; units: number; value: number; lots: number }
  >();
  for (const lot of allLots) {
    if (!lot.expiration_date) continue;
    const qty = lot.available_qty + lot.reserved_qty + lot.blocked_qty;
    if (qty <= 0) continue;
    const key =
      lot.days_to_expiry !== null && lot.days_to_expiry < 0
        ? "VENCIDOS"
        : lot.expiration_date.slice(0, 7);
    const cur = monthlyMap.get(key) ?? { month: key, units: 0, value: 0, lots: 0 };
    cur.units += qty;
    cur.value += lot.risk_value;
    cur.lots += 1;
    monthlyMap.set(key, cur);
  }
  const expirationForecast = Array.from(monthlyMap.values()).sort((a, b) =>
    a.month === "VENCIDOS"
      ? -1
      : b.month === "VENCIDOS"
        ? 1
        : a.month.localeCompare(b.month)
  );

  // Simulación FEFO si se solicita
  let fefoPlan: {
    requested_qty: number;
    covered_qty: number;
    missing_qty: number;
    items: FefoSuggestionItem[];
  } | null = null;

  if (fefoVariantId && fefoQty > 0) {
    const eligible = allLots.filter(
      (l) =>
        l.variant_id === fefoVariantId &&
        (!fefoLocationId ||
          fefoLocationId === "ALL" ||
          l.location_id === fefoLocationId) &&
        l.available_qty > 0 &&
        (l.status === "available" || l.status === "expiring_soon") &&
        (l.days_to_expiry === null || l.days_to_expiry >= 0)
    );

    let remaining = fefoQty;
    const items: FefoSuggestionItem[] = [];
    for (const lot of eligible) {
      if (remaining <= 0) break;
      const take = Math.min(lot.available_qty, remaining);
      items.push({
        lot_id: lot.id,
        lot_code: lot.lot_code,
        location_name: lot.location_name,
        expiration_date: lot.expiration_date,
        days_to_expiry: lot.days_to_expiry,
        available_qty: lot.available_qty,
        suggested_take: take,
        status: lot.status,
      });
      remaining -= take;
    }

    fefoPlan = {
      requested_qty: fefoQty,
      covered_qty: fefoQty - remaining,
      missing_qty: remaining,
      items,
    };
  }

  const filtered = allLots.filter((l) => {
    if (variantFilter && l.variant_id !== variantFilter) return false;
    if (locationFilter !== "ALL" && l.location_id !== locationFilter) {
      return false;
    }
    if (statusFilter !== "ALL" && l.status !== statusFilter) return false;
    if (windowDays > 0) {
      if (
        l.days_to_expiry === null ||
        l.days_to_expiry < 0 ||
        l.days_to_expiry > windowDays
      ) {
        return false;
      }
    }
    if (search) {
      const hay = `${l.lot_code} ${l.product_name} ${l.variant_sku} ${l.variant_option} ${l.supplier_name} ${l.purchase_document_ref}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const summary = {
    total_lots: allLots.length,
    available_lots: allLots.filter((l) => l.status === "available").length,
    expiring_soon_lots: allLots.filter((l) => l.status === "expiring_soon")
      .length,
    expired_lots: allLots.filter((l) => l.status === "expired").length,
    blocked_or_quarantine_lots: allLots.filter(
      (l) => l.status === "blocked" || l.status === "quarantine"
    ).length,
    expiring_risk_value:
      Math.round(
        allLots
          .filter(
            (l) => l.status === "expiring_soon" || l.status === "expired"
          )
          .reduce((s, l) => s + l.risk_value, 0) * 100
      ) / 100,
  };

  return NextResponse.json({
    lots: filtered,
    summary,
    expirationForecast,
    fefoPlan,
  });
}
