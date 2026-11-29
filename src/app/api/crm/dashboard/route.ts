import { NextResponse } from "next/server";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getCrmAssignableUsers } from "@/services/crm-users.service";
import { convertToClp } from "@/lib/crm/datetime";
import type { CrmDashboardResponse, CrmUserOption } from "@/types/crm";

function resolvePeriodStart(period: string | null): Date | null {
  const now = new Date();
  switch (period) {
    case "7d":
      return new Date(now.getTime() - 7 * 86400_000);
    case "30d":
      return new Date(now.getTime() - 30 * 86400_000);
    case "90d":
      return new Date(now.getTime() - 90 * 86400_000);
    case "year":
      return new Date(now.getFullYear(), 0, 1);
    case "all":
    default:
      return null;
  }
}

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const period = searchParams.get("period") || "all";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const companyId = searchParams.get("company_id") || "ALL";
  const commercialStatus = searchParams.get("status") || "ALL";
  const sourceId = searchParams.get("source_id") || "ALL";

  const periodStart = resolvePeriodStart(period);
  const periodStartIso = periodStart ? periodStart.toISOString() : null;
  const now = new Date();
  const nowIso = now.toISOString();
  const in14DaysIso = new Date(now.getTime() + 14 * 86400_000).toISOString();

  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();
  const currentUser: CrmUserOption = {
    id: auth.session.userId,
    full_name: auth.session.profile.full_name,
    email: auth.session.profile.email,
    role: auth.session.profile.role,
  };

  const [
    users,
    { data: settingsRows },
    { data: stages },
    { data: sources },
    { data: activityTypes },
    { data: companies },
    { data: contacts },
    { data: leads },
    { data: opportunities },
    { data: activities },
    { data: tasks },
    { data: events },
  ] = await Promise.all([
    getCrmAssignableUsers(currentUser, orgId),
    supabase.from("crm_settings").select("key, value").eq("organization_id", orgId),
    supabase
      .from("crm_pipeline_stages")
      .select("*")
      .eq("organization_id", orgId)
      .order("sort_order", { ascending: true }),
    supabase.from("crm_lead_sources").select("id, name").eq("organization_id", orgId),
    supabase.from("crm_activity_types").select("code, name, color").eq("organization_id", orgId),
    supabase
      .from("crm_companies")
      .select("id, legal_name, commercial_status, source_id, assigned_to, active, created_at")
      .eq("organization_id", orgId)
      .is("archived_at", null),
    supabase
      .from("crm_contacts")
      .select("id, company_id, assigned_to, active, created_at")
      .eq("organization_id", orgId)
      .is("archived_at", null),
    supabase
      .from("crm_leads")
      .select("id, status, source_id, assigned_to, created_at")
      .eq("organization_id", orgId)
      .is("archived_at", null),
    supabase
      .from("crm_opportunities")
      .select(
        "id, title, company_id, stage_id, source_id, assigned_to, estimated_value, weighted_value, currency, probability, won_at, lost_at, created_at"
      )
      .eq("organization_id", orgId)
      .is("archived_at", null),
    supabase
      .from("crm_activities")
      .select("id, activity_type_code, company_id, assigned_to, activity_date")
      .eq("organization_id", orgId),
    supabase
      .from("crm_tasks")
      .select("id, title, status, priority, due_date, company_id, assigned_to")
      .eq("organization_id", orgId),
    supabase
      .from("crm_events")
      .select("id, title, event_type, status, start_at, company_id, assigned_to")
      .eq("organization_id", orgId)
      .gte("start_at", nowIso)
      .lte("start_at", in14DaysIso)
      .order("start_at", { ascending: true }),
  ]);

  const settingsMap = new Map((settingsRows ?? []).map((s) => [s.key, s.value]));
  const ufRate = Number(settingsMap.get("uf_reference_clp") || "38500") || 38500;
  const usdRate = Number(settingsMap.get("usd_reference_clp") || "960") || 960;

  const userMap = new Map(users.map((u) => [u.id, u]));
  const stageMap = new Map((stages ?? []).map((s) => [s.id, s]));
  const sourceMap = new Map((sources ?? []).map((s) => [s.id, s.name]));
  const actTypeMap = new Map(
    (activityTypes ?? []).map((t) => [t.code, { name: t.name, color: t.color }])
  );
  const companyMap = new Map(
    (companies ?? []).map((c) => [c.id, c])
  );

  // Aplicar filtros globales
  const fCompanies = (companies ?? []).filter((c) => {
    if (ownerId !== "ALL" && c.assigned_to !== ownerId) return false;
    if (companyId !== "ALL" && c.id !== companyId) return false;
    if (commercialStatus !== "ALL" && c.commercial_status !== commercialStatus)
      return false;
    if (sourceId !== "ALL" && c.source_id !== sourceId) return false;
    return true;
  });

  const fCompanyIds = new Set(fCompanies.map((c) => c.id));

  const fContacts = (contacts ?? []).filter((ct) => {
    if (ownerId !== "ALL" && ct.assigned_to !== ownerId) return false;
    if (companyId !== "ALL" && ct.company_id !== companyId) return false;
    if (commercialStatus !== "ALL" && ct.company_id && !fCompanyIds.has(ct.company_id))
      return false;
    return true;
  });

  const fLeads = (leads ?? []).filter((l) => {
    if (ownerId !== "ALL" && l.assigned_to !== ownerId) return false;
    if (sourceId !== "ALL" && l.source_id !== sourceId) return false;
    return true;
  });

  const fLeadsPeriod = periodStartIso
    ? fLeads.filter((l) => l.created_at >= periodStartIso)
    : fLeads;

  const fOpps = (opportunities ?? []).filter((o) => {
    if (ownerId !== "ALL" && o.assigned_to !== ownerId) return false;
    if (companyId !== "ALL" && o.company_id !== companyId) return false;
    if (sourceId !== "ALL" && o.source_id !== sourceId) return false;
    if (commercialStatus !== "ALL" && o.company_id && !fCompanyIds.has(o.company_id))
      return false;
    if (periodStartIso && o.created_at < periodStartIso) return false;
    return true;
  });

  const fActivities = (activities ?? []).filter((a) => {
    if (ownerId !== "ALL" && a.assigned_to !== ownerId) return false;
    if (companyId !== "ALL" && a.company_id !== companyId) return false;
    if (periodStartIso && a.activity_date < periodStartIso) return false;
    return true;
  });

  const fTasks = (tasks ?? []).filter((t) => {
    if (ownerId !== "ALL" && t.assigned_to !== ownerId) return false;
    if (companyId !== "ALL" && t.company_id !== companyId) return false;
    return true;
  });

  const fEvents = (events ?? []).filter((e) => {
    if (ownerId !== "ALL" && e.assigned_to !== ownerId) return false;
    if (companyId !== "ALL" && e.company_id !== companyId) return false;
    if (e.status === "cancelado") return false;
    return true;
  });

  // KPIs
  let openOpportunities = 0;
  let pipelineTotalClp = 0;
  let pipelineWeightedClp = 0;
  let wonCount = 0;
  let wonValueClp = 0;
  let lostCount = 0;
  let lostValueClp = 0;

  for (const opp of fOpps) {
    const st = stageMap.get(opp.stage_id);
    const valClp = convertToClp(opp.estimated_value, opp.currency, ufRate, usdRate);
    const wClp = convertToClp(opp.weighted_value, opp.currency, ufRate, usdRate);

    if (st?.is_won) {
      wonCount++;
      wonValueClp += valClp;
    } else if (st?.is_lost) {
      lostCount++;
      lostValueClp += valClp;
    } else {
      openOpportunities++;
      pipelineTotalClp += valClp;
      pipelineWeightedClp += wClp;
    }
  }

  const closedTotal = wonCount + lostCount;
  const conversionRate =
    closedTotal > 0 ? Math.round((wonCount / closedTotal) * 1000) / 10 : 0;

  const openTasks = fTasks.filter(
    (t) => t.status === "pendiente" || t.status === "en_progreso"
  );
  const overdueTasks = openTasks.filter(
    (t) => t.due_date && t.due_date < nowIso
  );

  // A. Embudo comercial
  const contactedLeads = fLeads.filter((l) =>
    ["contactado", "calificado", "convertido"].includes(l.status)
  ).length;
  const qualifiedLeads = fLeads.filter((l) =>
    ["calificado", "convertido"].includes(l.status)
  ).length;
  const proposalCount = fOpps.filter((o) => {
    const code = stageMap.get(o.stage_id)?.code || "";
    return ["propuesta", "negociacion", "ganada"].includes(code);
  }).length;
  const negotiationCount = fOpps.filter((o) => {
    const code = stageMap.get(o.stage_id)?.code || "";
    return ["negociacion", "ganada"].includes(code);
  }).length;

  const funnel = [
    { stage: "Prospectos", count: fLeads.length, color: "#0D1B2A" },
    { stage: "Contactados", count: contactedLeads, color: "#1E3A5F" },
    { stage: "Calificados", count: qualifiedLeads, color: "#159F91" },
    { stage: "Propuestas", count: proposalCount, color: "#D99A55" },
    { stage: "Negociación", count: negotiationCount, color: "#B97A35" },
    { stage: "Ganados", count: wonCount, color: "#16A34A" },
  ];

  // B. Evolución mensual (últimos 6 meses)
  const monthBuckets = new Map<
    string,
    { month: string; created: number; won: number; lost: number; wonValue: number }
  >();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = new Intl.DateTimeFormat("es-CL", {
      month: "short",
      year: "2-digit",
    }).format(d);
    monthBuckets.set(key, { month: label, created: 0, won: 0, lost: 0, wonValue: 0 });
  }

  for (const opp of fOpps) {
    const cKey = opp.created_at.slice(0, 7);
    const b = monthBuckets.get(cKey);
    if (b) b.created++;

    const st = stageMap.get(opp.stage_id);
    if (st?.is_won) {
      const wKey = (opp.won_at || opp.created_at).slice(0, 7);
      const wb = monthBuckets.get(wKey);
      if (wb) {
        wb.won++;
        wb.wonValue += convertToClp(opp.estimated_value, opp.currency, ufRate, usdRate);
      }
    } else if (st?.is_lost) {
      const lKey = (opp.lost_at || opp.created_at).slice(0, 7);
      const lb = monthBuckets.get(lKey);
      if (lb) lb.lost++;
    }
  }

  // C. Pipeline por etapa
  const pipelineByStage = (stages ?? [])
    .filter((s) => s.active)
    .map((st) => {
      const items = fOpps.filter((o) => o.stage_id === st.id);
      const value = items.reduce(
        (acc, o) =>
          acc + convertToClp(o.estimated_value, o.currency, ufRate, usdRate),
        0
      );
      const weightedValue = items.reduce(
        (acc, o) =>
          acc + convertToClp(o.weighted_value, o.currency, ufRate, usdRate),
        0
      );
      return {
        stage: st.name,
        count: items.length,
        value: Math.round(value),
        weightedValue: Math.round(weightedValue),
        color: st.color,
      };
    });

  // D. Rendimiento por responsable
  const ownerStats = new Map<
    string,
    {
      userId: string;
      name: string;
      opportunities: number;
      pipelineValue: number;
      wonCount: number;
      wonValue: number;
    }
  >();
  for (const opp of fOpps) {
    const uid = opp.assigned_to || "unassigned";
    const entry = ownerStats.get(uid) ?? {
      userId: uid,
      name: userMap.get(uid)?.full_name || "Sin asignar",
      opportunities: 0,
      pipelineValue: 0,
      wonCount: 0,
      wonValue: 0,
    };
    const st = stageMap.get(opp.stage_id);
    const valClp = convertToClp(opp.estimated_value, opp.currency, ufRate, usdRate);
    entry.opportunities++;
    if (st?.is_won) {
      entry.wonCount++;
      entry.wonValue += Math.round(valClp);
    } else if (!st?.is_lost) {
      entry.pipelineValue += Math.round(valClp);
    }
    ownerStats.set(uid, entry);
  }

  // E. Origen de prospectos
  const sourceCounts = new Map<string, number>();
  for (const l of fLeads) {
    const label = (l.source_id && sourceMap.get(l.source_id)) || "Sin especificar";
    sourceCounts.set(label, (sourceCounts.get(label) ?? 0) + 1);
  }
  const leadsBySource = Array.from(sourceCounts.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count);

  // F. Actividades por tipo
  const actCounts = new Map<string, number>();
  for (const a of fActivities) {
    const code = a.activity_type_code || "otro";
    actCounts.set(code, (actCounts.get(code) ?? 0) + 1);
  }
  const activitiesByType = Array.from(actCounts.entries()).map(([code, count]) => ({
    type: actTypeMap.get(code)?.name || code,
    count,
    color: actTypeMap.get(code)?.color || "#159F91",
  }));

  // G. Conversión entre etapas del embudo
  const stageConversions = funnel.slice(0, -1).map((curr, idx) => {
    const next = funnel[idx + 1];
    const rate =
      curr.count > 0 ? Math.min(100, Math.round((next.count / curr.count) * 100)) : 0;
    return {
      from: curr.stage,
      to: next.stage,
      rate,
    };
  });

  // H. Próximas actividades y tareas
  const upcomingCommitments: CrmDashboardResponse["upcomingCommitments"] = [
    ...fEvents.slice(0, 6).map((e) => ({
      id: e.id,
      kind: "event" as const,
      title: e.title,
      date: e.start_at,
      subtitle:
        (e.company_id && companyMap.get(e.company_id)?.legal_name) ||
        e.event_type,
    })),
    ...openTasks
      .filter((t) => Boolean(t.due_date))
      .sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""))
      .slice(0, 6)
      .map((t) => ({
        id: t.id,
        kind: "task" as const,
        title: t.title,
        date: t.due_date as string,
        subtitle:
          (t.company_id && companyMap.get(t.company_id)?.legal_name) ||
          "Tarea comercial",
        priority: t.priority,
        overdue: Boolean(t.due_date && t.due_date < nowIso),
      })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);

  const response: CrmDashboardResponse = {
    kpis: {
      totalLeads: fLeads.length,
      newLeadsPeriod: fLeadsPeriod.length,
      totalCompanies: fCompanies.length,
      activeClients: fCompanies.filter((c) => c.commercial_status === "activo")
        .length,
      totalContacts: fContacts.length,
      openOpportunities,
      pipelineTotalClp: Math.round(pipelineTotalClp),
      pipelineWeightedClp: Math.round(pipelineWeightedClp),
      wonCount,
      wonValueClp: Math.round(wonValueClp),
      lostCount,
      lostValueClp: Math.round(lostValueClp),
      conversionRate,
      pendingTasks: openTasks.length,
      overdueTasks: overdueTasks.length,
      upcomingMeetings: fEvents.length,
    },
    funnel,
    monthlyEvolution: Array.from(monthBuckets.values()),
    pipelineByStage,
    performanceByOwner: Array.from(ownerStats.values()).sort(
      (a, b) => b.wonValue + b.pipelineValue - (a.wonValue + a.pipelineValue)
    ),
    leadsBySource,
    activitiesByType,
    stageConversions,
    upcomingCommitments,
  };

  return NextResponse.json(response);
}
