import type { Metadata } from "next";
import { requireAdminUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OrganizationsManager } from "@/components/admin/organizations-manager";
import type { Organization, OrganizationWithStats } from "@/types/database";
import type { CorporateModule } from "@/types/modules";

export const metadata: Metadata = {
  title: "Empresas (Multi-Tenant)",
};

export default async function AdminEmpresasPage() {
  await requireAdminUser();
  const supabase = await createServerSupabaseClient();

  const [{ data: orgs }, { data: profiles }, { data: orgMods }, { data: modules }] =
    await Promise.all([
      supabase.from("organizations").select("*").order("name", { ascending: true }),
      supabase.from("profiles").select("id, organization_id"),
      supabase.from("organization_modules").select("organization_id, module_id"),
      supabase
        .from("modules")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
    ]);

  const usersCount = new Map<string, number>();
  for (const p of profiles ?? []) {
    usersCount.set(p.organization_id, (usersCount.get(p.organization_id) ?? 0) + 1);
  }

  const modsByOrg = new Map<string, string[]>();
  for (const row of orgMods ?? []) {
    const list = modsByOrg.get(row.organization_id) ?? [];
    list.push(row.module_id);
    modsByOrg.set(row.organization_id, list);
  }

  const enriched: OrganizationWithStats[] = ((orgs as Organization[]) ?? []).map(
    (o) => {
      const moduleIds = modsByOrg.get(o.id) ?? [];
      return {
        ...o,
        users_count: usersCount.get(o.id) ?? 0,
        assigned_module_ids: moduleIds,
        assigned_modules_count: moduleIds.length,
      };
    }
  );

  return (
    <OrganizationsManager
      initialOrganizations={enriched}
      modules={(modules as CorporateModule[]) ?? []}
    />
  );
}
