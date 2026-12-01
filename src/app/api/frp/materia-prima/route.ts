import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const insumoSchema = z.object({
  action: z.literal("create_insumo"),
  codigo: z.string().trim().max(30).optional().default(""),
  descripcion: z.string().trim().min(2, "Descripción obligatoria.").max(180),
  unidad: z.string().trim().min(1).max(20).optional().default("Kg"),
  categoria: z
    .enum(["FIBRAS", "RESINAS", "PEROXIDOS", "ACEROS", "MADERAS", "OTROS"])
    .optional()
    .default("FIBRAS"),
  stock_actual: z.coerce.number().optional().default(0),
  stock_minimo: z.coerce.number().min(0).optional().default(0),
});

const updateInsumoSchema = z.object({
  action: z.literal("update_insumo"),
  id: z.string().uuid(),
  codigo: z.string().trim().max(30).optional(),
  descripcion: z.string().trim().min(2).max(180).optional(),
  unidad: z.string().trim().min(1).max(20).optional(),
  categoria: z
    .enum(["FIBRAS", "RESINAS", "PEROXIDOS", "ACEROS", "MADERAS", "OTROS"])
    .optional(),
  stock_actual: z.coerce.number().optional(),
  stock_minimo: z.coerce.number().min(0).optional(),
});

const upsertPresupuestoSchema = z.object({
  action: z.literal("upsert_presupuesto"),
  proyecto_id: z.string().uuid(),
  insumo_id: z.string().uuid(),
  cantidad_presupuestada: z.coerce.number().min(0),
  unidad: z.string().trim().min(1).max(20).optional().default("Kg"),
  notas: z.string().trim().max(500).optional().default(""),
});

const upsertProyeccionSchema = z.object({
  action: z.literal("upsert_proyeccion"),
  proyecto_id: z.string().uuid(),
  insumo_id: z.string().uuid(),
  semana: z.string().trim().min(2).max(30),
  cantidad: z.coerce.number().min(0),
  nota: z.string().trim().max(400).optional().default(""),
});

const deletePresupuestoSchema = z.object({
  action: z.literal("delete_presupuesto"),
  id: z.string().uuid(),
});

const payloadSchema = z.discriminatedUnion("action", [
  insumoSchema,
  updateInsumoSchema,
  upsertPresupuestoSchema,
  upsertProyeccionSchema,
  deletePresupuestoSchema,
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
    const data = parsed.data;

    if (data.action === "create_insumo") {
      const { data: row, error } = await supabase
        .from("frp_insumos")
        .insert({
          organization_id: orgId,
          codigo: data.codigo.toUpperCase(),
          descripcion: data.descripcion,
          unidad: data.unidad,
          categoria: data.categoria,
          stock_actual: data.stock_actual,
          stock_minimo: data.stock_minimo,
        })
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ insumo: row }, { status: 201 });
    }

    if (data.action === "update_insumo") {
      const { id, action: _a, ...rest } = data;
      void _a;
      const { data: row, error } = await supabase
        .from("frp_insumos")
        .update({ ...rest, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("organization_id", orgId)
        .select("*")
        .single();
      if (error || !row) {
        return NextResponse.json(
          { error: error?.message || "Insumo no encontrado." },
          { status: 400 }
        );
      }
      return NextResponse.json({ insumo: row });
    }

    if (data.action === "upsert_presupuesto") {
      const { data: row, error } = await supabase
        .from("frp_proyecto_mp")
        .upsert(
          {
            organization_id: orgId,
            proyecto_id: data.proyecto_id,
            insumo_id: data.insumo_id,
            cantidad_presupuestada: data.cantidad_presupuestada,
            unidad: data.unidad,
            notas: data.notas,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "proyecto_id,insumo_id" }
        )
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ presupuesto: row });
    }

    if (data.action === "upsert_proyeccion") {
      const { data: row, error } = await supabase
        .from("frp_proyecciones")
        .upsert(
          {
            organization_id: orgId,
            proyecto_id: data.proyecto_id,
            insumo_id: data.insumo_id,
            semana: data.semana,
            cantidad: data.cantidad,
            nota: data.nota,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "proyecto_id,insumo_id,semana" }
        )
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ proyeccion: row });
    }

    if (data.action === "delete_presupuesto") {
      const { error } = await supabase
        .from("frp_proyecto_mp")
        .delete()
        .eq("id", data.id)
        .eq("organization_id", orgId);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Error al procesar operación de materia prima." },
      { status: 500 }
    );
  }
}
