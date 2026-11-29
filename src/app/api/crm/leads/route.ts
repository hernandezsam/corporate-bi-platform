import { NextResponse } from "next/server";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmLeadSchema } from "@/lib/crm/validators";
import { formatChileanRut, normalizeChileanRut } from "@/lib/crm/rut";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const status = searchParams.get("status") || "ALL";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const sourceId = searchParams.get("source_id") || "ALL";
  const priority = searchParams.get("priority") || "ALL";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") || "25") || 25));

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_leads")
    .select("*", { count: "exact" })
    .eq("organization_id", auth.session.activeOrgId)
    .is("archived_at", null);

  if (status !== "ALL") query = query.eq("status", status);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (sourceId !== "ALL") query = query.eq("source_id", sourceId);
  if (priority !== "ALL") query = query.eq("priority", priority);
  if (q) {
    const safe = q.replace(/[%_\\]/g, "\\$&");
    query = query.or(
      `lead_name.ilike.%${safe}%,company_name.ilike.%${safe}%,contact_name.ilike.%${safe}%,email.ilike.%${safe}%,rut.ilike.%${safe}%`
    );
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar los prospectos." },
      { status: 500 }
    );
  }

  return NextResponse.json({ items: data ?? [], total: count ?? 0, page, pageSize });
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = crmLeadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de prospecto inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const rutNorm = normalizeChileanRut(parsed.data.rut);
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_leads")
      .insert({
        ...parsed.data,
        organization_id: orgId,
        rut: rutNorm ? formatChileanRut(rutNorm) : null,
        rut_normalized: rutNorm,
        assigned_to: parsed.data.assigned_to || auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible crear el prospecto." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "lead",
      entityId: data.id,
      action: "lead.create",
      metadata: { lead_name: data.lead_name, company_name: data.company_name },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
