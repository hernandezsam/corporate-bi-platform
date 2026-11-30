import { cookies } from "next/headers";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Organization, Profile } from "@/types/database";

export const INTRANET_VIEW_ORG_COOKIE = "intranet_view_org_id";

const uuidSchema = z.string().uuid();

export interface IntranetOrgContext {
  /** Lista de todas las empresas (solo poblada para ADMIN). */
  organizations: Pick<Organization, "id" | "name" | "slug" | "active">[];
  /** "ALL" para vista global o UUID de la empresa filtrada (solo ADMIN). */
  selectedOrgId: string;
  /** Empresa seleccionada cuando selectedOrgId !== "ALL". */
  selectedOrganization: Pick<Organization, "id" | "name" | "slug" | "active"> | null;
  /** UUID a pasar como filtro a modules.service (null si es vista global o no-ADMIN). */
  previewOrgId: string | null;
}

export async function getIntranetOrgContext(
  profile: Profile
): Promise<IntranetOrgContext> {
  if (profile.role !== "ADMIN") {
    return {
      organizations: [],
      selectedOrgId: profile.organization_id,
      selectedOrganization: null,
      previewOrgId: null,
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name, slug, active")
    .order("name", { ascending: true });

  const organizations = (orgs ?? []) as Pick<
    Organization,
    "id" | "name" | "slug" | "active"
  >[];

  let cookieVal = "ALL";
  try {
    const cookieStore = await cookies();
    cookieVal = cookieStore.get(INTRANET_VIEW_ORG_COOKIE)?.value || "ALL";
  } catch {
    cookieVal = "ALL";
  }

  if (cookieVal !== "ALL" && uuidSchema.safeParse(cookieVal).success) {
    const found = organizations.find((o) => o.id === cookieVal) ?? null;
    if (found) {
      return {
        organizations,
        selectedOrgId: found.id,
        selectedOrganization: found,
        previewOrgId: found.id,
      };
    }
  }

  return {
    organizations,
    selectedOrgId: "ALL",
    selectedOrganization: null,
    previewOrgId: null,
  };
}
