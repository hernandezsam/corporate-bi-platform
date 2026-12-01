import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createCompSchema = z.object({
  proyecto_id: z.string().uuid("Seleccione un proyecto válido."),
  descripcion: z.string().trim().min(2, "La descripción es obligatoria.").max(240),
  cantidad: z.string().trim().max(60).optional().default(""),
  tipo_hito: z
    .enum(["fabricacion", "despacho", "ambos", "general"])
    .optional()
    .default("fabricacion"),
  fecha_inicio: z.string().trim().nullable().optional(),
  fecha_fin: z.string().trim().nullable().optional(),
  porcentaje: z.coerce.number().min(0).max(100).optional().default(0),
  estado: z
    .enum(["Pendiente", "En Fabricación", "Retrasado", "Finalizado"])
    .optional(),
  hh_estimadas: z.coerce.number().min(0).optional().default(0),
  orden: z.coerce.number().int().optional().default(0),
  notas: z.string().trim().max(1000).optional().default(""),
});

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createCompSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const derivedEstado =
      d.estado ??
      (d.porcentaje >= 100
        ? "Finalizado"
        : d.porcentaje > 0
          ? "En Fabricación"
          : "Pendiente");

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("frp_componentes")
      .insert({
        organization_id: auth.session.organizationId,
        proyecto_id: d.proyecto_id,
        descripcion: d.descripcion,
        cantidad: d.cantidad,
        tipo_hito: d.tipo_hito,
        fecha_inicio: d.fecha_inicio || null,
        fecha_fin: d.fecha_fin || null,
        porcentaje: d.porcentaje,
        estado: derivedEstado,
        hh_estimadas: d.hh_estimadas,
        orden: d.orden,
        notas: d.notas,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // Recalcular avance promedio del proyecto
    const { data: allComps } = await supabase
      .from("frp_componentes")
      .select("porcentaje")
      .eq("organization_id", auth.session.organizationId)
      .eq("proyecto_id", d.proyecto_id);
    if (allComps && allComps.length > 0) {
      const avg =
        allComps.reduce((acc, c) => acc + Number(c.porcentaje ?? 0), 0) /
        allComps.length;
      await supabase
        .from("frp_proyectos")
        .update({
          avance_pct: Math.round(avg * 100) / 100,
          updated_at: new Date().toISOString(),
        })
        .eq("id", d.proyecto_id)
        .eq("organization_id", auth.session.organizationId);
    }

    return NextResponse.json({ componente: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Error al crear el componente del Gantt." },
      { status: 500 }
    );
  }
}
