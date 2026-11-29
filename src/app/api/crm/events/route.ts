import { NextResponse } from "next/server";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmEventSchema } from "@/lib/crm/validators";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const ownerId = searchParams.get("owner_id") || "ALL";
  const eventType = searchParams.get("type") || "ALL";
  const scope = searchParams.get("scope") || "general"; // personal | general

  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_events")
    .select(
      "*, crm_event_attendees(*), crm_companies(legal_name), crm_contacts(first_name, last_name), crm_opportunities(title)"
    )
    .eq("organization_id", orgId);

  if (from) query = query.gte("end_at", from);
  if (to) query = query.lte("start_at", to);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (eventType !== "ALL") query = query.eq("event_type", eventType);

  const [{ data: events, error }, { data: tasks }] = await Promise.all([
    query.order("start_at", { ascending: true }).limit(400),
    supabase
      .from("crm_tasks")
      .select("id, title, priority, status, due_date, assigned_to, company_id, crm_companies(legal_name)")
      .eq("organization_id", orgId)
      .not("due_date", "is", null)
      .in("status", ["pendiente", "en_progreso"])
      .order("due_date", { ascending: true })
      .limit(200),
  ]);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar el calendario." },
      { status: 500 }
    );
  }

  let mappedEvents = (events ?? []).map((row) => {
    const comp = row.crm_companies as { legal_name?: string } | null;
    const cont = row.crm_contacts as { first_name?: string; last_name?: string } | null;
    const opp = row.crm_opportunities as { title?: string } | null;
    const attendees = (row.crm_event_attendees ?? []) as Array<{
      id: string;
      event_id: string;
      user_id: string | null;
      external_email: string | null;
      external_name: string | null;
      response_status: "pendiente" | "aceptado" | "rechazado" | "tentativo";
    }>;
    const {
      crm_companies: _c,
      crm_contacts: _ct,
      crm_opportunities: _o,
      crm_event_attendees: _a,
      ...rest
    } = row;
    void _c;
    void _ct;
    void _o;
    void _a;
    return {
      ...rest,
      attendees,
      company_name: comp?.legal_name ?? null,
      contact_name: cont ? `${cont.first_name || ""} ${cont.last_name || ""}`.trim() : null,
      opportunity_title: opp?.title ?? null,
    };
  });

  if (scope === "personal") {
    const uid = auth.session.userId;
    mappedEvents = mappedEvents.filter(
      (ev) =>
        ev.assigned_to === uid ||
        ev.created_by === uid ||
        ev.attendees.some((a: { user_id: string | null }) => a.user_id === uid)
    );
  }

  let mappedTasks = (tasks ?? []).map((t) => {
    const comp = t.crm_companies as { legal_name?: string } | null;
    return {
      id: t.id,
      title: t.title,
      priority: t.priority,
      status: t.status,
      due_date: t.due_date as string,
      assigned_to: t.assigned_to,
      company_id: t.company_id,
      company_name: comp?.legal_name ?? null,
    };
  });

  if (scope === "personal") {
    mappedTasks = mappedTasks.filter((t) => t.assigned_to === auth.session.userId);
  } else if (ownerId !== "ALL") {
    mappedTasks = mappedTasks.filter((t) => t.assigned_to === ownerId);
  }

  return NextResponse.json({ events: mappedEvents, tasks: mappedTasks });
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = crmEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de evento inválidos." },
        { status: 400 }
      );
    }

    const { attendee_user_ids, ...eventData } = parsed.data;
    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();

    const { data, error } = await supabase
      .from("crm_events")
      .insert({
        ...eventData,
        organization_id: orgId,
        assigned_to: eventData.assigned_to || auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: "No fue posible crear el evento en el calendario." },
        { status: 500 }
      );
    }

    if (attendee_user_ids.length > 0) {
      const rows = Array.from(new Set(attendee_user_ids)).map((uid) => ({
        organization_id: orgId,
        event_id: data.id,
        user_id: uid,
        response_status: uid === auth.session.userId ? "aceptado" : "pendiente",
      }));
      await supabase.from("crm_event_attendees").insert(rows);
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "event",
      entityId: data.id,
      action: "event.create",
      metadata: { title: data.title, start_at: data.start_at },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
