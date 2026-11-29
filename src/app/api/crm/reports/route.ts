import { NextResponse } from "next/server";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getCrmAssignableUsers } from "@/services/crm-users.service";
import { convertToClp, formatSantiagoDate } from "@/lib/crm/datetime";
import {
  buildSafeCsv,
  buildSafeXlsxBuffer,
  type ExportColumn,
} from "@/lib/crm/export";
import type { CrmUserOption } from "@/types/crm";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const reportKey = searchParams.get("report") || "opportunities_by_stage";
  const format = searchParams.get("format") || "json";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const dateFrom = searchParams.get("from") || "";
  const dateTo = searchParams.get("to") || "";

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
    { data: companies },
    { data: leads },
    { data: opportunities },
    { data: activities },
    { data: tasks },
  ] = await Promise.all([
    getCrmAssignableUsers(currentUser, orgId),
    supabase.from("crm_settings").select("key, value").eq("organization_id", orgId),
    supabase.from("crm_pipeline_stages").select("*").eq("organization_id", orgId).order("sort_order"),
    supabase.from("crm_lead_sources").select("id, name").eq("organization_id", orgId),
    supabase.from("crm_companies").select("*").eq("organization_id", orgId).is("archived_at", null),
    supabase.from("crm_leads").select("*").eq("organization_id", orgId).is("archived_at", null),
    supabase.from("crm_opportunities").select("*").eq("organization_id", orgId).is("archived_at", null),
    supabase.from("crm_activities").select("*").eq("organization_id", orgId),
    supabase.from("crm_tasks").select("*").eq("organization_id", orgId),
  ]);

  const settingsMap = new Map((settingsRows ?? []).map((s) => [s.key, s.value]));
  const ufRate = Number(settingsMap.get("uf_reference_clp") || "38500") || 38500;
  const usdRate = Number(settingsMap.get("usd_reference_clp") || "960") || 960;

  const userMap = new Map(users.map((u) => [u.id, u.full_name]));
  const stageMap = new Map((stages ?? []).map((s) => [s.id, s]));
  const sourceMap = new Map((sources ?? []).map((s) => [s.id, s.name]));
  const companyMap = new Map((companies ?? []).map((c) => [c.id, c.legal_name]));

  const inRange = (iso: string | null | undefined) => {
    if (!iso) return true;
    const d = iso.slice(0, 10);
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    return true;
  };
  const byOwner = (assignedTo: string | null | undefined) =>
    ownerId === "ALL" || assignedTo === ownerId;

  const fLeads = (leads ?? []).filter(
    (l) => byOwner(l.assigned_to) && inRange(l.created_at)
  );
  const fCompanies = (companies ?? []).filter(
    (c) => byOwner(c.assigned_to) && inRange(c.created_at)
  );
  const fOpps = (opportunities ?? []).filter(
    (o) => byOwner(o.assigned_to) && inRange(o.created_at)
  );
  const fActs = (activities ?? []).filter(
    (a) => byOwner(a.assigned_to) && inRange(a.activity_date)
  );
  const fTasks = (tasks ?? []).filter((t) => byOwner(t.assigned_to));

  let title = "Reporte Comercial";
  let columns: ExportColumn[] = [];
  let rows: Record<string, unknown>[] = [];

  switch (reportKey) {
    case "leads_by_period": {
      title = "Prospectos por Período";
      columns = [
        { key: "fecha", header: "Fecha ingreso", width: 16 },
        { key: "nombre", header: "Prospecto", width: 26 },
        { key: "empresa", header: "Empresa", width: 24 },
        { key: "origen", header: "Origen", width: 20 },
        { key: "estado", header: "Estado", width: 16 },
        { key: "prioridad", header: "Prioridad", width: 14 },
        { key: "responsable", header: "Responsable", width: 22 },
      ];
      rows = fLeads.map((l) => ({
        fecha: formatSantiagoDate(l.created_at),
        nombre: l.lead_name,
        empresa: l.company_name,
        origen: (l.source_id && sourceMap.get(l.source_id)) || "Sin origen",
        estado: l.status,
        prioridad: l.priority,
        responsable: (l.assigned_to && userMap.get(l.assigned_to)) || "Sin asignar",
      }));
      break;
    }
    case "leads_by_source": {
      title = "Prospectos por Origen";
      columns = [
        { key: "origen", header: "Canal de captación", width: 28 },
        { key: "total", header: "Total prospectos", width: 18 },
        { key: "convertidos", header: "Convertidos", width: 16 },
        { key: "tasa", header: "Conversión (%)", width: 16 },
      ];
      const map = new Map<string, { total: number; conv: number }>();
      for (const l of fLeads) {
        const k = (l.source_id && sourceMap.get(l.source_id)) || "Sin origen";
        const cur = map.get(k) ?? { total: 0, conv: 0 };
        cur.total++;
        if (l.status === "convertido") cur.conv++;
        map.set(k, cur);
      }
      rows = Array.from(map.entries()).map(([origen, v]) => ({
        origen,
        total: v.total,
        convertidos: v.conv,
        tasa: v.total > 0 ? Math.round((v.conv / v.total) * 1000) / 10 : 0,
      }));
      break;
    }
    case "lead_conversion": {
      title = "Conversión de Prospectos";
      columns = [
        { key: "estado", header: "Estado", width: 24 },
        { key: "cantidad", header: "Cantidad", width: 16 },
        { key: "porcentaje", header: "% del total", width: 16 },
      ];
      const map = new Map<string, number>();
      for (const l of fLeads) map.set(l.status, (map.get(l.status) ?? 0) + 1);
      rows = Array.from(map.entries()).map(([estado, cantidad]) => ({
        estado,
        cantidad,
        porcentaje:
          fLeads.length > 0
            ? Math.round((cantidad / fLeads.length) * 1000) / 10
            : 0,
      }));
      break;
    }
    case "opportunities_by_stage": {
      title = "Oportunidades por Etapa";
      columns = [
        { key: "etapa", header: "Etapa", width: 24 },
        { key: "cantidad", header: "Oportunidades", width: 16 },
        { key: "valor_clp", header: "Valor Total (CLP)", width: 20 },
        { key: "ponderado_clp", header: "Valor Ponderado (CLP)", width: 22 },
      ];
      rows = (stages ?? []).map((st) => {
        const list = fOpps.filter((o) => o.stage_id === st.id);
        return {
          etapa: st.name,
          cantidad: list.length,
          valor_clp: Math.round(
            list.reduce(
              (a, o) => a + convertToClp(o.estimated_value, o.currency, ufRate, usdRate),
              0
            )
          ),
          ponderado_clp: Math.round(
            list.reduce(
              (a, o) => a + convertToClp(o.weighted_value, o.currency, ufRate, usdRate),
              0
            )
          ),
        };
      });
      break;
    }
    case "pipeline_by_owner":
    case "user_performance": {
      title =
        reportKey === "pipeline_by_owner"
          ? "Pipeline por Responsable"
          : "Rendimiento Comercial por Usuario";
      columns = [
        { key: "usuario", header: "Responsable", width: 26 },
        { key: "abiertas", header: "Oport. Abiertas", width: 16 },
        { key: "pipeline_clp", header: "Pipeline (CLP)", width: 20 },
        { key: "ganadas", header: "Ventas Ganadas", width: 16 },
        { key: "ventas_clp", header: "Monto Ganado (CLP)", width: 22 },
        { key: "perdidas", header: "Perdidas", width: 14 },
        { key: "tasa", header: "Efectividad (%)", width: 16 },
      ];
      const map = new Map<
        string,
        { ab: number; pipe: number; won: number; wonVal: number; lost: number }
      >();
      for (const o of fOpps) {
        const k = (o.assigned_to && userMap.get(o.assigned_to)) || "Sin asignar";
        const cur = map.get(k) ?? { ab: 0, pipe: 0, won: 0, wonVal: 0, lost: 0 };
        const st = stageMap.get(o.stage_id);
        const val = convertToClp(o.estimated_value, o.currency, ufRate, usdRate);
        if (st?.is_won) {
          cur.won++;
          cur.wonVal += val;
        } else if (st?.is_lost) {
          cur.lost++;
        } else {
          cur.ab++;
          cur.pipe += val;
        }
        map.set(k, cur);
      }
      rows = Array.from(map.entries()).map(([usuario, v]) => {
        const closed = v.won + v.lost;
        return {
          usuario,
          abiertas: v.ab,
          pipeline_clp: Math.round(v.pipe),
          ganadas: v.won,
          ventas_clp: Math.round(v.wonVal),
          perdidas: v.lost,
          tasa: closed > 0 ? Math.round((v.won / closed) * 1000) / 10 : 0,
        };
      });
      break;
    }
    case "won_sales": {
      title = "Ventas Ganadas por Período";
      columns = [
        { key: "cierre", header: "Fecha cierre", width: 16 },
        { key: "titulo", header: "Oportunidad", width: 28 },
        { key: "empresa", header: "Empresa", width: 24 },
        { key: "monto", header: "Valor", width: 16 },
        { key: "moneda", header: "Moneda", width: 12 },
        { key: "monto_clp", header: "Equivalente CLP", width: 18 },
        { key: "responsable", header: "Responsable", width: 22 },
      ];
      rows = fOpps
        .filter((o) => stageMap.get(o.stage_id)?.is_won)
        .map((o) => ({
          cierre: formatSantiagoDate(o.won_at || o.updated_at),
          titulo: o.title,
          empresa: (o.company_id && companyMap.get(o.company_id)) || "—",
          monto: o.estimated_value,
          moneda: o.currency,
          monto_clp: Math.round(
            convertToClp(o.estimated_value, o.currency, ufRate, usdRate)
          ),
          responsable: (o.assigned_to && userMap.get(o.assigned_to)) || "Sin asignar",
        }));
      break;
    }
    case "lost_sales": {
      title = "Ventas Perdidas";
      columns = [
        { key: "fecha", header: "Fecha", width: 16 },
        { key: "titulo", header: "Oportunidad", width: 26 },
        { key: "empresa", header: "Empresa", width: 24 },
        { key: "motivo", header: "Motivo de pérdida", width: 24 },
        { key: "competidor", header: "Competidor", width: 20 },
        { key: "monto_clp", header: "Valor CLP", width: 18 },
        { key: "responsable", header: "Responsable", width: 22 },
      ];
      rows = fOpps
        .filter((o) => stageMap.get(o.stage_id)?.is_lost)
        .map((o) => ({
          fecha: formatSantiagoDate(o.lost_at || o.updated_at),
          titulo: o.title,
          empresa: (o.company_id && companyMap.get(o.company_id)) || "—",
          motivo: o.loss_reason || "No especificado",
          competidor: o.competitor || "—",
          monto_clp: Math.round(
            convertToClp(o.estimated_value, o.currency, ufRate, usdRate)
          ),
          responsable: (o.assigned_to && userMap.get(o.assigned_to)) || "Sin asignar",
        }));
      break;
    }
    case "loss_reasons": {
      title = "Motivos de Pérdida";
      columns = [
        { key: "motivo", header: "Motivo de pérdida", width: 28 },
        { key: "cantidad", header: "Cantidad", width: 16 },
        { key: "valor_clp", header: "Monto perdido (CLP)", width: 22 },
      ];
      const map = new Map<string, { c: number; val: number }>();
      for (const o of fOpps.filter((x) => stageMap.get(x.stage_id)?.is_lost)) {
        const k = o.loss_reason || "No especificado";
        const cur = map.get(k) ?? { c: 0, val: 0 };
        cur.c++;
        cur.val += convertToClp(o.estimated_value, o.currency, ufRate, usdRate);
        map.set(k, cur);
      }
      rows = Array.from(map.entries()).map(([motivo, v]) => ({
        motivo,
        cantidad: v.c,
        valor_clp: Math.round(v.val),
      }));
      break;
    }
    case "activities_by_user": {
      title = "Actividades por Usuario";
      columns = [
        { key: "usuario", header: "Usuario", width: 26 },
        { key: "total", header: "Total actividades", width: 18 },
        { key: "reuniones", header: "Reuniones / Visitas", width: 20 },
        { key: "llamadas", header: "Llamadas", width: 14 },
        { key: "correos", header: "Correos", width: 14 },
      ];
      const map = new Map<string, { tot: number; meet: number; call: number; mail: number }>();
      for (const a of fActs) {
        const k = (a.assigned_to && userMap.get(a.assigned_to)) || "Sin asignar";
        const cur = map.get(k) ?? { tot: 0, meet: 0, call: 0, mail: 0 };
        cur.tot++;
        if (["reunion", "visita", "videoconferencia"].includes(a.activity_type_code)) cur.meet++;
        if (a.activity_type_code === "llamada") cur.call++;
        if (a.activity_type_code === "correo") cur.mail++;
        map.set(k, cur);
      }
      rows = Array.from(map.entries()).map(([usuario, v]) => ({
        usuario,
        total: v.tot,
        reuniones: v.meet,
        llamadas: v.call,
        correos: v.mail,
      }));
      break;
    }
    case "tasks_status": {
      title = "Tareas Pendientes y Vencidas";
      const nowIso = new Date().toISOString();
      columns = [
        { key: "titulo", header: "Tarea", width: 28 },
        { key: "empresa", header: "Empresa", width: 22 },
        { key: "prioridad", header: "Prioridad", width: 14 },
        { key: "estado", header: "Estado", width: 16 },
        { key: "vencimiento", header: "Vencimiento", width: 16 },
        { key: "vencida", header: "Vencida", width: 12 },
        { key: "responsable", header: "Responsable", width: 22 },
      ];
      rows = fTasks
        .filter((t) => t.status === "pendiente" || t.status === "en_progreso")
        .map((t) => ({
          titulo: t.title,
          empresa: (t.company_id && companyMap.get(t.company_id)) || "—",
          prioridad: t.priority,
          estado: t.status,
          vencimiento: formatSantiagoDate(t.due_date),
          vencida: t.due_date && t.due_date < nowIso ? "Sí" : "No",
          responsable: (t.assigned_to && userMap.get(t.assigned_to)) || "Sin asignar",
        }));
      break;
    }
    case "new_clients": {
      title = "Clientes Nuevos";
      columns = [
        { key: "fecha", header: "Fecha registro", width: 16 },
        { key: "razon_social", header: "Razón social", width: 28 },
        { key: "rut", header: "RUT", width: 16 },
        { key: "industria", header: "Industria", width: 22 },
        { key: "estado", header: "Estado", width: 16 },
        { key: "responsable", header: "Responsable", width: 22 },
      ];
      rows = fCompanies.map((c) => ({
        fecha: formatSantiagoDate(c.created_at),
        razon_social: c.legal_name,
        rut: c.rut || "—",
        industria: c.industry || "—",
        estado: c.commercial_status,
        responsable: (c.assigned_to && userMap.get(c.assigned_to)) || "Sin asignar",
      }));
      break;
    }
    case "monthly_sales": {
      title = "Evolución Mensual de Ventas";
      columns = [
        { key: "mes", header: "Mes", width: 16 },
        { key: "creadas", header: "Oportunidades creadas", width: 22 },
        { key: "ganadas", header: "Ventas ganadas", width: 18 },
        { key: "monto_ganado_clp", header: "Monto ganado (CLP)", width: 22 },
        { key: "perdidas", header: "Perdidas", width: 14 },
      ];
      const map = new Map<
        string,
        { creadas: number; ganadas: number; monto: number; perdidas: number }
      >();
      for (const o of fOpps) {
        const m = o.created_at.slice(0, 7);
        const cur = map.get(m) ?? { creadas: 0, ganadas: 0, monto: 0, perdidas: 0 };
        cur.creadas++;
        const st = stageMap.get(o.stage_id);
        if (st?.is_won) {
          cur.ganadas++;
          cur.monto += convertToClp(o.estimated_value, o.currency, ufRate, usdRate);
        } else if (st?.is_lost) {
          cur.perdidas++;
        }
        map.set(m, cur);
      }
      rows = Array.from(map.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mes, v]) => ({
          mes,
          creadas: v.creadas,
          ganadas: v.ganadas,
          monto_ganado_clp: Math.round(v.monto),
          perdidas: v.perdidas,
        }));
      break;
    }
    default:
      return NextResponse.json({ error: "Reporte no reconocido." }, { status: 400 });
  }

  if (format === "csv") {
    const csv = buildSafeCsv(columns, rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="findex-crm-${reportKey}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (format === "xlsx") {
    const buf = await buildSafeXlsxBuffer(title, columns, rows);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="findex-crm-${reportKey}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return NextResponse.json({ report: reportKey, title, columns, rows });
}
