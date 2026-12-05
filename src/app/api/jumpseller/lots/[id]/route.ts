import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const uuidSchema = z.string().uuid();
const patchSchema = z.object({
  action: z.enum(["block", "quarantine", "release"]),
  reason: z.string().trim().max(240).optional().default(""),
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
    ])
  ) {
    return NextResponse.json(
      {
        error:
          "Solo Administrador o Encargado de inventario pueden cambiar el estado de un lote.",
      },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de lote inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Acción inválida." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.rpc("jumpseller_set_lot_status", {
    p_org_id: orgId,
    p_lot_id: id,
    p_action: parsed.data.action,
    p_reason: parsed.data.reason,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await supabase.rpc("jumpseller_refresh_lots_and_alerts", {
    p_org_id: orgId,
  });

  return NextResponse.json({ ok: true, result: data });
}
