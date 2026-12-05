import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isSameOriginRequest } from "@/lib/security";
import { canUserAccessModule } from "@/services/permissions.service";
import type { Profile } from "@/types/database";
import type { CorporateModule } from "@/types/modules";
import type {
  InventoryLocation,
  InventorySettings,
  JumpsellerRole,
  JumpsellerStore,
} from "@/types/jumpseller";

const uuidSchema = z.string().uuid();

export interface JumpsellerAuthContext {
  userId: string;
  profile: Profile;
  isIntranetAdmin: boolean;
  organizationId: string;
  organizationName: string;
  moduleId: string | null;
  jumpsellerRole: JumpsellerRole;
}

export function hasJumpsellerRole(
  role: JumpsellerRole,
  allowed: JumpsellerRole[]
): boolean {
  if (role === "admin") return true;
  return allowed.includes(role);
}

export function getRolePermissions(role: JumpsellerRole) {
  return {
    canManageConfig: hasJumpsellerRole(role, ["admin"]),
    canSyncCatalog: hasJumpsellerRole(role, ["admin", "inventory_manager"]),
    canManageInventory: hasJumpsellerRole(role, ["admin", "inventory_manager"]),
    canManagePurchasing: hasJumpsellerRole(role, ["admin", "purchasing"]),
    canManageOrders: hasJumpsellerRole(role, [
      "admin",
      "sales_ops",
      "inventory_manager",
    ]),
  };
}

/**
 * Guard multi-empresa + RBAC granular para todas las rutas /api/jumpseller/*.
 * Valida CSRF en mutaciones, sesión Supabase, perfil/empresa activos, acceso al módulo
 * y resuelve el rol específico dentro del módulo JUMPSELLER.
 */
export async function verifyJumpsellerApiRequest(
  request: Request
): Promise<
  | { ok: true; session: JumpsellerAuthContext }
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
  const isIntranetAdmin = profile.role === "ADMIN";

  if (!isIntranetAdmin && ownOrg && !ownOrg.active) {
    return {
      ok: false,
      status: 403,
      message: "La empresa asociada a su cuenta se encuentra suspendida.",
    };
  }

  const url = new URL(request.url);
  const rawModuleId =
    request.headers.get("x-jumpseller-module-id") ||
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
      (modRow.config as { app_key?: string } | null)?.app_key !==
        "jumpseller-erp"
    ) {
      return {
        ok: false,
        status: 404,
        message: "Módulo JUMPSELLER no encontrado.",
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
        message: "No cuenta con permisos para acceder al módulo JUMPSELLER.",
      };
    }

    resolvedModuleId = modRow.id as string;
    if (modRow.organization_id) {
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
    const { data: jsMods } = await supabase
      .from("modules")
      .select("*")
      .eq("active", true)
      .contains("config", { app_key: "jumpseller-erp" });

    let granted = isIntranetAdmin;
    for (const m of (jsMods ?? []) as CorporateModule[]) {
      if (await canUserAccessModule(profile, m)) {
        granted = true;
        resolvedModuleId = m.id;
        if (m.organization_id && !isIntranetAdmin) {
          targetOrgId = m.organization_id;
        }
        break;
      }
    }

    if (!granted) {
      return {
        ok: false,
        status: 403,
        message: "No tiene acceso habilitado al módulo JUMPSELLER.",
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

  let jumpsellerRole: JumpsellerRole = "management";
  if (isIntranetAdmin || profile.role === "ORG_ADMIN") {
    jumpsellerRole = "admin";
  } else {
    const { data: roleRow } = await supabase
      .from("jumpseller_user_roles")
      .select("role")
      .eq("organization_id", targetOrgId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (roleRow?.role) {
      jumpsellerRole = roleRow.role as JumpsellerRole;
    }
  }

  return {
    ok: true,
    session: {
      userId: user.id,
      profile,
      isIntranetAdmin,
      organizationId: targetOrgId,
      organizationName: targetOrgName,
      moduleId: resolvedModuleId,
      jumpsellerRole,
    },
  };
}

/**
 * Garantiza que la organización cuente con tienda principal, ubicación por defecto
 * y configuración inicial (útil al clonar el módulo a nuevas empresas).
 */
export async function ensureJumpsellerDefaults(
  organizationId: string,
  canCreateDefaults: boolean
): Promise<{
  store: JumpsellerStore;
  settings: InventorySettings;
  locations: InventoryLocation[];
}> {
  const supabase = await createServerSupabaseClient();

  let { data: storeRow } = await supabase
    .from("jumpseller_stores")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!storeRow && canCreateDefaults) {
    const { data: inserted } = await supabase
      .from("jumpseller_stores")
      .insert({
        organization_id: organizationId,
        store_code: "primary",
        store_name: "Tienda Jumpseller",
        sync_mode: "read_only",
      })
      .select("*")
      .single();
    storeRow = inserted;
  }

  const store: JumpsellerStore = (storeRow as JumpsellerStore | null) ?? {
    id: "",
    organization_id: organizationId,
    store_code: "primary",
    store_name: "Tienda Jumpseller",
    store_url: "",
    currency: "CLP",
    sync_mode: "read_only",
    multi_location_enabled: false,
    credentials_source: "env",
    last_products_sync_at: null,
    last_orders_sync_at: null,
    last_connection_check_at: null,
    last_connection_status: "untested",
    last_connection_message: "",
    active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  let { data: settingsRow } = await supabase
    .from("inventory_settings")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (!settingsRow && canCreateDefaults) {
    const { data: inserted } = await supabase
      .from("inventory_settings")
      .insert({ organization_id: organizationId })
      .select("*")
      .single();
    settingsRow = inserted;
  }

  const settings: InventorySettings = settingsRow
    ? {
        id: String(settingsRow.id),
        organization_id: String(settingsRow.organization_id),
        expiration_alert_days: Array.isArray(settingsRow.expiration_alert_days)
          ? settingsRow.expiration_alert_days.map(Number)
          : [90, 60, 30, 15, 7],
        default_min_stock: Number(settingsRow.default_min_stock ?? 5),
        allow_negative_stock: Boolean(settingsRow.allow_negative_stock),
        fefo_strict: Boolean(settingsRow.fefo_strict ?? true),
        stock_diff_alert_threshold: Number(
          settingsRow.stock_diff_alert_threshold ?? 1
        ),
        notify_email: Boolean(settingsRow.notify_email),
        notify_whatsapp: Boolean(settingsRow.notify_whatsapp),
        notification_recipients: Array.isArray(
          settingsRow.notification_recipients
        )
          ? settingsRow.notification_recipients.map(String)
          : [],
        updated_at: String(settingsRow.updated_at ?? new Date().toISOString()),
      }
    : {
        id: "",
        organization_id: organizationId,
        expiration_alert_days: [90, 60, 30, 15, 7],
        default_min_stock: 5,
        allow_negative_stock: false,
        fefo_strict: true,
        stock_diff_alert_threshold: 1,
        notify_email: false,
        notify_whatsapp: false,
        notification_recipients: [],
        updated_at: new Date().toISOString(),
      };

  let { data: locRows } = await supabase
    .from("inventory_locations")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("active", true)
    .order("is_default", { ascending: false })
    .order("name", { ascending: true });

  if ((!locRows || locRows.length === 0) && store.id && canCreateDefaults) {
    const { data: insertedLoc } = await supabase
      .from("inventory_locations")
      .insert({
        organization_id: organizationId,
        store_id: store.id,
        code: "PRINCIPAL",
        name: "Bodega Principal",
        is_default: true,
      })
      .select("*");
    locRows = insertedLoc ?? [];
  }

  const locations = (locRows ?? []) as InventoryLocation[];
  return { store, settings, locations };
}
