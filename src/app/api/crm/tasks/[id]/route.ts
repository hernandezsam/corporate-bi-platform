import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmTaskUpdateSchema } from "@/lib/crm/validators";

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
    const parsed = crmTaskUpdateSchema.safeParse(body);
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
    if (parsed.data.status === "completada") {
      payload.completed_at = new Date().toISOString();
    } else if (parsed.data.status) {
      payload.completed_at = null;
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_tasks")
      .update(payload)
      .eq("id", id)
      .eq("organization_id", auth.session.activeOrgId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible actualizar la tarea." },
        { status: 500 }
      );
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
    .from("crm_tasks")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);
  if (error) {
    return NextResponse.json(
      { error: "No fue posible eliminar la tarea." },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true });
}
