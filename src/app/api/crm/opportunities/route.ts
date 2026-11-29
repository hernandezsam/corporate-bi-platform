import { NextResponse } from "next/server";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmOpportunitySchema } from "@/lib/crm/validators";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const stageId = searchParams.get("stage_id") || "ALL";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const companyId = searchParams.get("company_id") || "ALL";
  const sourceId = searchParams.get("source_id") || "ALL";

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_opportunities")
    .select("*, crm_companies(legal_name), crm_contacts(first_name, last_name)")
    .eq("organization_id", auth.session.activeOrgId)
    .is("archived_at", null);

  if (stageId !== "ALL") query = query.eq("stage_id", stageId);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (companyId !== "ALL") query = query.eq("company_id", companyId);
  if (sourceId !== "ALL") query = query.eq("source_id", sourceId);
  if (q) {
    const safe = q.replace(/[%_\\]/g, "\\$&");
    query = query.or(`title.ilike.%${safe}%,service_name.ilike.%${safe}%`);
  }

  const { data, error } = await query
    .order("updated_at", { ascending: false })
    .limit(300);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar las oportunidades." },
      { status: 500 }
    );
  }

  const items = (data ?? []).map((row) => {
    const comp = row.crm_companies as { legal_name?: string } | null;
    const cont = row.crm_contacts as { first_name?: string; last_name?: string } | null;
    const { crm_companies: _c, crm_contacts: _ct, ...rest } = row;
    void _c;
    void _ct;
    return {
      ...rest,
      company_name: comp?.legal_name ?? null,
      contact_name: cont
        ? `${cont.first_name || ""} ${cont.last_name || ""}`.trim()
        : null,
    };
  });

  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = crmOpportunitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Datos de oportunidad inválidos.",
        },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data: stage } = await supabase
      .from("crm_pipeline_stages")
      .select("is_won, is_lost")
      .eq("organization_id", orgId)
      .eq("id", parsed.data.stage_id)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from("crm_opportunities")
      .insert({
        ...parsed.data,
        organization_id: orgId,
        opened_at: parsed.data.opened_at || nowIso.slice(0, 10),
        won_at: stage?.is_won ? nowIso : null,
        lost_at: stage?.is_lost ? nowIso : null,
        closed_by: stage?.is_won || stage?.is_lost ? auth.session.userId : null,
        assigned_to: parsed.data.assigned_to || auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible crear la oportunidad." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "opportunity",
      entityId: data.id,
      action: "opportunity.create",
      metadata: {
        title: data.title,
        estimated_value: data.estimated_value,
        currency: data.currency,
      },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
