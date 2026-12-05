import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const uuidSchema = z.string().uuid();

const updateSupplierSchema = z.object({
  tax_id: z.string().trim().max(40).optional(),
  name: z.string().trim().min(2).max(180).optional(),
  contact_name: z.string().trim().max(120).optional(),
  email: z.string().trim().max(140).optional(),
  phone: z.string().trim().max(50).optional(),
  address: z.string().trim().max(240).optional(),
  payment_terms: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
  active: z.boolean().optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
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
      { error: "No cuentas con permisos para editar proveedores." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de proveedor inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateSupplierSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: updated, error } = await supabase
    .from("suppliers")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", orgId)
    .select("*")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || "Proveedor no encontrado." },
      { status: error ? 400 : 404 }
    );
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "update_supplier",
    entity_type: "supplier",
    entity_id: id,
    after_data: parsed.data,
  });

  return NextResponse.json({ ok: true, supplier: updated });
}
