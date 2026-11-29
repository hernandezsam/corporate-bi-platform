import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmLeadUpdateSchema } from "@/lib/crm/validators";
import { formatChileanRut, normalizeChileanRut } from "@/lib/crm/rut";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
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
    const parsed = crmLeadUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const payload: Record<string, unknown> = {
      ...parsed.data,
      updated_by: auth.session.userId,
    };
    if (parsed.data.rut !== undefined) {
      const norm = normalizeChileanRut(parsed.data.rut);
      payload.rut = norm ? formatChileanRut(norm) : null;
      payload.rut_normalized = norm;
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_leads")
      .update(payload)
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible actualizar el prospecto." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "lead",
      entityId: id,
      action: "lead.update",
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
    .from("crm_leads")
    .update({
      archived_at: new Date().toISOString(),
      updated_by: auth.session.userId,
    })
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible archivar el prospecto." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
