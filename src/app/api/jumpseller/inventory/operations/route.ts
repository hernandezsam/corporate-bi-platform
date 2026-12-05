import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const operationSchema = z.object({
  operation: z.enum([
    "inbound",
    "outbound",
    "adjustment_pos",
    "adjustment_neg",
    "shrinkage",
    "damage",
    "return_in",
    "transfer",
    "physical_count",
  ]),
  variant_id: z.string().uuid("Selecciona una variante/SKU."),
  location_id: z.string().uuid("Selecciona una ubicación."),
  quantity: z.coerce.number().min(0).max(9999999).optional().default(0),
  counted_qty: z.coerce.number().min(0).max(9999999).nullable().optional(),
  reason: z.string().trim().min(2, "Indica el motivo o justificación.").max(240),
  reference_document: z.string().trim().max(120).optional().default(""),
  supplier_name: z.string().trim().max(160).optional().default(""),
  notes: z.string().trim().max(600).optional().default(""),
  unit_cost: z.coerce.number().min(0).max(999999999).nullable().optional(),
  lot_id: z.string().uuid().nullable().optional(),
  lot_code: z.string().trim().max(100).nullable().optional(),
  manufactured_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  expiration_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  target_location_id: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      {
        error:
          "Solo Administrador o Encargado de inventario pueden registrar operaciones de stock.",
      },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = operationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: rpcResult, error: rpcError } = await supabase.rpc(
    "jumpseller_record_inventory_operation",
    {
      p_org_id: orgId,
      p_operation: d.operation,
      p_variant_id: d.variant_id,
      p_location_id: d.location_id,
      p_quantity: d.quantity,
      p_reason: d.reason,
      p_reference_document: d.reference_document,
      p_supplier_name: d.supplier_name,
      p_notes: d.notes,
      p_unit_cost: d.unit_cost ?? null,
      p_lot_id: d.lot_id ?? null,
      p_lot_code: d.lot_code ?? null,
      p_manufactured_date: d.manufactured_date ?? null,
      p_expiration_date: d.expiration_date ?? null,
      p_target_location_id: d.target_location_id ?? null,
      p_counted_qty: d.counted_qty ?? null,
    }
  );

  if (rpcError) {
    return NextResponse.json(
      { error: rpcError.message || "No se pudo ejecutar la operación." },
      { status: 400 }
    );
  }

  // Recalcular estados de lotes y alertas tras la operación
  await supabase.rpc("jumpseller_refresh_lots_and_alerts", {
    p_org_id: orgId,
  });

  return NextResponse.json({ ok: true, result: rpcResult }, { status: 201 });
}
