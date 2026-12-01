import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security";
import { canUserAccessModule } from "@/services/permissions.service";
import type { Profile } from "@/types/database";
import type { CorporateModule } from "@/types/modules";

const uuidSchema = z.string().uuid();

export interface FrpAuthContext {
  userId: string;
  profile: Profile;
  isAdmin: boolean;
  organizationId: string;
  organizationName: string;
  moduleId: string | null;
}

/**
 * Guard multi-empresa para todas las rutas /api/frp/*.
 * - Verifica CSRF en mutaciones.
 * - Verifica sesión JWT Supabase y perfil activo.
 * - Resuelve el organizationId estricto desde la instancia del módulo (header x-frp-module-id
 *   o query ?module_id=), verificando que el usuario esté autorizado a acceder a dicho módulo
 *   con canUserAccessModule (garantiza aislamiento absoluto entre empresas).
 */
export async function verifyFrpApiRequest(
  request: Request
): Promise<
  | { ok: true; session: FrpAuthContext }
  | { ok: false; status: number; message: string }
> {
  if (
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
    .select("*, organizations(id, name, active)")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profileRow || !profileRow.active) {
    return {
      ok: false,
      status: 403,
      message: "Cuenta inactiva o sin perfil válido.",
    };
  }

  const ownOrg = profileRow.organizations as {
    id: string;
    name: string;
    active: boolean;
  } | null;
  const { organizations: _org, ...cleanProfile } = profileRow;
  void _org;
  const profile = cleanProfile as Profile;
  const isAdmin = profile.role === "ADMIN";

  if (!isAdmin && ownOrg && !ownOrg.active) {
    return {
      ok: false,
      status: 403,
      message: "La empresa asociada a su cuenta se encuentra suspendida.",
    };
  }

  const url = new URL(request.url);
  const rawModuleId =
    request.headers.get("x-frp-module-id") ||
    url.searchParams.get("module_id") ||
    "";

  let targetOrgId = profile.organization_id;
  let targetOrgName = ownOrg?.name || "Findex";
  let resolvedModuleId: string | null = null;

  if (rawModuleId && uuidSchema.safeParse(rawModuleId).success) {
    const { data: modRow } = await supabase
      .from("modules")
      .select("*")
      .eq("id", rawModuleId)
      .maybeSingle();

    if (
      !modRow ||
      (modRow.config as { app_key?: string } | null)?.app_key !== "sg-frp"
    ) {
      return {
        ok: false,
        status: 404,
        message: "Módulo FRP no encontrado.",
      };
    }

    const allowed = await canUserAccessModule(
      profile,
      modRow as CorporateModule
    );
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        message: "No cuenta con permisos para acceder a este módulo FRP.",
      };
    }

    resolvedModuleId = modRow.id as string;
    if (modRow.organization_id) {
      // Para no-ADMIN, canUserAccessModule ya exigió que coincida con su organización
      targetOrgId = modRow.organization_id as string;
      if (targetOrgId !== ownOrg?.id) {
        const { data: orgData } = await supabase
          .from("organizations")
          .select("id, name")
          .eq("id", targetOrgId)
          .maybeSingle();
        if (orgData?.name) {
          targetOrgName = orgData.name as string;
        }
      }
    }
  } else {
    // Fallback sin module_id explícito: validar acceso a algún módulo sg-frp de la empresa del usuario
    const { data: frpMods } = await supabase
      .from("modules")
      .select("*")
      .eq("active", true)
      .contains("config", { app_key: "sg-frp" });

    let granted = isAdmin;
    for (const m of (frpMods ?? []) as CorporateModule[]) {
      if (await canUserAccessModule(profile, m)) {
        granted = true;
        resolvedModuleId = m.id;
        if (m.organization_id && !isAdmin) {
          targetOrgId = m.organization_id;
        }
        break;
      }
    }

    if (!granted) {
      return {
        ok: false,
        status: 403,
        message: "No tiene acceso habilitado al módulo Control de Proyectos FRP.",
      };
    }
  }

  if (!targetOrgId) {
    return {
      ok: false,
      status: 400,
      message: "No se pudo determinar la empresa activa del módulo.",
    };
  }

  return {
    ok: true,
    session: {
      userId: user.id,
      profile,
      isAdmin,
      organizationId: targetOrgId,
      organizationName: targetOrgName,
      moduleId: resolvedModuleId,
    },
  };
}
