import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const uuidSchema = z.string().uuid();

const paymentSchema = z.object({
  payment_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de pago inválida.")
    .optional(),
  amount: z.coerce.number().positive("El monto debe ser mayor a cero."),
  payment_method: z
    .enum(["transferencia", "efectivo", "cheque", "tarjeta", "compensacion", "otro"])
    .optional()
    .default("transferencia"),
  reference_number: z.string().trim().max(80).optional().default(""),
  notes: z.string().trim().max(400).optional().default(""),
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
      { error: "No cuentas con permisos para registrar pagos de facturas." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de factura inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos de pago inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const supabase = await createServerSupabaseClient();

  const { data: result, error } = await supabase.rpc(
    "jumpseller_record_invoice_payment",
    {
      p_org_id: auth.session.organizationId,
      p_invoice_id: id,
      p_payment_date: d.payment_date ?? new Date().toISOString().slice(0, 10),
      p_amount: d.amount,
      p_payment_method: d.payment_method,
      p_reference_number: d.reference_number,
      p_notes: d.notes,
    }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, result }, { status: 201 });
}
