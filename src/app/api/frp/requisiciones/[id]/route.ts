import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

const patchReqSchema = z.object({
  estado: z
    .enum(["borrador", "emitida", "parcial", "recibida", "anulada"])
    .optional(),
  proveedor: z.string().trim().max(140).optional(),
  fecha_esperada: z.string().trim().nullable().optional(),
  observaciones: z.string().trim().max(1000).optional(),
  ingresar_a_stock: z.boolean().optional().default(false),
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
    const parsed = patchReqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const orgId = auth.session.organizationId;

    const { data: currentReq } = await supabase
      .from("frp_requisiciones")
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (!currentReq) {
      return NextResponse.json(
        { error: "Requisición no encontrada." },
        { status: 404 }
      );
    }

    const { ingresar_a_stock, ...fields } = parsed.data;
    const patch: Record<string, unknown> = {
      ...fields,
      updated_at: new Date().toISOString(),
    };
    if (fields.fecha_esperada === "") patch.fecha_esperada = null;

    const { data: updated, error } = await supabase
      .from("frp_requisiciones")
      .update(patch)
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error || !updated) {
      return NextResponse.json(
        { error: error?.message || "No se pudo actualizar." },
        { status: 400 }
      );
    }

    // Si cambia a "recibida" y aún no estaba recibida, marcar ítems recibidos y opcionalmente ingresar al stock
    if (fields.estado === "recibida" && currentReq.estado !== "recibida") {
      const { data: items } = await supabase
        .from("frp_requisicion_items")
        .select("*")
        .eq("requisicion_id", id)
        .eq("organization_id", orgId);

      for (const item of items ?? []) {
        const cant = Number(item.cantidad ?? 0);
        const prevRec = Number(item.cantidad_recibida ?? 0);
        const delta = Math.max(0, cant - prevRec);

        await supabase
          .from("frp_requisicion_items")
          .update({ cantidad_recibida: cant })
          .eq("id", item.id);

        if (ingresar_a_stock && delta > 0 && item.insumo_id) {
          const { data: ins } = await supabase
            .from("frp_insumos")
            .select("stock_actual")
            .eq("id", item.insumo_id)
            .eq("organization_id", orgId)
            .maybeSingle();

          const nextStock = Number(ins?.stock_actual ?? 0) + delta;
          await supabase
            .from("frp_insumos")
            .update({
              stock_actual: nextStock,
              updated_at: new Date().toISOString(),
            })
            .eq("id", item.insumo_id)
            .eq("organization_id", orgId);

          await supabase.from("frp_movimientos").insert({
            organization_id: orgId,
            proyecto_id: updated.proyecto_id,
            insumo_id: item.insumo_id,
            tipo: "ingreso_mp",
            estado: "completado",
            fecha: new Date().toISOString().slice(0, 10),
            documento_ref: updated.folio,
            descripcion: `Recepción OC ${updated.folio} — ${item.descripcion}`,
            cantidad: delta,
            unidad: item.unidad || "Kg",
            responsable: auth.session.profile.full_name,
            created_by: auth.session.userId,
          });
        }
      }
    }

    const { data: finalItems } = await supabase
      .from("frp_requisicion_items")
      .select("*")
      .eq("requisicion_id", id)
      .eq("organization_id", orgId);

    return NextResponse.json({
      requisicion: { ...updated, items: finalItems ?? [] },
    });
  } catch {
    return NextResponse.json(
      { error: "Error al actualizar la requisición." },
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
    .from("frp_requisiciones")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
