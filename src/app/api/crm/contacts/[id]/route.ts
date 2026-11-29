import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmContactUpdateSchema } from "@/lib/crm/validators";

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
  const { data: contact } = await supabase
    .from("crm_contacts")
    .select("*, crm_companies(id, legal_name, rut)")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!contact) {
    return NextResponse.json({ error: "Contacto no encontrado." }, { status: 404 });
  }

  const [{ data: activities }, { data: tasks }, { data: events }, { data: opportunities }, { data: notes }] =
    await Promise.all([
      supabase
        .from("crm_activities")
        .select("*")
        .eq("organization_id", orgId)
        .eq("contact_id", id)
        .order("activity_date", { ascending: false })
        .limit(50),
      supabase
        .from("crm_tasks")
        .select("*")
        .eq("organization_id", orgId)
        .eq("contact_id", id)
        .order("due_date", { ascending: true }),
      supabase
        .from("crm_events")
        .select("*")
        .eq("organization_id", orgId)
        .eq("contact_id", id)
        .order("start_at", { ascending: false })
        .limit(30),
      supabase
        .from("crm_opportunities")
        .select("*")
        .eq("organization_id", orgId)
        .eq("contact_id", id)
        .is("archived_at", null)
        .order("updated_at", { ascending: false }),
      supabase
        .from("crm_notes")
        .select("*")
        .eq("organization_id", orgId)
        .eq("contact_id", id)
        .order("created_at", { ascending: false }),
    ]);

  return NextResponse.json({
    contact,
    activities: activities ?? [],
    tasks: tasks ?? [],
    events: events ?? [],
    opportunities: opportunities ?? [],
    notes: notes ?? [],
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
    const parsed = crmContactUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_contacts")
      .update({ ...parsed.data, updated_by: auth.session.userId })
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible actualizar el contacto." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "contact",
      entityId: id,
      action: "contact.update",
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
    .from("crm_contacts")
    .update({
      active: false,
      status: "inactivo",
      archived_at: new Date().toISOString(),
      updated_by: auth.session.userId,
    })
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible archivar el contacto." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
