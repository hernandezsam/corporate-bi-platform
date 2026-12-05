import { NextResponse } from "next/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import { resolveStoreCredentials } from "@/lib/jumpseller/credentials";
import { syncJumpsellerOrders } from "@/lib/jumpseller/sync-orders";

export async function POST(request: Request) {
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
          "No cuentas con permisos para sincronizar pedidos (requiere Administrador, Ventas/Operaciones o Encargado de inventario).",
      },
      { status: 403 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, true);
  if (!store.id) {
    return NextResponse.json(
      { error: "Tienda Jumpseller no inicializada para esta empresa." },
      { status: 400 }
    );
  }

  const credentials = await resolveStoreCredentials(orgId, store.id);
  if (!credentials) {
    return NextResponse.json(
      {
        error:
          "No hay credenciales Jumpseller configuradas para esta empresa.",
      },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    fullSync?: boolean;
  };

  try {
    const summary = await syncJumpsellerOrders({
      organizationId: orgId,
      store,
      credentials,
      userId: auth.session.userId,
      fullSync: Boolean(body?.fullSync),
      triggerSource: "manual",
    });

    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Error al sincronizar pedidos de Jumpseller.",
      },
      { status: 502 }
    );
  }
}
