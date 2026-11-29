import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security";
import type { Profile } from "@/types/database";

export interface AuthSessionResult {
  userId: string;
  profile: Profile;
}

/**
 * Obtiene el usuario autenticado y su perfil verificado en base de datos.
 * Retorna null si no hay sesión o si el perfil está inactivo.
 */
export async function getAuthenticatedProfile(): Promise<AuthSessionResult | null> {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*, organizations(id, name, slug, active)")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile || !profile.active) {
    return null;
  }

  const org = profile.organizations as
    | { id: string; name: string; slug: string; active: boolean }
    | null;

  if (profile.role !== "ADMIN" && org && !org.active) {
    return null;
  }

  const { organizations: _org, ...cleanProfile } = profile;
  void _org;

  return {
    userId: user.id,
    profile: {
      ...(cleanProfile as Profile),
      organization_name: org?.name ?? "Findex",
    },
  };
}

/**
 * Protege Server Components de la intranet. Redirige a login si no está autenticado o está inactivo.
 */
export async function requireActiveUser(): Promise<AuthSessionResult> {
  const session = await getAuthenticatedProfile();
  if (!session) {
    redirect("/intranet/login");
  }
  return session;
}

/**
 * Protege Server Components administrativos. Verifica rol ADMIN en base de datos.
 */
export async function requireAdminUser(): Promise<AuthSessionResult> {
  const session = await requireActiveUser();
  if (session.profile.role !== "ADMIN") {
    redirect("/intranet/dashboard?error=forbidden");
  }
  return session;
}

/**
 * Helper para Route Handlers (/api/admin/*).
 * Valida sesión, estado activo y rol ADMIN desde PostgreSQL sin depender del cliente.
 */
export async function verifyAdminApiRequest(
  request?: Request
): Promise<
  | { ok: true; session: AuthSessionResult }
  | { ok: false; status: number; message: string }
> {
  if (
    request &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(request.method.toUpperCase()) &&
    !isSameOriginRequest(request)
  ) {
    return {
      ok: false,
      status: 403,
      message: "Origen de solicitud no autorizado.",
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      message: "Supabase no está configurado en el servidor.",
    };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, status: 401, message: "Sesión no válida o expirada." };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return { ok: false, status: 403, message: "Perfil de usuario no encontrado." };
  }

  if (!profile.active) {
    return { ok: false, status: 403, message: "Su cuenta se encuentra desactivada." };
  }

  if (profile.role !== "ADMIN") {
    return {
      ok: false,
      status: 403,
      message: "Acceso denegado: se requiere rol de administrador.",
    };
  }

  return {
    ok: true,
    session: {
      userId: user.id,
      profile: profile as Profile,
    },
  };
}
