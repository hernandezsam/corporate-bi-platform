import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmCompanyUpdateSchema } from "@/lib/crm/validators";
import { formatChileanRut, normalizeChileanRut } from "@/lib/crm/rut";
import { convertToClp } from "@/lib/crm/datetime";
import type { CrmCompany360Data } from "@/types/crm";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Ficha 360° completa de una empresa en una sola llamada paralela optimizada.
 */
export async function GET(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de empresa inválido." }, { status: 400 });
  }

  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();
  const { data: company } = await supabase
    .from("crm_companies")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!company) {
    return NextResponse.json(
      { error: "Empresa no encontrada o sin acceso autorizado." },
      { status: 404 }
    );
  }

  const [
    { data: settingsRows },
    { data: stages },
    { data: contacts },
    { data: opportunities },
    { data: activities },
    { data: tasks },
    { data: events },
    { data: notes },
    { data: attachments },
  ] = await Promise.all([
    supabase.from("crm_settings").select("key, value").eq("organization_id", orgId),
    supabase.from("crm_pipeline_stages").select("id, name, is_won, is_lost").eq("organization_id", orgId),
    supabase
      .from("crm_contacts")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .is("archived_at", null)
      .order("first_name", { ascending: true }),
    supabase
      .from("crm_opportunities")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .is("archived_at", null)
      .order("updated_at", { ascending: false }),
    supabase
      .from("crm_activities")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .order("activity_date", { ascending: false })
      .limit(100),
    supabase
      .from("crm_tasks")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .order("due_date", { ascending: true }),
    supabase
      .from("crm_events")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .order("start_at", { ascending: false })
      .limit(50),
    supabase
      .from("crm_notes")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("crm_attachments")
      .select("*")
      .eq("organization_id", orgId)
      .eq("company_id", id)
      .order("created_at", { ascending: false }),
  ]);

  const oppIds = (opportunities ?? []).map((o) => o.id);
  const { data: stageHistory } =
    oppIds.length > 0
      ? await supabase
          .from("crm_stage_history")
          .select("*")
          .in("opportunity_id", oppIds)
          .order("changed_at", { ascending: false })
          .limit(50)
      : { data: [] };

  const settingsMap = new Map((settingsRows ?? []).map((s) => [s.key, s.value]));
  const ufRate = Number(settingsMap.get("uf_reference_clp") || "38500") || 38500;
  const usdRate = Number(settingsMap.get("usd_reference_clp") || "960") || 960;
  const stageMap = new Map((stages ?? []).map((s) => [s.id, s]));
  const oppTitleMap = new Map((opportunities ?? []).map((o) => [o.id, o.title]));

  let openPipelineClp = 0;
  let wonSalesClp = 0;
  let wonCount = 0;

  for (const opp of opportunities ?? []) {
    const st = stageMap.get(opp.stage_id);
    const valClp = convertToClp(opp.estimated_value, opp.currency, ufRate, usdRate);
    if (st?.is_won) {
      wonCount++;
      wonSalesClp += valClp;
    } else if (!st?.is_lost) {
      openPipelineClp += valClp;
    }
  }

  const nowIso = new Date().toISOString();
  const nextEvent = (events ?? [])
    .filter((e) => e.status !== "cancelado" && e.start_at >= nowIso)
    .sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  const nextTask = (tasks ?? [])
    .filter(
      (t) =>
        (t.status === "pendiente" || t.status === "en_progreso") &&
        Boolean(t.due_date)
    )
    .sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""))[0];

  let nextCommitmentAt: string | null = null;
  let nextCommitmentTitle: string | null = null;
  if (nextEvent && nextTask?.due_date) {
    if (nextEvent.start_at <= nextTask.due_date) {
      nextCommitmentAt = nextEvent.start_at;
      nextCommitmentTitle = nextEvent.title;
    } else {
      nextCommitmentAt = nextTask.due_date;
      nextCommitmentTitle = nextTask.title;
    }
  } else if (nextEvent) {
    nextCommitmentAt = nextEvent.start_at;
    nextCommitmentTitle = nextEvent.title;
  } else if (nextTask?.due_date) {
    nextCommitmentAt = nextTask.due_date;
    nextCommitmentTitle = nextTask.title;
  }

  const history = (stageHistory ?? []).map((h) => ({
    id: h.id,
    date: h.changed_at,
    kind: "stage" as const,
    title: oppTitleMap.get(h.opportunity_id) || "Oportunidad",
    detail: h.from_stage_id
      ? `Cambio de etapa: ${stageMap.get(h.from_stage_id)?.name || "—"} → ${stageMap.get(h.to_stage_id)?.name || "—"}`
      : `Creada en etapa: ${stageMap.get(h.to_stage_id)?.name || "—"}`,
    actorId: h.changed_by,
  }));

  const payload: CrmCompany360Data = {
    company,
    summary: {
      opportunitiesCount: (opportunities ?? []).length,
      openPipelineClp: Math.round(openPipelineClp),
      wonSalesClp: Math.round(wonSalesClp),
      wonCount,
      lastInteractionAt: activities?.[0]?.activity_date ?? null,
      nextCommitmentAt,
      nextCommitmentTitle,
    },
    contacts: contacts ?? [],
    opportunities: opportunities ?? [],
    activities: activities ?? [],
    tasks: tasks ?? [],
    events: events ?? [],
    notes: notes ?? [],
    attachments: attachments ?? [],
    history,
  };

  return NextResponse.json(payload);
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de empresa inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = crmCompanyUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const updatePayload: Record<string, unknown> = {
      ...parsed.data,
      updated_by: auth.session.userId,
    };

    if (parsed.data.rut !== undefined) {
      const norm = normalizeChileanRut(parsed.data.rut);
      updatePayload.rut = norm ? formatChileanRut(norm) : null;
      updatePayload.rut_normalized = norm;
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_companies")
      .update(updatePayload)
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error) {
      const msg =
        error.code === "23505"
          ? "Ya existe otra empresa activa con ese RUT."
          : "No fue posible actualizar la empresa.";
      return NextResponse.json(
        { error: msg },
        { status: error.code === "23505" ? 409 : 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "company",
      entityId: id,
      action: "company.update",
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

  const { searchParams } = new URL(request.url);
  const hard = searchParams.get("hard") === "1" && auth.session.isOrgAdmin;
  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();

  if (hard) {
    const { error } = await supabase
      .from("crm_companies")
      .delete()
      .eq("id", id)
      .eq("organization_id", orgId);
    if (error) {
      return NextResponse.json(
        { error: "No fue posible eliminar la empresa." },
        { status: 500 }
      );
    }
  } else {
    const { error } = await supabase
      .from("crm_companies")
      .update({
        active: false,
        archived_at: new Date().toISOString(),
        updated_by: auth.session.userId,
      })
      .eq("id", id)
      .eq("organization_id", orgId);
    if (error) {
      return NextResponse.json(
        { error: "No fue posible archivar la empresa." },
        { status: 500 }
      );
    }
  }

  await logCrmAudit({
    organizationId: orgId,
    actorId: auth.session.userId,
    actorEmail: auth.session.profile.email,
    entityType: "company",
    entityId: id,
    action: hard ? "company.delete" : "company.archive",
  });

  return NextResponse.json({ ok: true });
}
