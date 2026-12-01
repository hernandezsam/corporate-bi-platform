import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createTrabajadorSchema = z.object({
  action: z.literal("create_trabajador"),
  nombre: z.string().trim().min(2, "Nombre del trabajador obligatorio.").max(140),
  rut: z.string().trim().max(24).optional().default(""),
  cargo: z.string().trim().max(100).optional().default("Operador FRP"),
  planta: z.string().trim().max(100).optional().default("Planta Principal"),
});

const createHhSchema = z.object({
  action: z.literal("create_hh"),
  fecha: z.string().trim().optional(),
  proyecto_id: z.string().uuid("Seleccione un proyecto."),
  trabajador_id: z.string().uuid().nullable().optional(),
  trabajador_nombre: z.string().trim().min(2, "Indique el trabajador.").max(140),
  horas_normales: z.coerce.number().min(0).max(24),
  horas_extras: z.coerce.number().min(0).max(24).optional().default(0),
  actividad: z.string().trim().max(200).optional().default(""),
  observaciones: z.string().trim().max(600).optional().default(""),
});

const payloadSchema = z.discriminatedUnion("action", [
  createTrabajadorSchema,
  createHhSchema,
]);

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const orgId = auth.session.organizationId;
    const d = parsed.data;

    if (d.action === "create_trabajador") {
      const { data, error } = await supabase
        .from("frp_trabajadores")
        .insert({
          organization_id: orgId,
          nombre: d.nombre,
          rut: d.rut,
          cargo: d.cargo,
          planta: d.planta,
        })
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ trabajador: data }, { status: 201 });
    }

    const { data, error } = await supabase
      .from("frp_hh_diarias")
      .insert({
        organization_id: orgId,
        fecha: d.fecha || new Date().toISOString().slice(0, 10),
        proyecto_id: d.proyecto_id,
        trabajador_id: d.trabajador_id || null,
        trabajador_nombre: d.trabajador_nombre,
        horas_normales: d.horas_normales,
        horas_extras: d.horas_extras,
        actividad: d.actividad,
        observaciones: d.observaciones,
        created_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ hh: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Error al registrar HH diarias." },
      { status: 500 }
    );
  }
}
