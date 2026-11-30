import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";
import type {
  CorporateModule,
  ModuleCatalogItem,
  SidebarModuleItem,
} from "@/types/modules";
import { canUserAccessModule } from "@/services/permissions.service";

/**
 * Metadatos mínimos de módulos autorizados para el sidebar (sin source_url).
 * Si previewOrgId se proporciona (solo ADMIN), filtra estrictamente a los módulos
 * asignados a esa empresa en public.organization_modules.
 */
export async function getAuthorizedSidebarModules(
  userId?: string,
  previewOrgId?: string | null
): Promise<SidebarModuleItem[]> {
  const supabase = await createServerSupabaseClient();
  const [{ data }, customOrderRes, previewOrgModsRes] = await Promise.all([
    supabase
      .from("modules")
      .select("id, name, slug, icon, category, module_type, sort_order")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    userId
      ? supabase
          .from("user_module_order")
          .select("module_id, sort_order")
          .eq("user_id", userId)
      : Promise.resolve({ data: null }),
    previewOrgId
      ? supabase
          .from("organization_modules")
          .select("module_id")
          .eq("organization_id", previewOrgId)
      : Promise.resolve({ data: null }),
  ]);

  const previewSet = previewOrgId
    ? new Set((previewOrgModsRes.data ?? []).map((r) => r.module_id))
    : null;

  const orderMap = new Map(
    (customOrderRes.data ?? []).map((row) => [row.module_id, row.sort_order])
  );

  return ((data as SidebarModuleItem[]) ?? [])
    .filter((m) => (previewSet ? previewSet.has(m.id) : true))
    .map((m) => ({
      ...m,
      sort_order: orderMap.get(m.id) ?? m.sort_order,
    }))
    .sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    });
}

/**
 * Catálogo de módulos activos autorizados para el usuario con estado de favoritos
 * y orden personalizado (si existe) o global.
 * Si previewOrgId se proporciona (solo ADMIN), filtra estrictamente a los módulos
 * asignados a esa empresa en public.organization_modules.
 * No incluye source_url en el catálogo principal (mínimo privilegio en payload RSC).
 */
export async function getAuthorizedCatalogModules(
  userId: string,
  previewOrgId?: string | null
): Promise<ModuleCatalogItem[]> {
  const supabase = await createServerSupabaseClient();

  const [
    { data: modules },
    { data: userLinks },
    { data: customOrder },
    previewOrgModsRes,
    { data: orgs },
  ] = await Promise.all([
    supabase
      .from("modules")
      .select(
        "id, name, slug, description, category_id, category, module_type, render_mode, icon, thumbnail_url, sort_order, active, is_shared, organization_id, updated_at"
      )
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("user_modules")
      .select("module_id, is_favorite")
      .eq("user_id", userId),
    supabase
      .from("user_module_order")
      .select("module_id, sort_order")
      .eq("user_id", userId),
    previewOrgId
      ? supabase
          .from("organization_modules")
          .select("module_id")
          .eq("organization_id", previewOrgId)
      : Promise.resolve({ data: null }),
    supabase.from("organizations").select("id, name"),
  ]);

  const orgNameMap = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  const previewSet = previewOrgId
    ? new Set((previewOrgModsRes.data ?? []).map((r) => r.module_id))
    : null;

  const favSet = new Set(
    (userLinks ?? [])
      .filter((row) => row.is_favorite)
      .map((row) => row.module_id)
  );

  const orderMap = new Map(
    (customOrder ?? []).map((row) => [row.module_id, row.sort_order])
  );

  return ((modules ?? []) as Omit<ModuleCatalogItem, "is_favorite" | "organization_name">[])
    .filter((m) => (previewSet ? previewSet.has(m.id) : true))
    .map((m) => ({
      ...m,
      organization_name: m.is_shared
        ? null
        : (m.organization_id ? orgNameMap.get(m.organization_id) ?? null : null),
      sort_order: orderMap.get(m.id) ?? m.sort_order,
      is_favorite: favSet.has(m.id),
    }))
    .sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.name.localeCompare(b.name);
    });
}

/**
 * Obtiene un módulo por slug validando doble capa (RLS + permissions.service).
 */
export async function getAuthorizedModuleBySlug(
  slug: string,
  profile: Profile
): Promise<CorporateModule | null> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("modules")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (!data) return null;

  const mod = data as CorporateModule;
  const allowed = await canUserAccessModule(profile, mod);
  return allowed ? mod : null;
}

/**
 * Obtiene un módulo por UUID (útil para compatibilidad desde /intranet/reportes/[id]).
 */
export async function getAuthorizedModuleById(
  id: string,
  profile: Profile
): Promise<CorporateModule | null> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("modules")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!data) return null;

  const mod = data as CorporateModule;
  const allowed = await canUserAccessModule(profile, mod);
  return allowed ? mod : null;
}
