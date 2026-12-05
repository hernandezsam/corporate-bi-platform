import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const uuidSchema = z.string().uuid();

const receiveSchema = z.object({
  location_id: z.string().uuid("Selecciona la bodega de recepción."),
  document_type: z
    .enum(["factura", "guia", "boleta", "otro"])
    .optional()
    .default("factura"),
  document_number: z.string().trim().max(80).optional().default(""),
  document_storage_path: z.string().trim().max(320).optional().default(""),
  document_file_name: z.string().trim().max(180).optional().default(""),
  document_mime_type: z.string().trim().max(100).optional().default(""),
  document_file_size: z.coerce.number().int().min(0).optional().default(0),
  notes: z.string().trim().max(500).optional().default(""),
  items: z
    .array(
      z.object({
        purchase_order_item_id: z.string().uuid(),
        received_qty: z.coerce.number().positive(),
        unit_cost: z.coerce.number().min(0).optional(),
        lot_code: z.string().trim().max(80).optional().default(""),
        manufactured_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .or(z.literal(""))
          .optional()
          .default(""),
        expiration_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .or(z.literal(""))
          .optional()
          .default(""),
      })
    )
    .min(1, "Ingresa al menos un ítem con cantidad recibida mayor a 0."),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "purchasing",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      { error: "No cuentas con permisos para registrar recepciones." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de OC inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = receiveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const orgId = auth.session.organizationId;

  // Validar que un adjunto pertenezca estrictamente a la empresa activa
  if (
    d.document_storage_path &&
    !d.document_storage_path.startsWith(`jumpseller/purchases/${orgId}/`)
  ) {
    return NextResponse.json(
      { error: "Ruta de documento adjunto inválida para esta empresa." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();

  const { data: result, error } = await supabase.rpc(
    "jumpseller_receive_purchase_order",
    {
      p_org_id: orgId,
      p_purchase_order_id: id,
      p_location_id: d.location_id,
      p_document_type: d.document_type,
      p_document_number: d.document_number,
      p_document_storage_path: d.document_storage_path,
      p_document_file_name: d.document_file_name,
      p_document_mime_type: d.document_mime_type,
      p_document_file_size: d.document_file_size,
      p_notes: d.notes,
      p_items: d.items,
    }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await supabase.rpc("jumpseller_refresh_lots_and_alerts", { p_org_id: orgId });

  return NextResponse.json({ ok: true, result }, { status: 201 });
}
