import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import type { CrmUserOption } from "@/types/crm";

/**
 * Retorna la lista de usuarios activos pertenecientes ESTRICTAMENTE a la organización
 * `organizationId` habilitados para operar en Findex CRM
 * (vía user_modules, organization_modules, o rol ADMIN dentro de la organización).
 * Solo se invoca desde Route Handlers que ya pasaron verifyCrmApiRequest().
 */
export async function getCrmAssignableUsers(
  fallbackUser: CrmUserOption,
  organizationId: string
): Promise<CrmUserOption[]> {
  if (!isSupabaseAdminConfigured()) {
    return [fallbackUser];
  }

  try {
    const admin = createAdminSupabaseClient();
    const [{ data: profiles }, { data: crmMod }] = await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, email, role, active")
        .eq("active", true)
        .eq("organization_id", organizationId)
        .order("full_name", { ascending: true }),
      admin.from("modules").select("id").eq("slug", "crm").maybeSingle(),
    ]);

    let orgHasCrm = false;
    let assignedSet = new Set<string>();

    if (crmMod?.id) {
      const [{ data: orgLink }, { data: userLinks }] = await Promise.all([
        admin
          .from("organization_modules")
          .select("id")
          .eq("organization_id", organizationId)
          .eq("module_id", crmMod.id)
          .maybeSingle(),
        admin
          .from("user_modules")
          .select("user_id")
          .eq("module_id", crmMod.id),
      ]);
      orgHasCrm = Boolean(orgLink);
      assignedSet = new Set((userLinks ?? []).map((r) => r.user_id));
    }

    const list: CrmUserOption[] = (profiles ?? [])
      .filter((p) => orgHasCrm || p.role === "ADMIN" || assignedSet.has(p.id))
      .map((p) => ({
        id: p.id,
        full_name: p.full_name,
        email: p.email,
        role: p.role as "ADMIN" | "ORG_ADMIN" | "USER",
      }));

    if (list.length > 0) return list;
    return [fallbackUser];
  } catch {
    return [fallbackUser];
  }
}
