import { NextResponse } from "next/server";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmTaskSchema } from "@/lib/crm/validators";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") || "ALL";
  const priority = searchParams.get("priority") || "ALL";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const overdueOnly = searchParams.get("overdue") === "1";
  const companyId = searchParams.get("company_id") || "ALL";
  const q = (searchParams.get("q") || "").trim();

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_tasks")
    .select(
      "*, crm_companies(legal_name), crm_contacts(first_name, last_name), crm_opportunities(title)"
    )
    .eq("organization_id", auth.session.activeOrgId);

  if (status !== "ALL") query = query.eq("status", status);
  if (priority !== "ALL") query = query.eq("priority", priority);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (companyId !== "ALL") query = query.eq("company_id", companyId);
  if (overdueOnly) {
    query = query
      .in("status", ["pendiente", "en_progreso"])
      .lt("due_date", new Date().toISOString());
  }
  if (q) {
    const safe = q.replace(/[%_\\]/g, "\\$&");
    query = query.or(`title.ilike.%${safe}%,description.ilike.%${safe}%`);
  }

  const { data, error } = await query
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(250);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar las tareas." },
      { status: 500 }
    );
  }

  const items = (data ?? []).map((row) => {
    const comp = row.crm_companies as { legal_name?: string } | null;
    const cont = row.crm_contacts as { first_name?: string; last_name?: string } | null;
    const opp = row.crm_opportunities as { title?: string } | null;
    const { crm_companies: _c, crm_contacts: _ct, crm_opportunities: _o, ...rest } = row;
    void _c;
    void _ct;
    void _o;
    return {
      ...rest,
      company_name: comp?.legal_name ?? null,
      contact_name: cont ? `${cont.first_name || ""} ${cont.last_name || ""}`.trim() : null,
      opportunity_title: opp?.title ?? null,
    };
  });

  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = crmTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de tarea inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_tasks")
      .insert({
        ...parsed.data,
        organization_id: orgId,
        completed_at:
          parsed.data.status === "completada" ? new Date().toISOString() : null,
        assigned_to: parsed.data.assigned_to || auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible crear la tarea." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "task",
      entityId: data.id,
      action: "task.create",
      metadata: { title: data.title, priority: data.priority },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
