import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createMovSchema = z.object({
  proyecto_id: z.string().uuid().nullable().optional(),
  insumo_id: z.string().uuid().nullable().optional(),
  tipo: z.enum(["ingreso_mp", "consumo_mp", "despacho", "ajuste_stock"]),
  estado: z
    .enum(["pendiente", "en_transito", "completado"])
    .optional()
    .default("completado"),
  fecha: z.string().trim().optional(),
  documento_ref: z.string().trim().max(80).optional().default(""),
  descripcion: z.string().trim().min(2, "Descripción obligatoria.").max(240),
  cantidad: z.coerce.number(),
  unidad: z.string().trim().min(1).max(20).optional().default("Kg"),
  destino: z.string().trim().max(140).optional().default(""),
  responsable: z.string().trim().max(120).optional().default(""),
  observaciones: z.string().trim().max(1000).optional().default(""),
});

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createMovSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const supabase = await createServerSupabaseClient();
    const orgId = auth.session.organizationId;

    const { data: mov, error } = await supabase
      .from("frp_movimientos")
      .insert({
        organization_id: orgId,
        proyecto_id: d.proyecto_id || null,
        insumo_id: d.insumo_id || null,
        tipo: d.tipo,
        estado: d.estado,
        fecha: d.fecha || new Date().toISOString().slice(0, 10),
        documento_ref: d.documento_ref,
        descripcion: d.descripcion,
        cantidad: d.cantidad,
        unidad: d.unidad,
        destino: d.destino,
        responsable: d.responsable || auth.session.profile.full_name,
        observaciones: d.observaciones,
        created_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error || !mov) {
      return NextResponse.json(
        { error: error?.message || "No se pudo registrar el movimiento." },
        { status: 400 }
      );
    }

    // Actualizar stock automáticamente si aplica a un insumo
    if (d.insumo_id && d.tipo !== "despacho") {
      const { data: ins } = await supabase
        .from("frp_insumos")
        .select("stock_actual")
        .eq("id", d.insumo_id)
        .eq("organization_id", orgId)
        .maybeSingle();

      if (ins) {
        const current = Number(ins.stock_actual ?? 0);
        let next = current;
        if (d.tipo === "ingreso_mp") next = current + Math.abs(d.cantidad);
        else if (d.tipo === "consumo_mp")
          next = Math.max(0, current - Math.abs(d.cantidad));
        else if (d.tipo === "ajuste_stock") next = Math.max(0, current + d.cantidad);

        await supabase
          .from("frp_insumos")
          .update({
            stock_actual: Math.round(next * 100) / 100,
            updated_at: new Date().toISOString(),
          })
          .eq("id", d.insumo_id)
          .eq("organization_id", orgId);
      }
    }

    return NextResponse.json({ movimiento: mov }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Error al registrar movimiento de logística/stock." },
      { status: 500 }
    );
  }
}
