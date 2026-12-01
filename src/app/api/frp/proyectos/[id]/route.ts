import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

const updateProyectoSchema = z.object({
  codigo: z.string().trim().min(2).max(40).optional(),
  nombre: z.string().trim().min(2).max(180).optional(),
  cliente: z.string().trim().max(140).optional(),
  planta: z.string().trim().max(100).optional(),
  tipo: z.enum(["Obra", "Planta", "Servicio"]).optional(),
  etapa: z
    .enum([
      "borrador",
      "activado",
      "planificado",
      "en_ejecucion",
      "por_cerrar",
      "cerrado",
    ])
    .optional(),
  fecha_inicio: z.string().trim().nullable().optional(),
  fecha_fin: z.string().trim().nullable().optional(),
  avance_pct: z.coerce.number().min(0).max(100).optional(),
  hh_presupuestadas: z.coerce.number().min(0).optional(),
  notas: z.string().trim().max(2000).optional(),
  activo: z.boolean().optional(),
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
    const parsed = updateProyectoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const patch: Record<string, unknown> = {
      ...parsed.data,
      updated_at: new Date().toISOString(),
    };
    if (typeof parsed.data.codigo === "string") {
      patch.codigo = parsed.data.codigo.toUpperCase();
    }
    if (parsed.data.fecha_inicio === "") patch.fecha_inicio = null;
    if (parsed.data.fecha_fin === "") patch.fecha_fin = null;

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("frp_proyectos")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", auth.session.organizationId)
      .select("*")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Proyecto no encontrado." },
        { status: 400 }
      );
    }
    return NextResponse.json({ proyecto: data });
  } catch {
    return NextResponse.json(
      { error: "Error al actualizar el proyecto." },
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
    .from("frp_proyectos")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
