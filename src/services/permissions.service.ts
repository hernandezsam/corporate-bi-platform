import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";
import type { CorporateModule } from "@/types/modules";

/**
 * Validación explícita en servidor de permisos de acceso a un módulo
 * (defensa en profundidad adicional a PostgreSQL RLS).
 * - Findex CRM (is_shared = true): habilitable a múltiples empresas vía organization_modules o user_modules.
 * - Módulos únicos (is_shared = false): estrictamente exclusivos de corporateModule.organization_id.
 */
export async function canUserAccessModule(
  profile: Profile,
  corporateModule: CorporateModule
): Promise<boolean> {
  if (!profile.active) return false;
  if (profile.role === "ADMIN") return true;
  if (!corporateModule.active) return false;

  // Bloqueo estricto: un módulo único de Empresa A nunca es accesible por usuarios de Empresa B
  if (
    !corporateModule.is_shared &&
    corporateModule.organization_id !== profile.organization_id
  ) {
    return false;
  }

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

  return Boolean(ownOrgLink || userLink);
}
