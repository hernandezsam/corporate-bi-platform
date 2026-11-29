import { NextResponse } from "next/server";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getCrmAssignableUsers } from "@/services/crm-users.service";
import type { CrmBootstrapData, CrmUserOption } from "@/types/crm";

export async function GET() {
  const auth = await verifyCrmApiRequest();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const supabase = await createServerSupabaseClient();
  const currentUser: CrmUserOption = {
    id: auth.session.userId,
    full_name: auth.session.profile.full_name,
    email: auth.session.profile.email,
    role: auth.session.profile.role,
  };

  const nowIso = new Date().toISOString();
  const in48hIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

  const [
    users,
    { data: stages },
    { data: sources },
    { data: activityTypes },
    { data: products },
    { data: catalogs },
    { data: settingsRows },
    { count: overdueTasksCount },
    { count: upcomingEventsCount },
  ] = await Promise.all([
    getCrmAssignableUsers(currentUser),
    supabase
      .from("crm_pipeline_stages")
      .select("*")
      .order("sort_order", { ascending: true }),
    supabase
      .from("crm_lead_sources")
      .select("*")
      .order("sort_order", { ascending: true }),
    supabase
      .from("crm_activity_types")
      .select("*")
      .order("sort_order", { ascending: true }),
    supabase
      .from("crm_products")
      .select("*")
      .order("sort_order", { ascending: true }),
    supabase
      .from("crm_catalog_items")
      .select("*")
      .order("sort_order", { ascending: true }),
    supabase.from("crm_settings").select("*"),
    supabase
      .from("crm_tasks")
      .select("id", { count: "exact", head: true })
      .in("status", ["pendiente", "en_progreso"])
      .lt("due_date", nowIso),
    supabase
      .from("crm_events")
      .select("id", { count: "exact", head: true })
      .in("status", ["programado", "confirmado"])
      .gte("start_at", nowIso)
      .lte("start_at", in48hIso),
  ]);

  const settings: Record<string, string> = {};
  for (const row of settingsRows ?? []) {
    settings[row.key] = row.value;
  }

  const payload: CrmBootstrapData = {
    currentUser,
    users,
    stages: stages ?? [],
    sources: sources ?? [],
    activityTypes: activityTypes ?? [],
    products: products ?? [],
    catalogs: catalogs ?? [],
    settings,
    alerts: {
      overdueTasksCount: overdueTasksCount ?? 0,
      upcomingEventsCount: upcomingEventsCount ?? 0,
    },
  };

  return NextResponse.json(payload);
}
