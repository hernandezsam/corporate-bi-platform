import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import { fetchAllOrgRows } from "@/lib/jumpseller/reports-engine";
import type { DashboardAnalyticsData } from "@/types/jumpseller";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const defaultTo = new Date().toISOString().slice(0, 10);
  const defaultFrom = new Date(Date.now() - 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const from = (url.searchParams.get("from") || defaultFrom).trim();
  const to = (url.searchParams.get("to") || defaultTo).trim();
  const category = (url.searchParams.get("category") || "ALL").trim();
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const status = (url.searchParams.get("status") || "ALL").trim();

  const supabase = await createServerSupabaseClient();

  const [
    products,
    variants,
    balances,
    lots,
    movRes,
    paidOrdersRes,
    pendingPoRes,
    pendingOrdRes,
  ] = await Promise.all([
    fetchAllOrgRows<{
      id: string;
      name: string;
      sku: string;
      category_name: string;
      status: string;
    }>(supabase, "jumpseller_products", orgId, "id, name, sku, category_name, status"),
    fetchAllOrgRows<{
      id: string;
      product_id: string;
      sku: string;
      option_summary: string;
      price: number;
      cost: number | null;
      published_stock: number;
      min_stock: number;
      active: boolean;
    }>(
      supabase,
      "jumpseller_variants",
      orgId,
      "id, product_id, sku, option_summary, price, cost, published_stock, min_stock, active"
    ),
    fetchAllOrgRows<{
      variant_id: string;
      physical_qty: number;
      reserved_qty: number;
      blocked_qty: number;
      available_qty: number;
      published_qty: number;
    }>(
      supabase,
      "inventory_balances",
      orgId,
      "variant_id, physical_qty, reserved_qty, blocked_qty, available_qty, published_qty"
    ),
    fetchAllOrgRows<{
      id: string;
      variant_id: string;
      expiration_date: string | null;
      available_qty: number;
      reserved_qty: number;
      blocked_qty: number;
      unit_cost: number | null;
      status: string;
    }>(
      supabase,
      "inventory_lots",
      orgId,
      "id, variant_id, expiration_date, available_qty, reserved_qty, blocked_qty, unit_cost, status"
    ),
    supabase
      .from("inventory_movements")
      .select("variant_id, movement_type, quantity, signed_delta, unit_cost, created_at")
      .eq("organization_id", orgId)
      .gte("created_at", `${from}T00:00:00.000Z`)
      .lte("created_at", `${to}T23:59:59.999Z`)
      .order("created_at", { ascending: true })
      .limit(5000),
    supabase
      .from("sales_orders")
      .select("id")
      .eq("organization_id", orgId)
      .eq("status_enum", "paid")
      .gte("order_date", `${from}T00:00:00.000Z`)
      .lte("order_date", `${to}T23:59:59.999Z`),
    supabase
      .from("purchase_orders")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("status", ["draft", "sent", "partial"]),
    supabase
      .from("sales_orders")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status_enum", "paid")
      .in("preparation_status", ["pending", "reserved"]),
  ]);

  const paidOrderIds = (paidOrdersRes.data ?? []).map((o) => String(o.id));
  const { data: paidOrderItems } =
    paidOrderIds.length > 0
      ? await supabase
          .from("sales_order_items")
          .select("variant_id, quantity")
          .eq("organization_id", orgId)
          .in("sales_order_id", paidOrderIds)
      : { data: [] };

  const prodMap = new Map(products.map((p) => [p.id, p]));
  const balByVar = new Map<
    string,
    { phys: number; resv: number; blkd: number; avail: number; pub: number }
  >();
  for (const b of balances) {
    const cur = balByVar.get(b.variant_id) ?? {
      phys: 0,
      resv: 0,
      blkd: 0,
      avail: 0,
      pub: 0,
    };
    cur.phys += Number(b.physical_qty ?? 0);
    cur.resv += Number(b.reserved_qty ?? 0);
    cur.blkd += Number(b.blocked_qty ?? 0);
    cur.avail += Number(b.available_qty ?? 0);
    cur.pub += Number(b.published_qty ?? 0);
    balByVar.set(b.variant_id, cur);
  }

  // Filtrar variantes por categoría, búsqueda y estado
  const filteredVariants = variants.filter((v) => {
    if (!v.active) return false;
    const p = prodMap.get(v.product_id);
    if (!p) return false;
    if (category !== "ALL" && p.category_name !== category) return false;
    if (status !== "ALL" && p.status !== status) return false;
    if (search) {
      const hay = `${p.name} ${p.sku} ${v.sku} ${v.option_summary} ${p.category_name}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const filteredVariantIds = new Set(filteredVariants.map((v) => v.id));
  const filteredProductIds = new Set(filteredVariants.map((v) => v.product_id));

  let physicalTotal = 0;
  let availableTotal = 0;
  let reservedTotal = 0;
  let blockedTotal = 0;
  let publishedTotal = 0;
  let outOfStock = 0;
  let lowStock = 0;
  let valueCost = 0;
  let valueSale = 0;

  const catDistMap = new Map<
    string,
    { unidades: number; productos: Set<string>; costo: number; venta: number }
  >();

  for (const v of filteredVariants) {
    const p = prodMap.get(v.product_id)!;
    const bal = balByVar.get(v.id);
    const phys = bal?.phys ?? 0;
    const resv = bal?.resv ?? 0;
    const blkd = bal?.blkd ?? 0;
    const avail = bal?.avail ?? 0;
    const pub = bal ? bal.pub : Number(v.published_stock ?? 0);

    physicalTotal += phys;
    availableTotal += avail;
    reservedTotal += resv;
    blockedTotal += blkd;
    publishedTotal += pub;

    const eff = phys > 0 ? avail : pub;
    if (eff <= 0) outOfStock++;
    else if (Number(v.min_stock ?? 0) > 0 && eff <= Number(v.min_stock ?? 0)) {
      lowStock++;
    }

    const qtyForVal = phys > 0 ? phys : pub;
    const costVal = qtyForVal * Number(v.cost ?? 0);
    const saleVal = qtyForVal * Number(v.price ?? 0);
    valueCost += costVal;
    valueSale += saleVal;

    const catName = p.category_name || "Sin categoría";
    const cat = catDistMap.get(catName) ?? {
      unidades: 0,
      productos: new Set<string>(),
      costo: 0,
      venta: 0,
    };
    cat.unidades += qtyForVal;
    cat.productos.add(p.id);
    cat.costo += costVal;
    cat.venta += saleVal;
    catDistMap.set(catName, cat);
  }

  // Movimientos filtrados -> Evolución de inventario, Entradas vs Salidas, Mermas y Rotación
  const filteredMovs = (movRes.data ?? []).filter((m) =>
    filteredVariantIds.has(String(m.variant_id))
  );

  const dayMap = new Map<
    string,
    { inbound: number; outbound: number; net: number; mermas: number; danados: number; lossVal: number }
  >();
  const outByVar = new Map<string, number>();

  for (const m of filteredMovs) {
    const day = String(m.created_at).slice(0, 10);
    const cur = dayMap.get(day) ?? {
      inbound: 0,
      outbound: 0,
      net: 0,
      mermas: 0,
      danados: 0,
      lossVal: 0,
    };
    const delta = Number(m.signed_delta ?? 0);
    const qty = Number(m.quantity ?? 0);
    if (delta > 0) cur.inbound += delta;
    if (delta < 0) cur.outbound += Math.abs(delta);
    cur.net += delta;

    if (m.movement_type === "shrinkage") {
      cur.mermas += qty;
      cur.lossVal += qty * Number(m.unit_cost ?? 0);
    } else if (m.movement_type === "damage") {
      cur.danados += qty;
      cur.lossVal += qty * Number(m.unit_cost ?? 0);
    }

    if (m.movement_type === "outbound" || m.movement_type === "order_fulfillment") {
      const vid = String(m.variant_id);
      outByVar.set(vid, (outByVar.get(vid) ?? 0) + qty);
    }

    dayMap.set(day, cur);
  }

  // Sumar unidades vendidas en pedidos pagados a la rotación si no se despacharon aún
  const soldByVar = new Map<string, number>();
  for (const oi of paidOrderItems ?? []) {
    if (!oi.variant_id) continue;
    const vid = String(oi.variant_id);
    if (!filteredVariantIds.has(vid)) continue;
    soldByVar.set(vid, (soldByVar.get(vid) ?? 0) + Number(oi.quantity ?? 0));
  }

  const sortedDays = Array.from(dayMap.keys()).sort();
  const totalNetPeriod = sortedDays.reduce(
    (s, d) => s + (dayMap.get(d)?.net ?? 0),
    0
  );
  let runningStock = Math.max(
    0,
    (physicalTotal > 0 ? physicalTotal : publishedTotal) - totalNetPeriod
  );

  const inventoryEvolution = sortedDays.map((date) => {
    const d = dayMap.get(date)!;
    runningStock = Math.max(0, runningStock + d.net);
    return {
      date: date.slice(5),
      stock: round2(runningStock),
      inbound: round2(d.inbound),
      outbound: round2(d.outbound),
    };
  });

  const inVsOut = sortedDays.map((date) => {
    const d = dayMap.get(date)!;
    return {
      date: date.slice(5),
      entradas: round2(d.inbound),
      salidas: round2(d.outbound),
    };
  });

  const shrinkageEvolution = sortedDays
    .filter((date) => {
      const d = dayMap.get(date)!;
      return d.mermas > 0 || d.danados > 0;
    })
    .map((date) => {
      const d = dayMap.get(date)!;
      return {
        date: date.slice(5),
        mermas: round2(d.mermas),
        danados: round2(d.danados),
        valor: round2(d.lossVal),
      };
    });

  // Rotación: top 8 mayor y top 8 menor (con stock > 0)
  const rotationRows = filteredVariants.map((v) => {
    const p = prodMap.get(v.product_id)!;
    const bal = balByVar.get(v.id);
    const stock =
      (bal?.phys ?? 0) > 0
        ? bal!.phys
        : bal
          ? bal.pub
          : Number(v.published_stock ?? 0);
    const unidades = Math.max(outByVar.get(v.id) ?? 0, soldByVar.get(v.id) ?? 0);
    const shortName =
      p.name.length > 26 ? `${p.name.slice(0, 24)}…` : p.name;
    return {
      name: shortName,
      sku: v.sku || v.option_summary,
      unidades: round2(unidades),
      stock: round2(stock),
    };
  });

  const topRotation = [...rotationRows]
    .filter((r) => r.unidades > 0)
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 8);

  const lowRotation = [...rotationRows]
    .filter((r) => r.stock > 0)
    .sort((a, b) => a.unidades - b.unidades || b.stock - a.stock)
    .slice(0, 8);

  // Distribución y valorización por categoría (top 10)
  const catEntries = Array.from(catDistMap.entries()).map(([cat, v]) => ({
    category: cat.length > 20 ? `${cat.slice(0, 18)}…` : cat,
    unidades: round2(v.unidades),
    productos: v.productos.size,
    costo: round2(v.costo),
    venta: round2(v.venta),
  }));

  const categoryDistribution = [...catEntries]
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 10)
    .map(({ category: c, unidades, productos }) => ({
      category: c,
      unidades,
      productos,
    }));

  const categoryValuation = [...catEntries]
    .sort((a, b) => b.venta - a.venta)
    .slice(0, 10)
    .map(({ category: c, costo, venta }) => ({
      category: c,
      costo,
      venta,
    }));

  // Buckets de vencimiento
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const bucketDefs = [
    { key: "Vencidos", min: -99999, max: -1 },
    { key: "0-7 días", min: 0, max: 7 },
    { key: "8-15 días", min: 8, max: 15 },
    { key: "16-30 días", min: 16, max: 30 },
    { key: "31-60 días", min: 31, max: 60 },
    { key: "61-90 días", min: 61, max: 90 },
    { key: ">90 días", min: 91, max: 99999 },
  ];
  const expiringBuckets = bucketDefs.map((b) => ({
    bucket: b.key,
    lotes: 0,
    unidades: 0,
    valor: 0,
  }));

  let expiringSoonLots = 0;
  let expiredLots = 0;

  for (const l of lots) {
    if (!filteredVariantIds.has(l.variant_id)) continue;
    if (l.status === "expiring_soon") expiringSoonLots++;
    if (l.status === "expired") expiredLots++;

    const qty =
      Number(l.available_qty ?? 0) +
      Number(l.reserved_qty ?? 0) +
      Number(l.blocked_qty ?? 0);
    if (qty <= 0 || !l.expiration_date) continue;

    const expDate = new Date(`${l.expiration_date}T00:00:00`);
    const days = Math.round((expDate.getTime() - today.getTime()) / 86_400_000);
    const val = qty * Number(l.unit_cost ?? 0);

    const idx = bucketDefs.findIndex((b) => days >= b.min && days <= b.max);
    if (idx >= 0) {
      expiringBuckets[idx].lotes += 1;
      expiringBuckets[idx].unidades = round2(expiringBuckets[idx].unidades + qty);
      expiringBuckets[idx].valor = round2(expiringBuckets[idx].valor + val);
    }
  }

  const payload: DashboardAnalyticsData = {
    filters: { from, to, category, search, status },
    summary: {
      filtered_products: filteredProductIds.size,
      filtered_variants: filteredVariants.length,
      physical_total: round2(physicalTotal),
      available_total: round2(availableTotal),
      reserved_total: round2(reservedTotal),
      blocked_total: round2(blockedTotal),
      published_total: round2(publishedTotal),
      out_of_stock: outOfStock,
      low_stock: lowStock,
      expiring_soon_lots: expiringSoonLots,
      expired_lots: expiredLots,
      inventory_value_cost: round2(valueCost),
      inventory_value_sale: round2(valueSale),
      movements_in_period: filteredMovs.length,
      pending_purchases: pendingPoRes.count ?? 0,
      pending_orders: pendingOrdRes.count ?? 0,
    },
    charts: {
      inventoryEvolution,
      inVsOut,
      topRotation,
      lowRotation,
      categoryDistribution,
      categoryValuation,
      expiringBuckets,
      shrinkageEvolution,
    },
  };

  return NextResponse.json(payload);
}
