import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import type { CrmUserOption } from "@/types/crm";

/**
 * Retorna la lista de usuarios activos de Findex habilitados para operar en el CRM
 * (administradores activos + usuarios activos con módulo "crm" asignado).
 * Solo se invoca desde Route Handlers que ya pasaron verifyCrmApiRequest().
 */
export async function getCrmAssignableUsers(
  fallbackUser: CrmUserOption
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
        .order("full_name", { ascending: true }),
      admin.from("modules").select("id").eq("slug", "crm").maybeSingle(),
    ]);

    let assignedSet = new Set<string>();
    if (crmMod?.id) {
      const { data: links } = await admin
        .from("user_modules")
        .select("user_id")
        .eq("module_id", crmMod.id);
      assignedSet = new Set((links ?? []).map((r) => r.user_id));
    }

    const list: CrmUserOption[] = (profiles ?? [])
      .filter((p) => p.role === "ADMIN" || assignedSet.has(p.id))
      .map((p) => ({
        id: p.id,
        full_name: p.full_name,
        email: p.email,
        role: p.role as "ADMIN" | "USER",
      }));

    return list.length > 0 ? list : [fallbackUser];
  } catch {
    return [fallbackUser];
  }
}
