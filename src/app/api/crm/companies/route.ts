import { NextResponse } from "next/server";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmCompanySchema } from "@/lib/crm/validators";
import { formatChileanRut, normalizeChileanRut } from "@/lib/crm/rut";

export async function GET(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const industry = searchParams.get("industry") || "ALL";
  const ownerId = searchParams.get("owner_id") || "ALL";
  const status = searchParams.get("status") || "ALL";
  const includeInactive = searchParams.get("include_inactive") === "1";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") || "25") || 25));
  const sort = searchParams.get("sort") || "updated_at";
  const dir = searchParams.get("dir") === "asc";

  const allowedSorts = new Set(["legal_name", "industry", "commercial_status", "created_at", "updated_at"]);
  const sortCol = allowedSorts.has(sort) ? sort : "updated_at";

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("crm_companies")
    .select("*", { count: "exact" })
    .eq("organization_id", auth.session.activeOrgId)
    .is("archived_at", null);

  if (!includeInactive) query = query.eq("active", true);
  if (industry !== "ALL") query = query.eq("industry", industry);
  if (ownerId !== "ALL") query = query.eq("assigned_to", ownerId);
  if (status !== "ALL") query = query.eq("commercial_status", status);
  if (q) {
    const safe = q.replace(/[%_\\]/g, "\\$&");
    const normRut = normalizeChileanRut(q);
    query = query.or(
      normRut
        ? `legal_name.ilike.%${safe}%,trade_name.ilike.%${safe}%,rut.ilike.%${safe}%,rut_normalized.eq.${normRut}`
        : `legal_name.ilike.%${safe}%,trade_name.ilike.%${safe}%,rut.ilike.%${safe}%,email.ilike.%${safe}%`
    );
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, count, error } = await query
    .order(sortCol, { ascending: dir })
    .range(from, to);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible consultar las empresas." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    items: data ?? [],
    total: count ?? 0,
    page,
    pageSize,
  });
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = crmCompanySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de empresa inválidos." },
        { status: 400 }
      );
    }

    const rutNormalized = normalizeChileanRut(parsed.data.rut);
    const formattedRut = rutNormalized ? formatChileanRut(rutNormalized) : null;
    const supabase = await createServerSupabaseClient();

    const orgId = auth.session.activeOrgId;
    if (rutNormalized) {
      const { data: dup } = await supabase
        .from("crm_companies")
        .select("id, legal_name")
        .eq("organization_id", orgId)
        .eq("rut_normalized", rutNormalized)
        .is("archived_at", null)
        .maybeSingle();

      if (dup) {
        return NextResponse.json(
          {
            error: `Ya existe una empresa registrada con el RUT ${formattedRut} (${dup.legal_name}).`,
          },
          { status: 409 }
        );
      }
    }

    const payload = {
      ...parsed.data,
      organization_id: orgId,
      rut: formattedRut,
      rut_normalized: rutNormalized,
      assigned_to: parsed.data.assigned_to || auth.session.userId,
      created_by: auth.session.userId,
      updated_by: auth.session.userId,
    };

    const { data, error } = await supabase
      .from("crm_companies")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      const msg =
        error.code === "23505"
          ? "Ya existe una empresa activa con ese RUT."
          : "No fue posible crear la empresa.";
      return NextResponse.json(
        { error: msg },
        { status: error.code === "23505" ? 409 : 500 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "company",
      entityId: data.id,
      action: "company.create",
      metadata: { legal_name: data.legal_name, rut: data.rut },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
