import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmOpportunityStageMoveSchema } from "@/lib/crm/validators";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Mueve una oportunidad de etapa en el Kanban, recalculando probabilidad,
 * registrando fecha/usuario de cierre si es Ganada/Perdida y dejando auditoría.
 */
export async function POST(request: Request, context: RouteContext) {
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
    const parsed = crmOpportunityStageMoveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data: stage } = await supabase
      .from("crm_pipeline_stages")
      .select("*")
      .eq("organization_id", orgId)
      .eq("id", parsed.data.stage_id)
      .maybeSingle();

    if (!stage) {
      return NextResponse.json({ error: "Etapa no encontrada." }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      stage_id: stage.id,
      probability: parsed.data.probability ?? stage.default_probability,
      updated_by: auth.session.userId,
    };

    if (stage.is_won) {
      updatePayload.won_at = nowIso;
      updatePayload.lost_at = null;
      updatePayload.closed_by = auth.session.userId;
      updatePayload.loss_reason = "";
    } else if (stage.is_lost) {
      updatePayload.lost_at = nowIso;
      updatePayload.won_at = null;
      updatePayload.closed_by = auth.session.userId;
      if (parsed.data.loss_reason !== undefined) {
        updatePayload.loss_reason = parsed.data.loss_reason;
      }
    } else {
      updatePayload.won_at = null;
      updatePayload.lost_at = null;
      updatePayload.closed_by = null;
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
        { error: "No fue posible mover la oportunidad de etapa." },
        { status: 500 }
      );
    }

    // Si es ganada y tiene empresa asociada, marcarla automáticamente como Cliente activo
    if (stage.is_won && data.company_id) {
      await supabase
        .from("crm_companies")
        .update({
          commercial_status: "activo",
          updated_by: auth.session.userId,
        })
        .eq("id", data.company_id)
        .eq("organization_id", orgId);
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "opportunity",
      entityId: id,
      action: stage.is_won
        ? "opportunity.won"
        : stage.is_lost
          ? "opportunity.lost"
          : "opportunity.stage_move",
      metadata: {
        stage_id: stage.id,
        stage_name: stage.name,
        loss_reason: parsed.data.loss_reason || null,
        note: parsed.data.note || null,
      },
    });

    return NextResponse.json({ item: data });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
