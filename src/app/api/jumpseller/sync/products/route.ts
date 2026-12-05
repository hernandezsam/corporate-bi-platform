import { NextResponse } from "next/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import { resolveStoreCredentials } from "@/lib/jumpseller/credentials";
import { syncJumpsellerProducts } from "@/lib/jumpseller/sync-products";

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
          "No cuentas con permisos para sincronizar el catálogo (requiere Administrador o Encargado de inventario).",
      },
      { status: 403 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store, settings } = await ensureJumpsellerDefaults(orgId, true);

  if (!store.id) {
    return NextResponse.json(
      { error: "No se encontró una tienda Jumpseller configurada para esta empresa." },
      { status: 400 }
    );
  }

  const credentials = await resolveStoreCredentials(orgId, store.id);
  if (!credentials) {
    return NextResponse.json(
      {
        error:
          "No hay credenciales Jumpseller configuradas para esta empresa. Un Administrador debe ingresarlas en Configuración.",
      },
      { status: 503 }
    );
  }

  try {
    const summary = await syncJumpsellerProducts({
      organizationId: orgId,
      store,
      settings,
      credentials,
      userId: auth.session.userId,
      triggerSource: "manual",
    });

    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Error al sincronizar el catálogo de Jumpseller.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
