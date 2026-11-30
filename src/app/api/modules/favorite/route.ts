import { NextResponse } from "next/server";
import { getAuthenticatedProfile } from "@/lib/auth";
import { isSameOriginRequest } from "@/lib/security";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { moduleFavoriteSchema } from "@/lib/validators";

/**
 * Permite a un usuario activo autenticado marcar o desmarcar como favorito
 * un módulo que ya tiene asignado en public.user_modules (RLS + trigger anti-tamper).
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
    const parsed = moduleFavoriteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const { module_id, is_favorite } = parsed.data;
    const supabase = await createServerSupabaseClient();

    const { data, error } = await supabase
      .from("user_modules")
      .update({ is_favorite })
      .eq("user_id", session.userId)
      .eq("module_id", module_id)
      .select("id, module_id, is_favorite")
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible actualizar el favorito." },
        { status: 500 }
      );
    }

    if (!data) {
      // Si es ADMIN o el módulo está asignado vía organization_modules de su empresa,
      // creamos el registro en user_modules para guardar su preferencia de favorito.
      let authorizedViaOrg = session.profile.role === "ADMIN";
      if (!authorizedViaOrg && session.profile.organization_id) {
        const { data: orgLink } = await supabase
          .from("organization_modules")
          .select("id")
          .eq("organization_id", session.profile.organization_id)
          .eq("module_id", module_id)
          .maybeSingle();
        authorizedViaOrg = Boolean(orgLink);
      }

      if (authorizedViaOrg) {
        const admin = createAdminSupabaseClient();
        const { error: upsertErr } = await admin
          .from("user_modules")
          .upsert(
            {
              user_id: session.userId,
              module_id,
              assigned_by: session.userId,
              is_favorite,
            },
            { onConflict: "user_id,module_id" }
          );
        if (upsertErr) {
          return NextResponse.json(
            { error: "No fue posible guardar el favorito." },
            { status: 500 }
          );
        }
        return NextResponse.json({ ok: true, module_id, is_favorite });
      }

      return NextResponse.json(
        { error: "El módulo no está asignado a su cuenta." },
        { status: 403 }
      );
    }

    return NextResponse.json({ ok: true, module_id, is_favorite });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
