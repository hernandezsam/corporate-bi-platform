import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmOpportunityUpdateSchema } from "@/lib/crm/validators";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();
  const { data: opportunity } = await supabase
    .from("crm_opportunities")
    .select("*, crm_companies(id, legal_name), crm_contacts(id, first_name, last_name, email)")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!opportunity) {
    return NextResponse.json(
      { error: "Oportunidad no encontrada." },
      { status: 404 }
    );
  }

  const [
    { data: stageHistory },
    { data: activities },
    { data: tasks },
    { data: notes },
    { data: attachments },
  ] = await Promise.all([
    supabase
      .from("crm_stage_history")
      .select("*")
      .eq("organization_id", orgId)
      .eq("opportunity_id", id)
      .order("changed_at", { ascending: false }),
    supabase
      .from("crm_activities")
      .select("*")
      .eq("organization_id", orgId)
      .eq("opportunity_id", id)
      .order("activity_date", { ascending: false }),
    supabase
      .from("crm_tasks")
      .select("*")
      .eq("organization_id", orgId)
      .eq("opportunity_id", id)
      .order("due_date", { ascending: true }),
    supabase
      .from("crm_notes")
      .select("*")
      .eq("organization_id", orgId)
      .eq("opportunity_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("crm_attachments")
      .select("*")
      .eq("organization_id", orgId)
      .eq("opportunity_id", id)
      .order("created_at", { ascending: false }),
  ]);

  return NextResponse.json({
    opportunity,
    stageHistory: stageHistory ?? [],
    activities: activities ?? [],
    tasks: tasks ?? [],
    notes: notes ?? [],
    attachments: attachments ?? [],
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = crmOpportunityUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const updatePayload: Record<string, unknown> = {
      ...parsed.data,
      updated_by: auth.session.userId,
    };

    if (parsed.data.stage_id) {
      const { data: stage } = await supabase
        .from("crm_pipeline_stages")
        .select("is_won, is_lost")
        .eq("organization_id", orgId)
        .eq("id", parsed.data.stage_id)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      if (stage?.is_won) {
        updatePayload.won_at = nowIso;
        updatePayload.lost_at = null;
        updatePayload.closed_by = auth.session.userId;
      } else if (stage?.is_lost) {
        updatePayload.lost_at = nowIso;
        updatePayload.won_at = null;
        updatePayload.closed_by = auth.session.userId;
      } else {
        updatePayload.won_at = null;
        updatePayload.lost_at = null;
        updatePayload.closed_by = null;
      }
    }

    const { data, error } = await supabase
      .from("crm_opportunities")
      .update(updatePayload)
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible actualizar la oportunidad." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "opportunity",
      entityId: id,
      action: "opportunity.update",
      metadata: { fields: Object.keys(parsed.data) },
    });

    return NextResponse.json({ item: data });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("crm_opportunities")
    .update({
      archived_at: new Date().toISOString(),
      updated_by: auth.session.userId,
    })
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible archivar la oportunidad." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
