import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const uuidSchema = z.string().uuid();
const patchSchema = z.object({
  status: z.enum(["open", "acknowledged", "resolved"]),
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
      "inventory_manager",
      "purchasing",
      "sales_ops",
    ])
  ) {
    return NextResponse.json(
      { error: "No cuentas con permisos para gestionar alertas." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de alerta inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Estado inválido." }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    status: parsed.data.status,
    updated_at: nowIso,
  };
  if (parsed.data.status === "acknowledged") {
    updates.acknowledged_by = auth.session.userId;
    updates.acknowledged_at = nowIso;
  } else if (parsed.data.status === "resolved") {
    updates.resolved_by = auth.session.userId;
    updates.resolved_at = nowIso;
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("inventory_alerts")
    .update(updates)
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
