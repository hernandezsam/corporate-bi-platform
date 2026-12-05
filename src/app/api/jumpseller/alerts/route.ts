import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type { InventoryAlertItem } from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const statusFilter = (url.searchParams.get("status") || "active").trim();
  const severity = (url.searchParams.get("severity") || "ALL").trim();
  const type = (url.searchParams.get("type") || "ALL").trim();

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("inventory_alerts")
    .select("*")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (statusFilter === "active") {
    query = query.in("status", ["open", "acknowledged"]);
  } else if (statusFilter !== "ALL") {
    query = query.eq("status", statusFilter);
  }

  if (severity !== "ALL") {
    query = query.eq("severity", severity);
  }
  if (type !== "ALL") {
    query = query.eq("alert_type", type);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const alerts = (data ?? []) as InventoryAlertItem[];
  const counts = {
    open: alerts.filter((a) => a.status === "open").length,
    acknowledged: alerts.filter((a) => a.status === "acknowledged").length,
    critical: alerts.filter(
      (a) => a.severity === "critical" && a.status !== "resolved"
    ).length,
    warning: alerts.filter(
      (a) => a.severity === "warning" && a.status !== "resolved"
    ).length,
  };

  return NextResponse.json({ alerts, counts });
}

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "inventory_manager",
      "purchasing",
      "sales_ops",
    ])
  ) {
    return NextResponse.json(
      { error: "No cuentas con permisos para recalcular alertas." },
      { status: 403 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc(
    "jumpseller_refresh_lots_and_alerts",
    { p_org_id: auth.session.organizationId }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, summary: data });
}
