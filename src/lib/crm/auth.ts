import { cookies } from "next/headers";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security";
import type { Profile } from "@/types/database";
import type { CrmOrganizationSummary } from "@/types/crm";

export const CRM_ACTIVE_ORG_COOKIE = "crm_active_org_id";

const uuidSchema = z.string().uuid();

export interface CrmAuthContext {
  userId: string;
  profile: Profile;
  isAdmin: boolean;
  isOrgAdmin: boolean;
  activeOrgId: string;
  activeOrganization: CrmOrganizationSummary;
}

/**
 * Guard de servidor Multi-Tenant para todos los Route Handlers /api/crm/*.
 * Valida:
 * 1. Protección CSRF por cabecera Origin en métodos de mutación.
 * 2. Sesión JWT válida en Supabase Auth.
 * 3. Perfil activo en public.profiles y empresa activa en public.organizations.
 * 4. Acceso al módulo "crm" (ADMIN, user_modules u organization_modules).
 * 5. Aislamiento estricto de activeOrgId:
 *    - USER y ORG_ADMIN quedan fijados a su propia profile.organization_id.
 *    - ADMIN global puede seleccionar tenant vía header x-crm-org-id o cookie crm_active_org_id.
 */
export async function verifyCrmApiRequest(
  request?: Request,
  options?: { requireAdmin?: boolean; requireOrgAdmin?: boolean }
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

  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select("*, organizations(id, name, slug, rut, active)")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profileRow || !profileRow.active) {
    return {
      ok: false,
      status: 403,
      message: "Cuenta inactiva o sin perfil válido.",
    };
  }

  const ownOrg = profileRow.organizations as CrmOrganizationSummary | null;
  const { organizations: _org, ...cleanProfile } = profileRow;
  void _org;
  const profile = cleanProfile as Profile;

  const isAdmin = profile.role === "ADMIN";
  const isOrgAdmin = isAdmin || profile.role === "ORG_ADMIN";

  if (!isAdmin && ownOrg && !ownOrg.active) {
    return {
      ok: false,
      status: 403,
      message: "La empresa asociada a su cuenta se encuentra suspendida.",
    };
  }

  if (options?.requireAdmin && !isAdmin) {
    return {
      ok: false,
      status: 403,
      message: "Acceso denegado: se requiere rol de administrador global.",
    };
  }

  if (options?.requireOrgAdmin && !isOrgAdmin) {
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

    const [{ data: userLink }, { data: orgLink }] = await Promise.all([
      supabase
        .from("user_modules")
        .select("id")
        .eq("user_id", user.id)
        .eq("module_id", crmModule.id)
        .maybeSingle(),
      supabase
        .from("organization_modules")
        .select("id")
        .eq("organization_id", profile.organization_id)
        .eq("module_id", crmModule.id)
        .maybeSingle(),
    ]);

    if (!userLink && !orgLink) {
      return {
        ok: false,
        status: 403,
        message: "No tiene acceso asignado al módulo Findex CRM.",
      };
    }
  }

  // Resolver tenant activo (solo ADMIN global puede cambiar de empresa)
  let activeOrganization: CrmOrganizationSummary = ownOrg ?? {
    id: profile.organization_id,
    name: "Findex",
    slug: "findex",
    rut: null,
    active: true,
  };

  if (isAdmin) {
    let requestedOrgId = request?.headers.get("x-crm-org-id") || "";
    if (!requestedOrgId) {
      try {
        const cookieStore = await cookies();
        requestedOrgId = cookieStore.get(CRM_ACTIVE_ORG_COOKIE)?.value || "";
      } catch {
        requestedOrgId = "";
      }
    }

    if (
      requestedOrgId &&
      requestedOrgId !== activeOrganization.id &&
      uuidSchema.safeParse(requestedOrgId).success
    ) {
      const { data: targetOrg } = await supabase
        .from("organizations")
        .select("id, name, slug, rut, active")
        .eq("id", requestedOrgId)
        .maybeSingle();

      if (targetOrg) {
        activeOrganization = targetOrg as CrmOrganizationSummary;
      }
    }
  }

  return {
    ok: true,
    session: {
      userId: user.id,
      profile,
      isAdmin,
      isOrgAdmin,
      activeOrgId: activeOrganization.id,
      activeOrganization,
    },
  };
}

/**
 * Registra una acción relevante en public.crm_audit_logs (best-effort, no bloqueante).
 */
export async function logCrmAudit(input: {
  organizationId: string;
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
      organization_id: input.organizationId,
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
