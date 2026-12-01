import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const reqItemSchema = z.object({
  insumo_id: z.string().uuid().nullable().optional(),
  descripcion: z.string().trim().min(1, "Descripción de ítem requerida.").max(200),
  cantidad: z.coerce.number().positive("Cantidad debe ser mayor a 0."),
  unidad: z.string().trim().min(1).max(20).optional().default("Kg"),
});

const createReqSchema = z.object({
  proyecto_id: z.string().uuid("Seleccione un proyecto."),
  folio: z.string().trim().min(2, "Ingrese un folio de requisición.").max(50),
  estado: z
    .enum(["borrador", "emitida", "parcial", "recibida", "anulada"])
    .optional()
    .default("emitida"),
  semana: z.string().trim().max(30).optional().default(""),
  fecha_emision: z.string().trim().optional(),
  fecha_esperada: z.string().trim().nullable().optional(),
  proveedor: z.string().trim().max(140).optional().default(""),
  observaciones: z.string().trim().max(1000).optional().default(""),
  items: z.array(reqItemSchema).min(1, "Agregue al menos un ítem."),
});

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createReqSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const supabase = await createServerSupabaseClient();
    const orgId = auth.session.organizationId;

    const { data: reqRow, error: reqError } = await supabase
      .from("frp_requisiciones")
      .insert({
        organization_id: orgId,
        proyecto_id: d.proyecto_id,
        folio: d.folio.toUpperCase(),
        estado: d.estado,
        semana: d.semana,
        fecha_emision: d.fecha_emision || new Date().toISOString().slice(0, 10),
        fecha_esperada: d.fecha_esperada || null,
        proveedor: d.proveedor,
        observaciones: d.observaciones,
        created_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (reqError || !reqRow) {
      const msg = reqError?.message.toLowerCase().includes("duplicate")
        ? "Ya existe una requisición con ese folio."
        : reqError?.message || "No se pudo crear la requisición.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const itemsPayload = d.items.map((it) => ({
      organization_id: orgId,
      requisicion_id: reqRow.id,
      insumo_id: it.insumo_id || null,
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      cantidad_recibida: d.estado === "recibida" ? it.cantidad : 0,
      unidad: it.unidad,
    }));

    const { data: insertedItems, error: itemsErr } = await supabase
      .from("frp_requisicion_items")
      .insert(itemsPayload)
      .select("*");

    if (itemsErr) {
      return NextResponse.json({ error: itemsErr.message }, { status: 400 });
    }

    return NextResponse.json(
      { requisicion: { ...reqRow, items: insertedItems ?? [] } },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Error al crear la requisición." },
      { status: 500 }
    );
  }
}
