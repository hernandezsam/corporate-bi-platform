import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAdminUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getAllAllowedHosts } from "@/services/hosts.service";
import { ModuleDetailEditor } from "@/components/admin/module-detail-editor";
import type { Category, Profile } from "@/types/database";
import type { CorporateModule } from "@/types/modules";

const uuidSchema = z.string().uuid();

interface ModuleDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AdminModuloDetailPage({
  params,
}: ModuleDetailPageProps) {
  const { profile: adminProfile } = await requireAdminUser();
  const { id } = await params;

  if (!uuidSchema.safeParse(id).success) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const [
    { data: mod },
    { data: categories },
    { data: users },
    { data: assignments },
    { data: organizations },
    allowedHosts,
  ] = await Promise.all([
    supabase.from("modules").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("profiles")
      .select("*")
      .order("full_name", { ascending: true }),
    supabase.from("user_modules").select("user_id").eq("module_id", id),
    supabase.from("organizations").select("id, name"),
    getAllAllowedHosts(),
  ]);

  if (!mod) {
    notFound();
  }

  const orgNameMap = new Map(
    (organizations ?? []).map((o) => [o.id as string, o.name as string])
  );

  const enrichedModule: CorporateModule = {
    ...(mod as CorporateModule),
    organization_name: mod.organization_id
      ? orgNameMap.get(mod.organization_id as string) ?? null
      : null,
  };

  // Salvo módulos compartidos (Findex CRM), mostrar únicamente usuarios de la empresa propietaria
  const scopedUsers = ((users as Profile[]) ?? []).filter((u) => {
    if (enrichedModule.is_shared || !enrichedModule.organization_id) {
      return true;
    }
    return u.organization_id === enrichedModule.organization_id;
  });

  const scopedUserIdSet = new Set(scopedUsers.map((u) => u.id));
  const scopedAssignedIds = (assignments ?? [])
    .map((a) => a.user_id as string)
    .filter((uid) => scopedUserIdSet.has(uid));

  return (
    <ModuleDetailEditor
      module={enrichedModule}
      categories={(categories as Category[]) ?? []}
      users={scopedUsers}
      initialAssignedUserIds={scopedAssignedIds}
      adminProfile={adminProfile}
      initialAllowedHosts={allowedHosts}
    />
  );
}
