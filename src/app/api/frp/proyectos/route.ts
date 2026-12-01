import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createProyectoSchema = z.object({
  codigo: z.string().trim().min(2, "El código es obligatorio.").max(40),
  nombre: z.string().trim().min(2, "El nombre es obligatorio.").max(180),
  cliente: z.string().trim().max(140).optional().default(""),
  planta: z.string().trim().max(100).optional().default("Sede Principal"),
  tipo: z.enum(["Obra", "Planta", "Servicio"]).optional().default("Servicio"),
  etapa: z
    .enum([
      "borrador",
      "activado",
      "planificado",
      "en_ejecucion",
      "por_cerrar",
      "cerrado",
    ])
    .optional()
    .default("activado"),
  fecha_inicio: z.string().trim().nullable().optional(),
  fecha_fin: z.string().trim().nullable().optional(),
  avance_pct: z.coerce.number().min(0).max(100).optional().default(0),
  hh_presupuestadas: z.coerce.number().min(0).optional().default(0),
  notas: z.string().trim().max(2000).optional().default(""),
});

export async function GET(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("frp_proyectos")
    .select("*")
    .eq("organization_id", auth.session.organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ proyectos: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createProyectoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    if (
      parsed.data.fecha_inicio &&
      parsed.data.fecha_fin &&
      parsed.data.fecha_fin < parsed.data.fecha_inicio
    ) {
      return NextResponse.json(
        { error: "La fecha de término no puede ser anterior a la fecha de inicio." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("frp_proyectos")
      .insert({
        organization_id: auth.session.organizationId,
        codigo: parsed.data.codigo.toUpperCase(),
        nombre: parsed.data.nombre,
        cliente: parsed.data.cliente,
        planta: parsed.data.planta,
        tipo: parsed.data.tipo,
        etapa: parsed.data.etapa,
        fecha_inicio: parsed.data.fecha_inicio || null,
        fecha_fin: parsed.data.fecha_fin || null,
        avance_pct: parsed.data.avance_pct,
        hh_presupuestadas: parsed.data.hh_presupuestadas,
        notas: parsed.data.notas,
        created_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      const msg = error.message.toLowerCase().includes("duplicate")
        ? "Ya existe un proyecto con ese código en esta empresa."
        : error.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    return NextResponse.json({ proyecto: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Error inesperado al crear el proyecto." },
      { status: 500 }
    );
  }
}
