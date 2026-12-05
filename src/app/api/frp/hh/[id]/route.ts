import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const canManageTeam =
    auth.session.isAdmin || auth.session.profile.role === "ORG_ADMIN";
  const activeUserName =
    auth.session.profile.full_name.trim() || auth.session.profile.email;

  const supabase = await createServerSupabaseClient();

  if (!canManageTeam) {
    const { data: existing } = await supabase
      .from("frp_hh_diarias")
      .select("id, trabajador_nombre, created_by")
      .eq("id", id)
      .eq("organization_id", auth.session.organizationId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { error: "Registro de HH no encontrado." },
        { status: 404 }
      );
    }

    const isOwner =
      String(existing.trabajador_nombre).trim().toLowerCase() ===
        activeUserName.toLowerCase() ||
      existing.created_by === auth.session.userId;

    if (!isOwner) {
      return NextResponse.json(
        { error: "Solo puedes eliminar tus propios registros de HH." },
        { status: 403 }
      );
    }
  }

  const { error } = await supabase
    .from("frp_hh_diarias")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
