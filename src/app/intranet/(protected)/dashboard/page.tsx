import type { Metadata } from "next";
import { requireActiveUser } from "@/lib/auth";
import { getIntranetOrgContext } from "@/lib/intranet-org";
import { getAuthorizedCatalogModules } from "@/services/modules.service";
import { DashboardWorkspace } from "@/components/intranet/dashboard-workspace";

export const metadata: Metadata = {
  title: "Catálogo de Módulos",
};

interface DashboardPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function IntranetDashboardPage({
  searchParams,
}: DashboardPageProps) {
  const { profile } = await requireActiveUser();
  const params = await searchParams;
  const orgCtx = await getIntranetOrgContext(profile);

  const modules = await getAuthorizedCatalogModules(
    profile.id,
    orgCtx.previewOrgId
  );

  return (
    <DashboardWorkspace
      profile={profile}
      initialModules={modules}
      organizations={orgCtx.organizations}
      selectedOrgId={orgCtx.selectedOrgId}
      selectedOrganization={orgCtx.selectedOrganization}
      forbiddenNotice={params.error === "forbidden"}
    />
  );
}
