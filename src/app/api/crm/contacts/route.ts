import { NextResponse } from "next/server";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmContactSchema } from "@/lib/crm/validators";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const companyId = searchParams.get("company_id") || "ALL";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const status = searchParams.get("status") || "ALL";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") || "25") || 25));

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_contacts")
    .select("*, crm_companies(legal_name)", { count: "exact" })
    .eq("organization_id", auth.session.activeOrgId)
    .is("archived_at", null);

  if (companyId !== "ALL") query = query.eq("company_id", companyId);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (status !== "ALL") query = query.eq("status", status);
  if (q) {
    const safe = q.replace(/[%_\\]/g, "\\$&");
    query = query.or(
      `first_name.ilike.%${safe}%,last_name.ilike.%${safe}%,email.ilike.%${safe}%,job_title.ilike.%${safe}%,phone.ilike.%${safe}%`
    );
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, count, error } = await query
    .order("updated_at", { ascending: false })
    .range(from, to);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar los contactos." },
      { status: 500 }
    );
  }

  const items = (data ?? []).map((row) => {
    const comp = row.crm_companies as { legal_name?: string } | null;
    const { crm_companies: _ignore, ...rest } = row;
    void _ignore;
    return {
      ...rest,
      company_name: comp?.legal_name ?? null,
    };
  });

  return NextResponse.json({ items, total: count ?? 0, page, pageSize });
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = crmContactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de contacto inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("crm_contacts")
      .insert({
        ...parsed.data,
        organization_id: orgId,
        assigned_to: parsed.data.assigned_to || auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: "No fue posible crear el contacto." },
        { status: 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "contact",
      entityId: data.id,
      action: "contact.create",
      metadata: { name: `${data.first_name} ${data.last_name}`.trim() },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
