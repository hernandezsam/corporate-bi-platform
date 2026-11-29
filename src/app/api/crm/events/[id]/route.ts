import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmEventUpdateSchema } from "@/lib/crm/validators";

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
    const parsed = crmEventUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const { attendee_user_ids, ...eventPatch } = parsed.data;
    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();

    const { data, error } = await supabase
      .from("crm_events")
      .update({ ...eventPatch, updated_by: auth.session.userId })
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible actualizar el evento." },
        { status: 500 }
      );
    }

    if (attendee_user_ids !== undefined) {
      await supabase
        .from("crm_event_attendees")
        .delete()
        .eq("event_id", id)
        .eq("organization_id", orgId);
      if (attendee_user_ids.length > 0) {
        const rows = Array.from(new Set(attendee_user_ids)).map((uid) => ({
          organization_id: orgId,
          event_id: id,
          user_id: uid,
          response_status: "pendiente",
        }));
        await supabase.from("crm_event_attendees").insert(rows);
      }
    }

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
    .from("crm_events")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);
  if (error) {
    return NextResponse.json(
      { error: "No fue posible eliminar el evento." },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true });
}
