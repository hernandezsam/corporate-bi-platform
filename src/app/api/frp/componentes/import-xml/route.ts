import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { parseMsProjectXml } from "@/lib/frp/msproject-xml";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const importSchema = z.object({
  proyecto_id: z.string().uuid("Seleccione un proyecto válido."),
  xml: z.string().min(40, "Archivo XML vacío o inválido.").max(5_000_000),
  reemplazar: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const tasks = parseMsProjectXml(parsed.data.xml);
    if (tasks.length === 0) {
      return NextResponse.json(
        {
          error:
            "No se encontraron tareas hoja válidas en el XML. Exporte el archivo desde MS Project usando Guardar como → XML.",
        },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const orgId = auth.session.organizationId;

    // Verificar pertenencia del proyecto a la empresa
    const { data: proy } = await supabase
      .from("frp_proyectos")
      .select("id")
      .eq("id", parsed.data.proyecto_id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (!proy) {
      return NextResponse.json(
        { error: "Proyecto no encontrado en esta empresa." },
        { status: 404 }
      );
    }

    if (parsed.data.reemplazar) {
      await supabase
        .from("frp_componentes")
        .delete()
        .eq("organization_id", orgId)
        .eq("proyecto_id", parsed.data.proyecto_id);
    }

    const rowsToInsert = tasks.map((t) => ({
      organization_id: orgId,
      proyecto_id: parsed.data.proyecto_id,
      uid_externo: t.uid_externo,
      descripcion: t.descripcion,
      cantidad: "",
      tipo_hito: "fabricacion",
      fecha_inicio: t.fecha_inicio,
      fecha_fin: t.fecha_fin,
      porcentaje: t.porcentaje,
      estado: t.estado,
      hh_estimadas: t.hh_estimadas,
      orden: t.orden,
      notas: "Importado desde MS Project XML",
    }));

    const { data: inserted, error } = await supabase
      .from("frp_componentes")
      .insert(rowsToInsert)
      .select("*");

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // Actualizar fechas y avance promedio del proyecto
    const starts = tasks
      .map((t) => t.fecha_inicio)
      .filter((d): d is string => Boolean(d))
      .sort();
    const ends = tasks
      .map((t) => t.fecha_fin)
      .filter((d): d is string => Boolean(d))
      .sort();
    const avgPct =
      tasks.reduce((acc, t) => acc + t.porcentaje, 0) / tasks.length;

    await supabase
      .from("frp_proyectos")
      .update({
        avance_pct: Math.round(avgPct * 100) / 100,
        ...(starts[0] ? { fecha_inicio: starts[0] } : {}),
        ...(ends[ends.length - 1] ? { fecha_fin: ends[ends.length - 1] } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.proyecto_id)
      .eq("organization_id", orgId);

    return NextResponse.json({
      imported_count: inserted?.length ?? 0,
      componentes: inserted ?? [],
    });
  } catch {
    return NextResponse.json(
      { error: "Error al importar el cronograma XML de MS Project." },
      { status: 500 }
    );
  }
}
