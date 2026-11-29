import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/auth";
import { isSameOriginRequest } from "@/lib/security";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { logAdminAction } from "@/lib/audit";

const reorderSchema = z.object({
  module_ids: z
    .array(z.string().uuid("ID de módulo inválido."))
    .min(1, "Debe incluir al menos un módulo.")
    .max(200, "Máximo 200 módulos por operación."),
});

/**
 * Persiste el nuevo orden de módulos tras drag & drop en la intranet:
 * - ADMIN: actualiza el orden global en public.modules.sort_order.
 * - USER / ORG_ADMIN: guarda el orden personalizado en public.user_module_order (RLS propio).
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "Origen de solicitud no autorizado." },
      { status: 403 }
    );
  }

  const session = await getAuthenticatedProfile();
  if (!session) {
    return NextResponse.json(
      { error: "Sesión no válida o usuario inactivo." },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const parsed = reorderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const uniqueIds = Array.from(new Set(parsed.data.module_ids));
    const supabase = await createServerSupabaseClient();

    // ADMIN actualiza el orden global en public.modules
    if (session.profile.role === "ADMIN") {
      const admin = createAdminSupabaseClient();
      const updates = uniqueIds.map((moduleId, idx) =>
        admin
          .from("modules")
          .update({ sort_order: (idx + 1) * 10 })
          .eq("id", moduleId)
      );
      const results = await Promise.all(updates);
      const failed = results.find((r) => r.error);
      if (failed?.error) {
        return NextResponse.json(
          { error: "No fue posible guardar el orden global de los módulos." },
          { status: 500 }
        );
      }

      // Limpiar cualquier override personal del propio admin para que vea el orden global
      await supabase
        .from("user_module_order")
        .delete()
        .eq("user_id", session.userId);

      await logAdminAction({
        actorId: session.userId,
        actorEmail: session.profile.email,
        action: "module.reorder",
        targetType: "module",
        metadata: { count: uniqueIds.length },
      });

      return NextResponse.json({ ok: true, scope: "global" });
    }

    // USER / ORG_ADMIN: verificar que los módulos existan y sean accesibles vía RLS
    const { data: allowedMods } = await supabase
      .from("modules")
      .select("id")
      .in("id", uniqueIds);

    const allowedSet = new Set((allowedMods ?? []).map((m) => m.id));
    const filteredIds = uniqueIds.filter((id) => allowedSet.has(id));
    if (filteredIds.length === 0) {
      return NextResponse.json(
        { error: "No cuenta con permisos sobre los módulos indicados." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const rows = filteredIds.map((moduleId, idx) => ({
      user_id: session.userId,
      module_id: moduleId,
      sort_order: (idx + 1) * 10,
      updated_at: nowIso,
    }));

    const { error: upsertErr } = await supabase
      .from("user_module_order")
      .upsert(rows, { onConflict: "user_id,module_id" });

    if (upsertErr) {
      return NextResponse.json(
        { error: "No fue posible guardar su orden personalizado." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, scope: "personal" });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
