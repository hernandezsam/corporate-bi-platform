import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmActivitySchema } from "@/lib/crm/validators";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const typeCode = searchParams.get("type") || "ALL";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const companyId = searchParams.get("company_id") || "ALL";
  const contactId = searchParams.get("contact_id") || "ALL";
  const oppId = searchParams.get("opportunity_id") || "ALL";
  const q = (searchParams.get("q") || "").trim();

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_activities")
    .select(
      "*, crm_companies(legal_name), crm_contacts(first_name, last_name), crm_opportunities(title)"
    )
    .eq("organization_id", auth.session.activeOrgId);

  if (typeCode !== "ALL") query = query.eq("activity_type_code", typeCode);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (companyId !== "ALL") query = query.eq("company_id", companyId);
  if (contactId !== "ALL") query = query.eq("contact_id", contactId);
  if (oppId !== "ALL") query = query.eq("opportunity_id", oppId);
  if (q) {
    const safe = q.replace(/[%_\\]/g, "\\$&");
    query = query.or(`subject.ilike.%${safe}%,description.ilike.%${safe}%,outcome.ilike.%${safe}%`);
  }

  const { data, error } = await query
    .order("activity_date", { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar las actividades." },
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
    const parsed = crmActivitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de actividad inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_activities")
      .insert({
        ...parsed.data,
        organization_id: orgId,
        activity_date: parsed.data.activity_date || new Date().toISOString(),
        assigned_to: parsed.data.assigned_to || auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible registrar la actividad." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "activity",
      entityId: data.id,
      action: "activity.create",
      metadata: { type: data.activity_type_code, subject: data.subject },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("crm_activities")
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);
  if (error) {
    return NextResponse.json({ error: "No fue posible eliminar la actividad." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
