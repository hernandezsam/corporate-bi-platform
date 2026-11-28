import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updateAllowedHostSchema } from "@/lib/validators";
import { logAdminAction } from "@/lib/audit";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de dominio inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = updateAllowedHostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("allowed_module_hosts")
      .update(parsed.data)
      .eq("id", id)
      .select("*")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: "No fue posible actualizar el dominio." },
        { status: 500 }
      );
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "host.update",
      targetType: "module",
      targetId: id,
      metadata: {
        hostname: data.hostname,
        active: data.active,
        host_type: data.host_type,
      },
    });

    return NextResponse.json({ host: data });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de dominio inválido." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("allowed_module_hosts")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible eliminar el dominio." },
      { status: 500 }
    );
  }

  await logAdminAction({
    actorId: auth.session.userId,
    actorEmail: auth.session.profile.email,
    action: "host.delete",
    targetType: "module",
    targetId: id,
  });

  return NextResponse.json({ ok: true });
}
