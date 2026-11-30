import { requireActiveUser } from "@/lib/auth";
import { getIntranetOrgContext } from "@/lib/intranet-org";
import { getAuthorizedSidebarModules } from "@/services/modules.service";
import { IntranetShell } from "@/components/intranet/intranet-shell";

export const dynamic = "force-dynamic";

export default async function ProtectedIntranetLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile } = await requireActiveUser();
  const orgCtx = await getIntranetOrgContext(profile);

  // Mínimo privilegio en payload RSC: solo metadatos necesarios para el menú lateral
  // (no se serializa source_url en el layout global).
  const modules = await getAuthorizedSidebarModules(
    profile.id,
    orgCtx.previewOrgId
  );

  return (
    <IntranetShell
      profile={profile}
      modules={modules}
      organizations={orgCtx.organizations}
      selectedOrgId={orgCtx.selectedOrgId}
      selectedOrganization={orgCtx.selectedOrganization}
    >
      {children}
    </IntranetShell>
  );
}
