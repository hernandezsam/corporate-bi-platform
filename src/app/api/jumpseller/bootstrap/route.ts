import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  ensureJumpsellerDefaults,
  getRolePermissions,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import { getStoreCredentialsStatus } from "@/lib/jumpseller/credentials";
import type {
  JumpsellerBootstrapData,
  JumpsellerRole,
  JumpsellerRoleMember,
  JumpsellerSyncLog,
} from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { session } = auth;
  const orgId = session.organizationId;
  const permissions = getRolePermissions(session.jumpsellerRole);

  const { store, settings, locations } = await ensureJumpsellerDefaults(
    orgId,
    permissions.canManageConfig
  );

  const credentialsStatus = await getStoreCredentialsStatus(orgId, store.id);

  const supabase = await createServerSupabaseClient();

  const since30d = new Date(Date.now() - 30 * 86_400_000).toISOString();

  async function fetchAllPaginated<T>(
    table: string,
    selectCols: string,
    extraFilter?: (q: ReturnType<typeof supabase.from>) => unknown
  ): Promise<T[]> {
    const pageSize = 1000;
    const rows: T[] = [];
    for (let from = 0; ; from += pageSize) {
      let q = supabase
        .from(table)
        .select(selectCols)
        .eq("organization_id", orgId)
        .range(from, from + pageSize - 1);
      if (extraFilter) {
        q = extraFilter(q as unknown as ReturnType<typeof supabase.from>) as typeof q;
      }
      const { data } = await q;
      const batch = (data ?? []) as T[];
      rows.push(...batch);
      if (batch.length < pageSize) break;
    }
    return rows;
  }

  const [
    products,
    variants,
    balances,
    logsRes,
    lotsRes,
    alertsRes,
    mov30dRes,
    pendingOrdersRes,
    pendingPurchasesRes,
    unpaidInvoicesRes,
  ] = await Promise.all([
    fetchAllPaginated<{
      id: string;
      status: string;
      category_name: string | null;
    }>("jumpseller_products", "id, status, category_name"),
    fetchAllPaginated<{
      id: string;
      price: number | null;
      cost: number | null;
      published_stock: number | null;
      min_stock: number | null;
      active: boolean;
    }>("jumpseller_variants", "id, price, cost, published_stock, min_stock, active", (q) =>
      (q as unknown as { eq: (col: string, val: boolean) => unknown }).eq("active", true)
    ),
    fetchAllPaginated<{
      variant_id: string;
      physical_qty: number | null;
      reserved_qty: number | null;
      blocked_qty: number | null;
      available_qty: number | null;
      published_qty: number | null;
    }>(
      "inventory_balances",
      "variant_id, physical_qty, reserved_qty, blocked_qty, available_qty, published_qty"
    ),
    supabase
      .from("jumpseller_sync_logs")
      .select("*")
      .eq("organization_id", orgId)
      .order("started_at", { ascending: false })
      .limit(15),
    supabase
      .from("inventory_lots")
      .select("status, available_qty, reserved_qty, blocked_qty, unit_cost")
      .eq("organization_id", orgId)
      .in("status", ["expiring_soon", "expired"]),
    supabase
      .from("inventory_alerts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("status", ["open", "acknowledged"]),
    supabase
      .from("inventory_movements")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .gte("created_at", since30d),
    supabase
      .from("sales_orders")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status_enum", "paid")
      .in("preparation_status", ["pending", "reserved"]),
    supabase
      .from("purchase_orders")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("status", ["draft", "sent", "partial"]),
    supabase
      .from("supplier_invoices")
      .select("total_amount, paid_amount, due_date, payment_status")
      .eq("organization_id", orgId)
      .in("payment_status", ["pending", "partial", "overdue"]),
  ]);

  const balByVariant = new Map<
    string,
    {
      physical: number;
      reserved: number;
      blocked: number;
      available: number;
      published: number;
    }
  >();

  for (const b of balances) {
    const vid = String(b.variant_id);
    const cur = balByVariant.get(vid) ?? {
      physical: 0,
      reserved: 0,
      blocked: 0,
      available: 0,
      published: 0,
    };
    cur.physical += Number(b.physical_qty ?? 0);
    cur.reserved += Number(b.reserved_qty ?? 0);
    cur.blocked += Number(b.blocked_qty ?? 0);
    cur.available += Number(b.available_qty ?? 0);
    cur.published += Number(b.published_qty ?? 0);
    balByVariant.set(vid, cur);
  }

  let physicalTotal = 0;
  let availableTotal = 0;
  let reservedTotal = 0;
  let blockedTotal = 0;
  let publishedTotal = 0;
  let outOfStockVariants = 0;
  let lowStockVariants = 0;
  let stockDiffVariants = 0;
  let inventoryValueCost = 0;
  let inventoryValueSale = 0;

  for (const v of variants) {
    const vid = String(v.id);
    const bal = balByVariant.get(vid);
    const phys = bal?.physical ?? 0;
    const resv = bal?.reserved ?? 0;
    const blkd = bal?.blocked ?? 0;
    const avail = bal?.available ?? 0;
    const pub = bal ? bal.published : Number(v.published_stock ?? 0);
    const minStock = Number(v.min_stock ?? 0);
    const price = Number(v.price ?? 0);
    const cost = v.cost !== null && v.cost !== undefined ? Number(v.cost) : 0;

    physicalTotal += phys;
    availableTotal += avail;
    reservedTotal += resv;
    blockedTotal += blkd;
    publishedTotal += pub;

    const effectiveStock = phys > 0 ? avail : pub;
    if (effectiveStock <= 0) outOfStockVariants++;
    else if (minStock > 0 && effectiveStock <= minStock) lowStockVariants++;

    if (Math.abs(avail - pub) >= settings.stock_diff_alert_threshold) {
      stockDiffVariants++;
    }

    const qtyForVal = phys > 0 ? phys : pub;
    inventoryValueCost += qtyForVal * cost;
    inventoryValueSale += qtyForVal * price;
  }

  const categories = Array.from(
    new Set(
      products
        .map((p) => String(p.category_name ?? "").trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  let roleMembers: JumpsellerRoleMember[] | undefined;
  if (permissions.canManageConfig) {
    try {
      const adminClient = createAdminSupabaseClient();
      const [{ data: orgProfiles }, { data: existingRoles }] =
        await Promise.all([
          adminClient
            .from("profiles")
            .select("id, full_name, email, role, active")
            .eq("organization_id", orgId)
            .eq("active", true)
            .order("full_name", { ascending: true }),
          supabase
            .from("jumpseller_user_roles")
            .select("user_id, role")
            .eq("organization_id", orgId),
        ]);

      const roleByUser = new Map<string, JumpsellerRole>();
      for (const r of existingRoles ?? []) {
        roleByUser.set(String(r.user_id), r.role as JumpsellerRole);
      }

      roleMembers = (orgProfiles ?? []).map((u) => {
        const intranetRole = String(u.role ?? "USER");
        const isInheritedAdmin =
          intranetRole === "ADMIN" || intranetRole === "ORG_ADMIN";
        return {
          user_id: String(u.id),
          full_name: String(u.full_name ?? "").trim() || String(u.email ?? ""),
          email: String(u.email ?? ""),
          intranet_role: intranetRole,
          jumpseller_role: isInheritedAdmin
            ? "admin"
            : roleByUser.get(String(u.id)) ?? "management",
          is_inherited_admin: isInheritedAdmin,
        };
      });
    } catch {
      roleMembers = [];
    }
  }

  const riskLots = lotsRes.data ?? [];
  const expiringSoonLots = riskLots.filter(
    (l) => l.status === "expiring_soon"
  ).length;
  const expiredLots = riskLots.filter((l) => l.status === "expired").length;
  const expiringValueAtRisk = riskLots.reduce((sum, l) => {
    const qty =
      Number(l.available_qty ?? 0) +
      Number(l.reserved_qty ?? 0) +
      Number(l.blocked_qty ?? 0);
    const unitCost = l.unit_cost !== null ? Number(l.unit_cost) : 0;
    return sum + qty * unitCost;
  }, 0);

  const todayIso = new Date().toISOString().slice(0, 10);
  const unpaidInvoices = unpaidInvoicesRes.data ?? [];
  const overdueInvoicesCount = unpaidInvoices.filter(
    (inv) =>
      inv.payment_status === "overdue" ||
      (typeof inv.due_date === "string" && inv.due_date < todayIso)
  ).length;
  const unpaidInvoicesBalance = unpaidInvoices.reduce(
    (sum, inv) =>
      sum +
      Math.max(0, Number(inv.total_amount ?? 0) - Number(inv.paid_amount ?? 0)),
    0
  );

  const payload: JumpsellerBootstrapData = {
    organization: {
      id: orgId,
      name: session.organizationName,
    },
    currentUser: {
      id: session.userId,
      full_name: session.profile.full_name.trim() || session.profile.email,
      email: session.profile.email,
      role: session.jumpsellerRole,
      permissions,
    },
    credentialsConfigured: credentialsStatus.configured,
    hooksTokenConfigured: credentialsStatus.hooks_token_configured,
    credentialsStatus,
    store,
    settings,
    locations,
    kpis: {
      products_total: products.length,
      products_active: products.filter(
        (p) => String(p.status).toLowerCase() === "available"
      ).length,
      variants_total: variants.length,
      physical_stock_total: physicalTotal,
      available_stock_total: availableTotal,
      reserved_stock_total: reservedTotal,
      blocked_stock_total: blockedTotal,
      published_stock_total: publishedTotal,
      out_of_stock_variants: outOfStockVariants,
      low_stock_variants: lowStockVariants,
      stock_diff_variants: stockDiffVariants,
      inventory_value_cost: Math.round(inventoryValueCost * 100) / 100,
      inventory_value_sale: Math.round(inventoryValueSale * 100) / 100,
      expiring_soon_lots: expiringSoonLots,
      expired_lots: expiredLots,
      open_alerts_count: alertsRes.count ?? 0,
      movements_30d_count: mov30dRes.count ?? 0,
      expiring_value_at_risk: Math.round(expiringValueAtRisk * 100) / 100,
      pending_orders_count: pendingOrdersRes.count ?? 0,
      pending_purchases_count: pendingPurchasesRes.count ?? 0,
      overdue_invoices_count: overdueInvoicesCount,
      unpaid_invoices_balance: Math.round(unpaidInvoicesBalance * 100) / 100,
    },
    categories,
    recentSyncLogs: (logsRes.data ?? []) as JumpsellerSyncLog[],
    roleMembers,
  };

  return NextResponse.json(payload);
}
