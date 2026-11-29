import { NextResponse } from "next/server";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const rawQ = (searchParams.get("q") || "").trim();
  if (rawQ.length < 2) {
    return NextResponse.json({
      companies: [],
      contacts: [],
      leads: [],
      opportunities: [],
      tasks: [],
    });
  }

  // Escapar comodines LIKE para búsqueda segura
  const q = rawQ.replace(/[%_\\]/g, "\\$&");
  const pattern = `%${q}%`;
  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();

  const [
    { data: companies },
    { data: contacts },
    { data: leads },
    { data: opportunities },
    { data: tasks },
  ] = await Promise.all([
    supabase
      .from("crm_companies")
      .select("id, legal_name, trade_name, rut, commercial_status")
      .eq("organization_id", orgId)
      .is("archived_at", null)
      .or(
        `legal_name.ilike.${pattern},trade_name.ilike.${pattern},rut.ilike.${pattern},email.ilike.${pattern}`
      )
      .limit(6),
    supabase
      .from("crm_contacts")
      .select("id, first_name, last_name, email, job_title, company_id")
      .eq("organization_id", orgId)
      .is("archived_at", null)
      .or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern},email.ilike.${pattern}`
      )
      .limit(6),
    supabase
      .from("crm_leads")
      .select("id, lead_name, company_name, status, email")
      .eq("organization_id", orgId)
      .is("archived_at", null)
      .or(
        `lead_name.ilike.${pattern},company_name.ilike.${pattern},email.ilike.${pattern}`
      )
      .limit(6),
    supabase
      .from("crm_opportunities")
      .select("id, title, estimated_value, currency, stage_id, company_id")
      .eq("organization_id", orgId)
      .is("archived_at", null)
      .or(`title.ilike.${pattern},service_name.ilike.${pattern}`)
      .limit(6),
    supabase
      .from("crm_tasks")
      .select("id, title, status, priority, due_date")
      .eq("organization_id", orgId)
      .ilike("title", pattern)
      .limit(6),
  ]);

  return NextResponse.json({
    companies: companies ?? [],
    contacts: contacts ?? [],
    leads: leads ?? [],
    opportunities: opportunities ?? [],
    tasks: tasks ?? [],
  });
}
