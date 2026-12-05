import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const uuidSchema = z.string().uuid();

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("allocate_fefo"),
    location_id: z.string().uuid("Selecciona una ubicación de despacho."),
  }),
  z.object({
    action: z.literal("dispatch"),
  }),
  z.object({
    action: z.literal("cancel_restock"),
    reason: z.string().trim().max(240).optional().default(""),
  }),
]);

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
      "sales_ops",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      {
        error:
          "No cuentas con permisos para operar pedidos (requiere Administrador, Ventas/Operaciones o Encargado de inventario).",
      },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de pedido inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Acción inválida." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  let rpcRes: { data: unknown; error: { message: string } | null };

  if (d.action === "allocate_fefo") {
    rpcRes = await supabase.rpc("jumpseller_allocate_order_fefo", {
      p_org_id: orgId,
      p_order_id: id,
      p_location_id: d.location_id,
    });
  } else if (d.action === "dispatch") {
    rpcRes = await supabase.rpc("jumpseller_dispatch_order", {
      p_org_id: orgId,
      p_order_id: id,
    });
    if (!rpcRes.error) {
      // Resolver alerta de pedido pendiente al confirmar despacho
      await supabase
        .from("inventory_alerts")
        .update({
          status: "resolved",
          resolved_by: auth.session.userId,
          resolved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", orgId)
        .eq("dedupe_key", `pending_order:${id}`)
        .in("status", ["open", "acknowledged"]);
    }
  } else {
    rpcRes = await supabase.rpc("jumpseller_cancel_or_restock_order", {
      p_org_id: orgId,
      p_order_id: id,
      p_reason: d.reason || "Cancelación / devolución de pedido",
    });
    if (!rpcRes.error) {
      await supabase
        .from("inventory_alerts")
        .update({
          status: "resolved",
          resolved_by: auth.session.userId,
          resolved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", orgId)
        .eq("dedupe_key", `pending_order:${id}`)
        .in("status", ["open", "acknowledged"]);
    }
  }

  if (rpcRes.error) {
    return NextResponse.json({ error: rpcRes.error.message }, { status: 400 });
  }

  await supabase.rpc("jumpseller_refresh_lots_and_alerts", { p_org_id: orgId });

  return NextResponse.json({ ok: true, result: rpcRes.data });
}
