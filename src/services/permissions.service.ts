import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import type { Profile } from "@/types/database";
import type { CorporateModule } from "@/types/modules";

/**
 * Validación explícita en servidor de permisos de acceso a un módulo
 * (defensa en profundidad adicional a PostgreSQL RLS).
 * Garantiza que un usuario no pueda acceder a módulos asignados exclusivamente
 * a otra empresa en public.organization_modules.
 */
export async function canUserAccessModule(
  profile: Profile,
  corporateModule: CorporateModule
): Promise<boolean> {
  if (!profile.active) return false;
  if (profile.role === "ADMIN") return true;
  if (!corporateModule.active) return false;

  const supabase = await createServerSupabaseClient();
  const [{ data: userLink }, { data: ownOrgLink }] = await Promise.all([
    supabase
      .from("user_modules")
      .select("id")
      .eq("user_id", profile.id)
      .eq("module_id", corporateModule.id)
      .maybeSingle(),
    profile.organization_id
      ? supabase
          .from("organization_modules")
          .select("id")
          .eq("organization_id", profile.organization_id)
          .eq("module_id", corporateModule.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (ownOrgLink) return true;
  if (!userLink) return false;

  // Si está asignado solo en user_modules, verificar que no pertenezca exclusivamente a otra empresa
  if (isSupabaseAdminConfigured() && profile.organization_id) {
    const admin = createAdminSupabaseClient();
    const { count } = await admin
      .from("organization_modules")
      .select("id", { count: "exact", head: true })
      .eq("module_id", corporateModule.id)
      .neq("organization_id", profile.organization_id);

    if ((count ?? 0) > 0) {
      return false;
    }
  }

  return true;
}
