"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bell,
  BookOpen,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CheckSquare,
  FileBarChart,
  HelpCircle,
  Loader2,
  Menu,
  Search,
  Settings,
  Target,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { CrmBootstrapData, CrmSectionId } from "@/types/crm";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface SearchResults {
  companies: Array<{ id: string; legal_name: string; rut: string | null }>;
  contacts: Array<{
    id: string;
    first_name: string;
    last_name: string;
    email: string;
  }>;
  leads: Array<{ id: string; lead_name: string; company_name: string }>;
  opportunities: Array<{ id: string; title: string }>;
  tasks: Array<{ id: string; title: string; status: string }>;
}

interface CrmShellProps {
  bootstrap: CrmBootstrapData;
  activeSection: CrmSectionId;
  onSelectSection: (section: CrmSectionId) => void;
  onOpenCompany360: (companyId: string) => void;
  onSwitchOrganization?: (orgId: string) => void;
  switchingOrg?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: CrmSectionId;
  label: string;
  icon: typeof BarChart3;
}> = [
  { id: "dashboard", label: "Dashboard", icon: BarChart3 },
  { id: "companies", label: "Empresas", icon: Building2 },
  { id: "contacts", label: "Contactos", icon: Users },
  { id: "leads", label: "Prospectos", icon: UserPlus },
  { id: "opportunities", label: "Oportunidades", icon: Target },
  { id: "calendar", label: "Calendario", icon: CalendarDays },
  { id: "activities", label: "Actividades", icon: Activity },
  { id: "tasks", label: "Tareas", icon: CheckSquare },
  { id: "reports", label: "Reportes", icon: FileBarChart },
  { id: "settings", label: "Configuración", icon: Settings },
  { id: "guide", label: "Manual de uso", icon: BookOpen },
];

export function CrmShell({
  bootstrap,
  activeSection,
  onSelectSection,
  onOpenCompany360,
  onSwitchOrganization,
  switchingOrg = false,
  children,
}: CrmShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/crm/search?q=${encodeURIComponent(trimmed)}`
        );
        if (res.ok) {
          const data = (await res.json()) as SearchResults;
          setResults(data);
          setSearchOpen(true);
        }
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const currentNav = NAV_ITEMS.find((i) => i.id === activeSection);
  const totalAlerts =
    bootstrap.alerts.overdueTasksCount + bootstrap.alerts.upcomingEventsCount;

  const NavList = (
    <div className="flex h-full flex-col bg-[#0D1B2A] text-slate-300">
      <div className="flex h-12 items-center justify-between border-b border-white/10 px-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#159F91] text-white">
            <BriefcaseBusiness className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <p className="text-xs font-bold tracking-wide text-white">
              FINDEX CRM
            </p>
            <p className="text-[10px] text-slate-400">Gestión Comercial</p>
          </div>
        </div>
        <button
          type="button"
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Cerrar menú CRM"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const badgeCount =
            item.id === "tasks"
              ? bootstrap.alerts.overdueTasksCount
              : item.id === "calendar"
                ? bootstrap.alerts.upcomingEventsCount
                : 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setMobileMenuOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                active
                  ? "border border-[#D99A55]/45 bg-[#D99A55]/15 text-[#F6D3A5]"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-[#D99A55]" : "text-slate-400"
                  )}
                />
                <span>{item.label}</span>
              </span>
              {badgeCount > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                    item.id === "tasks"
                      ? "bg-red-500/20 text-red-300"
                      : "bg-[#159F91]/25 text-teal-200"
                  )}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3 space-y-2">
        <div className="rounded-md bg-white/5 px-2.5 py-2 text-[11px]">
          <p className="truncate font-medium text-white">
            {bootstrap.currentUser.full_name}
          </p>
          <p className="truncate text-[10px] text-slate-400">
            {bootstrap.currentUser.email}
          </p>
        </div>
        <Link
          href="/intranet/dashboard"
          className="flex w-full items-center gap-2 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#159F91]" />
          Volver a la Intranet
        </Link>
      </div>
    </div>
  );

  const hasAnySearchResult =
    results &&
    (results.companies.length > 0 ||
      results.contacts.length > 0 ||
      results.leads.length > 0 ||
      results.opportunities.length > 0 ||
      results.tasks.length > 0);

  return (
    <div className="flex min-h-[calc(100vh-6.25rem)] bg-slate-50/70">
      {/* Sidebar Desktop interno CRM */}
      <aside className="hidden w-52 shrink-0 border-r border-slate-800 lg:block">
        <div className="sticky top-0 h-[calc(100vh-6.25rem)]">{NavList}</div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[82vw]">{NavList}</div>
        </div>
      )}

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior compacta CRM */}
        <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Abrir navegación CRM"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h2 className="text-sm font-semibold text-[#0D1B2A]">
              {currentNav?.label || "Findex CRM"}
            </h2>
            {bootstrap.availableOrganizations &&
            bootstrap.availableOrganizations.length > 0 &&
            onSwitchOrganization ? (
              <div className="flex items-center gap-1.5">
                <Building2 className="hidden h-3.5 w-3.5 text-[#159F91] sm:inline" />
                <select
                  aria-label="Seleccionar empresa CRM"
                  disabled={switchingOrg}
                  value={bootstrap.activeOrganization.id}
                  onChange={(e) => onSwitchOrganization(e.target.value)}
                  className="h-7 max-w-[190px] rounded-md border border-[#159F91]/40 bg-[#EBF7F5] px-2 text-[11px] font-semibold text-[#0F7E73]"
                >
                  {bootstrap.availableOrganizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} {!org.active ? "(Suspendida)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <Badge
                variant="outline"
                className="border-slate-200 bg-slate-50 text-[10px] font-semibold text-[#0D1B2A]"
              >
                <Building2 className="mr-1 h-3 w-3 text-[#159F91]" />
                {bootstrap.activeOrganization.name}
              </Badge>
            )}
            <Badge
              variant="outline"
              className="hidden border-[#159F91]/30 bg-[#EBF7F5] text-[10px] text-[#0F7E73] md:inline-flex"
            >
              {bootstrap.settings.visibility_scope === "all"
                ? "Equipo completo"
                : bootstrap.canManageSettings
                  ? "Supervisión empresa"
                  : "Mis registros"}
            </Badge>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Búsqueda global CRM */}
            <div ref={searchBoxRef} className="relative w-56 sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <Input
                type="search"
                value={query}
                onFocus={() => results && setSearchOpen(true)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar empresa, RUT, contacto..."
                className="h-8 pl-8 pr-7 text-xs"
              />
              {searching && (
                <Loader2 className="absolute right-2.5 top-2 h-3.5 w-3.5 animate-spin text-[#159F91]" />
              )}

              {searchOpen && results && (
                <div className="absolute right-0 top-9 z-40 max-h-96 w-80 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
                  {!hasAnySearchResult ? (
                    <p className="p-3 text-center text-xs text-slate-500">
                      Sin resultados para &quot;{query}&quot;.
                    </p>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {results.companies.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[10px] font-semibold uppercase text-slate-400">
                            Empresas (Ficha 360°)
                          </p>
                          {results.companies.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                setQuery("");
                                onOpenCompany360(c.id);
                              }}
                              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-[#EBF7F5]"
                            >
                              <span className="truncate font-medium text-[#0D1B2A]">
                                {c.legal_name}
                              </span>
                              {c.rut && (
                                <span className="ml-2 shrink-0 text-[10px] text-slate-500">
                                  {c.rut}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                      {results.contacts.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[10px] font-semibold uppercase text-slate-400">
                            Contactos
                          </p>
                          {results.contacts.map((ct) => (
                            <button
                              key={ct.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                onSelectSection("contacts");
                              }}
                              className="block w-full truncate rounded px-2 py-1.5 text-left hover:bg-slate-50"
                            >
                              <span className="font-medium text-slate-800">
                                {ct.first_name} {ct.last_name}
                              </span>
                              {ct.email && (
                                <span className="ml-1.5 text-[10px] text-slate-500">
                                  ({ct.email})
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                      {results.opportunities.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[10px] font-semibold uppercase text-slate-400">
                            Oportunidades
                          </p>
                          {results.opportunities.map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                onSelectSection("opportunities");
                              }}
                              className="block w-full truncate rounded px-2 py-1.5 text-left font-medium text-slate-800 hover:bg-slate-50"
                            >
                              {o.title}
                            </button>
                          ))}
                        </div>
                      )}
                      {results.leads.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[10px] font-semibold uppercase text-slate-400">
                            Prospectos
                          </p>
                          {results.leads.map((l) => (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                onSelectSection("leads");
                              }}
                              className="block w-full truncate rounded px-2 py-1.5 text-left text-slate-800 hover:bg-slate-50"
                            >
                              {l.lead_name}
                              {l.company_name ? ` · ${l.company_name}` : ""}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Acceso rápido al Manual de Usuario */}
            <button
              type="button"
              onClick={() => onSelectSection("guide")}
              title="Abrir Manual de Usuario del CRM"
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors",
                activeSection === "guide"
                  ? "border-[#159F91] bg-[#EBF7F5] text-[#0F7E73]"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#159F91]" />
              <span className="hidden sm:inline">Manual</span>
            </button>

            {/* Alertas rápidas */}
            <button
              type="button"
              onClick={() =>
                onSelectSection(
                  bootstrap.alerts.overdueTasksCount > 0 ? "tasks" : "calendar"
                )
              }
              title={`${bootstrap.alerts.overdueTasksCount} tareas vencidas · ${bootstrap.alerts.upcomingEventsCount} eventos próximos (48h)`}
              className="relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            >
              <Bell className="h-4 w-4" />
              {totalAlerts > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D99A55] px-1 text-[9px] font-bold text-white">
                  {totalAlerts}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Contenido activo */}
        <div className="flex-1 p-4 sm:p-5">{children}</div>
      </div>
    </div>
  );
}
