import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

const updateCompSchema = z.object({
  descripcion: z.string().trim().min(2).max(240).optional(),
  cantidad: z.string().trim().max(60).optional(),
  tipo_hito: z.enum(["fabricacion", "despacho", "ambos", "general"]).optional(),
  fecha_inicio: z.string().trim().nullable().optional(),
  fecha_fin: z.string().trim().nullable().optional(),
  porcentaje: z.coerce.number().min(0).max(100).optional(),
  estado: z
    .enum(["Pendiente", "En Fabricación", "Retrasado", "Finalizado"])
    .optional(),
  hh_estimadas: z.coerce.number().min(0).optional(),
  orden: z.coerce.number().int().optional(),
  notas: z.string().trim().max(1000).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function recalcProjectProgress(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  orgId: string,
  proyectoId: string
) {
  const { data: allComps } = await supabase
    .from("frp_componentes")
    .select("porcentaje")
    .eq("organization_id", orgId)
    .eq("proyecto_id", proyectoId);

  const avg =
    allComps && allComps.length > 0
      ? allComps.reduce((acc, c) => acc + Number(c.porcentaje ?? 0), 0) /
        allComps.length
      : 0;

  await supabase
    .from("frp_proyectos")
    .update({
      avance_pct: Math.round(avg * 100) / 100,
      updated_at: new Date().toISOString(),
    })
    .eq("id", proyectoId)
    .eq("organization_id", orgId);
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
    const parsed = updateCompSchema.safeParse(body);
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
    if (parsed.data.fecha_inicio === "") patch.fecha_inicio = null;
    if (parsed.data.fecha_fin === "") patch.fecha_fin = null;
    if (parsed.data.porcentaje !== undefined && !parsed.data.estado) {
      patch.estado =
        parsed.data.porcentaje >= 100
          ? "Finalizado"
          : parsed.data.porcentaje > 0
            ? "En Fabricación"
            : "Pendiente";
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("frp_componentes")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", auth.session.organizationId)
      .select("*")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Componente no encontrado." },
        { status: 400 }
      );
    }

    await recalcProjectProgress(
      supabase,
      auth.session.organizationId,
      data.proyecto_id as string
    );

    return NextResponse.json({ componente: data });
  } catch {
    return NextResponse.json(
      { error: "Error al actualizar componente." },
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
  const { data: existing } = await supabase
    .from("frp_componentes")
    .select("proyecto_id")
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId)
    .maybeSingle();

  const { error } = await supabase
    .from("frp_componentes")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (existing?.proyecto_id) {
    await recalcProjectProgress(
      supabase,
      auth.session.organizationId,
      existing.proyecto_id as string
    );
  }

  return NextResponse.json({ ok: true });
}
