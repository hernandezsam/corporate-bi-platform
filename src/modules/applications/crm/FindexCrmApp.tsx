"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import type { RegisteredModuleProps } from "@/types/modules";
import type { CrmBootstrapData, CrmSectionId } from "@/types/crm";
import { CrmShell } from "@/modules/applications/crm/components/CrmShell";
import { DashboardView } from "@/modules/applications/crm/views/DashboardView";
import { CompaniesView } from "@/modules/applications/crm/views/CompaniesView";
import { ContactsView } from "@/modules/applications/crm/views/ContactsView";
import { LeadsView } from "@/modules/applications/crm/views/LeadsView";
import { OpportunitiesView } from "@/modules/applications/crm/views/OpportunitiesView";
import { CalendarView } from "@/modules/applications/crm/views/CalendarView";
import { ActivitiesView } from "@/modules/applications/crm/views/ActivitiesView";
import { TasksView } from "@/modules/applications/crm/views/TasksView";
import { ReportsView } from "@/modules/applications/crm/views/ReportsView";
import { SettingsView } from "@/modules/applications/crm/views/SettingsView";
import { UserGuideView } from "@/modules/applications/crm/views/UserGuideView";
import { Button } from "@/components/ui/button";

export default function FindexCrmApp({ module }: RegisteredModuleProps) {
  void module;

  const [bootstrap, setBootstrap] = useState<CrmBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<CrmSectionId>("dashboard");
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(
    null
  );
  const [switchingOrg, setSwitchingOrg] = useState(false);

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/bootstrap", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No fue posible inicializar Findex CRM.");
        return;
      }
      setBootstrap(json as CrmBootstrapData);
      setError(null);
    } catch {
      setError("Error de conexión al inicializar Findex CRM.");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSwitchOrganization = useCallback(
    async (orgId: string) => {
      setSwitchingOrg(true);
      try {
        const res = await fetch("/api/crm/organization", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ organization_id: orgId }),
        });
        if (res.ok) {
          setSelectedCompanyId(null);
          await fetchBootstrap();
        }
      } finally {
        setSwitchingOrg(false);
      }
    },
    [fetchBootstrap]
  );

  useEffect(() => {
    fetchBootstrap();
  }, [fetchBootstrap]);

  const handleOpenCompany360 = useCallback((companyId: string) => {
    setSelectedCompanyId(companyId);
    setActiveSection("companies");
  }, []);

  const handleSelectSection = useCallback((section: CrmSectionId) => {
    if (section !== "companies") {
      setSelectedCompanyId(null);
    }
    setActiveSection(section);
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[65vh] flex-col items-center justify-center gap-3 bg-slate-50/70 p-8">
        <Loader2 className="h-8 w-8 animate-spin text-[#159F91]" />
        <p className="text-sm font-medium text-[#0D1B2A]">
          Iniciando Findex CRM...
        </p>
        <p className="text-xs text-slate-500">
          Cargando catálogos comerciales, usuarios y permisos de sesión.
        </p>
      </div>
    );
  }

  if (error || !bootstrap) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center p-8">
        <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
          <h3 className="mt-3 text-sm font-bold text-[#0D1B2A]">
            No se pudo abrir Findex CRM
          </h3>
          <p className="mt-1.5 text-xs text-slate-600">
            {error || "Error inesperado al cargar los datos iniciales."}
          </p>
          <Button
            size="sm"
            onClick={() => {
              setLoading(true);
              fetchBootstrap();
            }}
            className="mt-4 bg-[#159F91] text-white hover:bg-[#12877B]"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  const orgKey = bootstrap.activeOrganization.id;

  return (
    <CrmShell
      bootstrap={bootstrap}
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
      onOpenCompany360={handleOpenCompany360}
      onSwitchOrganization={handleSwitchOrganization}
      switchingOrg={switchingOrg}
    >
      <div key={orgKey}>
        {activeSection === "dashboard" && (
          <DashboardView
            bootstrap={bootstrap}
            onNavigateSection={handleSelectSection}
          />
        )}
        {activeSection === "companies" && (
          <CompaniesView
            bootstrap={bootstrap}
            initialSelectedCompanyId={selectedCompanyId}
            onClearInitialCompany={() => setSelectedCompanyId(null)}
          />
        )}
        {activeSection === "contacts" && (
          <ContactsView
            bootstrap={bootstrap}
            onOpenCompany360={handleOpenCompany360}
          />
        )}
        {activeSection === "leads" && (
          <LeadsView
            bootstrap={bootstrap}
            onOpenCompany360={handleOpenCompany360}
          />
        )}
        {activeSection === "opportunities" && (
          <OpportunitiesView
            bootstrap={bootstrap}
            onOpenCompany360={handleOpenCompany360}
          />
        )}
        {activeSection === "calendar" && (
          <CalendarView
            bootstrap={bootstrap}
            onOpenCompany360={handleOpenCompany360}
            onAlertsChanged={fetchBootstrap}
          />
        )}
        {activeSection === "activities" && (
          <ActivitiesView
            bootstrap={bootstrap}
            onOpenCompany360={handleOpenCompany360}
          />
        )}
        {activeSection === "tasks" && (
          <TasksView
            bootstrap={bootstrap}
            onOpenCompany360={handleOpenCompany360}
            onAlertsChanged={fetchBootstrap}
          />
        )}
        {activeSection === "reports" && <ReportsView bootstrap={bootstrap} />}
        {activeSection === "settings" && (
          <SettingsView
            bootstrap={bootstrap}
            onRefreshBootstrap={fetchBootstrap}
          />
        )}
        {activeSection === "guide" && (
          <UserGuideView
            bootstrap={bootstrap}
            onNavigateSection={handleSelectSection}
          />
        )}
      </div>
    </CrmShell>
  );
}
