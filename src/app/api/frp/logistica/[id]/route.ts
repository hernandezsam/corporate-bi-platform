import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

const patchMovSchema = z.object({
  estado: z.enum(["pendiente", "en_transito", "completado"]).optional(),
  documento_ref: z.string().trim().max(80).optional(),
  observaciones: z.string().trim().max(1000).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = patchMovSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("frp_movimientos")
      .update(parsed.data)
      .eq("id", id)
      .eq("organization_id", auth.session.organizationId)
      .select("*")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Movimiento no encontrado." },
        { status: 400 }
      );
    }
    return NextResponse.json({ movimiento: data });
  } catch {
    return NextResponse.json(
      { error: "Error al actualizar movimiento." },
      { status: 500 }
    );
  }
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

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("frp_movimientos")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
