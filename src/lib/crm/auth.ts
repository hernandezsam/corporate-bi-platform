import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security";
import type { Profile } from "@/types/database";

export interface CrmAuthContext {
  userId: string;
  profile: Profile;
  isAdmin: boolean;
}

/**
 * Guard de servidor para todos los Route Handlers /api/crm/*.
 * Valida:
 * 1. Protección CSRF por cabecera Origin en métodos de mutación.
 * 2. Sesión JWT válida en Supabase Auth.
 * 3. Perfil activo en public.profiles.
 * 4. Acceso al módulo "crm" (ADMIN o asignación activa en public.user_modules).
 */
export async function verifyCrmApiRequest(
  request?: Request,
  options?: { requireAdmin?: boolean }
): Promise<
  | { ok: true; session: CrmAuthContext }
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

  if (profileError || !profile || !profile.active) {
    return {
      ok: false,
      status: 403,
      message: "Cuenta inactiva o sin perfil válido.",
    };
  }

  const isAdmin = profile.role === "ADMIN";
  if (options?.requireAdmin && !isAdmin) {
    return {
      ok: false,
      status: 403,
      message: "Acceso denegado: se requiere rol de administrador.",
    };
  }

  if (!isAdmin) {
    const { data: crmModule } = await supabase
      .from("modules")
      .select("id")
      .eq("slug", "crm")
      .eq("active", true)
      .maybeSingle();

    if (!crmModule) {
      return {
        ok: false,
        status: 403,
        message: "No tiene acceso asignado al módulo Findex CRM.",
      };
    }

    const { data: assignment } = await supabase
      .from("user_modules")
      .select("id")
      .eq("user_id", user.id)
      .eq("module_id", crmModule.id)
      .maybeSingle();

    if (!assignment) {
      return {
        ok: false,
        status: 403,
        message: "No tiene acceso asignado al módulo Findex CRM.",
      };
    }
  }

  return {
    ok: true,
    session: {
      userId: user.id,
      profile: profile as Profile,
      isAdmin,
    },
  };
}

/**
 * Registra una acción relevante en public.crm_audit_logs (best-effort, no bloqueante).
 */
export async function logCrmAudit(input: {
  actorId: string;
  actorEmail: string;
  entityType: string;
  entityId?: string | null;
  action: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    const supabase = await createServerSupabaseClient();
    await supabase.from("crm_audit_logs").insert({
      actor_id: input.actorId,
      actor_email: input.actorEmail,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      action: input.action,
      metadata: input.metadata ?? {},
    });
  } catch {
    // Best-effort
  }
}
