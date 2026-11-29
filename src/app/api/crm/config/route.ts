import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { slugify } from "@/lib/security";

const configMutationSchema = z.object({
  resource: z.enum([
    "stage",
    "source",
    "activity_type",
    "product",
    "catalog",
    "setting",
  ]),
  id: z.string().uuid().optional(),
  key: z.string().trim().min(1).max(80).optional(),
  data: z.record(z.unknown()),
});

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request, { requireOrgAdmin: true });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = configMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos de configuración inválidos." },
        { status: 400 }
      );
    }

    const { resource, data } = parsed.data;
    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();

    if (resource === "stage") {
      const name = String(data.name || "").trim();
      if (name.length < 2) {
        return NextResponse.json(
          { error: "Nombre de etapa obligatorio." },
          { status: 400 }
        );
      }
      const code = slugify(String(data.code || name)) || `etapa-${Date.now()}`;
      const isWon = Boolean(data.is_won);
      const isLost = !isWon && Boolean(data.is_lost);
      const { data: row, error } = await supabase
        .from("crm_pipeline_stages")
        .insert({
          organization_id: orgId,
          name,
          code,
          default_probability: Math.max(
            0,
            Math.min(100, Number(data.default_probability ?? 20))
          ),
          color: String(data.color || "#159F91"),
          is_won: isWon,
          is_lost: isLost,
          sort_order: Number(data.sort_order ?? 10),
          active: data.active !== false,
        })
        .select("*")
        .single();
      if (error)
        return NextResponse.json(
          { error: "No se pudo crear la etapa (verifique nombre único)." },
          { status: 400 }
        );
      await logCrmAudit({
        organizationId: orgId,
        actorId: auth.session.userId,
        actorEmail: auth.session.profile.email,
        entityType: "crm_pipeline_stages",
        entityId: row.id,
        action: "config.create",
        metadata: { name },
      });
      return NextResponse.json({ item: row }, { status: 201 });
    }

    if (resource === "source") {
      const name = String(data.name || "").trim();
      if (name.length < 2)
        return NextResponse.json(
          { error: "Nombre de origen obligatorio." },
          { status: 400 }
        );
      const { data: row, error } = await supabase
        .from("crm_lead_sources")
        .insert({
          organization_id: orgId,
          name,
          description: String(data.description || ""),
          sort_order: Number(data.sort_order ?? 10),
          active: data.active !== false,
        })
        .select("*")
        .single();
      if (error)
        return NextResponse.json(
          { error: "No se pudo crear el origen." },
          { status: 400 }
        );
      return NextResponse.json({ item: row }, { status: 201 });
    }

    if (resource === "activity_type") {
      const name = String(data.name || "").trim();
      if (name.length < 2)
        return NextResponse.json(
          { error: "Nombre obligatorio." },
          { status: 400 }
        );
      const code = slugify(String(data.code || name)) || `act-${Date.now()}`;
      const { data: row, error } = await supabase
        .from("crm_activity_types")
        .insert({
          organization_id: orgId,
          code,
          name,
          icon: String(data.icon || "Activity"),
          color: String(data.color || "#159F91"),
          sort_order: Number(data.sort_order ?? 10),
          active: data.active !== false,
        })
        .select("*")
        .single();
      if (error)
        return NextResponse.json(
          { error: "No se pudo crear el tipo de actividad." },
          { status: 400 }
        );
      return NextResponse.json({ item: row }, { status: 201 });
    }

    if (resource === "product") {
      const name = String(data.name || "").trim();
      if (name.length < 2)
        return NextResponse.json(
          { error: "Nombre del producto/servicio obligatorio." },
          { status: 400 }
        );
      const currency = ["CLP", "UF", "USD"].includes(String(data.currency))
        ? String(data.currency)
        : "UF";
      const { data: row, error } = await supabase
        .from("crm_products")
        .insert({
          organization_id: orgId,
          name,
          description: String(data.description || ""),
          default_price: Math.max(0, Number(data.default_price ?? 0)),
          currency,
          sort_order: Number(data.sort_order ?? 10),
          active: data.active !== false,
        })
        .select("*")
        .single();
      if (error)
        return NextResponse.json(
          { error: "No se pudo crear el producto/servicio." },
          { status: 400 }
        );
      return NextResponse.json({ item: row }, { status: 201 });
    }

    if (resource === "catalog") {
      const catalogType = String(data.catalog_type || "");
      const label = String(data.label || "").trim();
      if (
        ![
          "industry",
          "company_status",
          "lead_status",
          "loss_reason",
          "priority",
        ].includes(catalogType) ||
        label.length < 2
      ) {
        return NextResponse.json(
          { error: "Tipo de catálogo y etiqueta obligatorios." },
          { status: 400 }
        );
      }
      const code =
        slugify(String(data.code || label)).replace(/-/g, "_") ||
        `item_${Date.now()}`;
      const { data: row, error } = await supabase
        .from("crm_catalog_items")
        .insert({
          organization_id: orgId,
          catalog_type: catalogType,
          code,
          label,
          color: String(data.color || "#64748B"),
          sort_order: Number(data.sort_order ?? 10),
          active: data.active !== false,
        })
        .select("*")
        .single();
      if (error)
        return NextResponse.json(
          { error: "No se pudo crear el elemento del catálogo." },
          { status: 400 }
        );
      return NextResponse.json({ item: row }, { status: 201 });
    }

    return NextResponse.json(
      { error: "Recurso no soportado para creación." },
      { status: 400 }
    );
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const auth = await verifyCrmApiRequest(request, { requireOrgAdmin: true });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = configMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
    }

    const { resource, id, key, data } = parsed.data;
    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();

    if (resource === "setting") {
      if (!key)
        return NextResponse.json({ error: "Clave requerida." }, { status: 400 });
      const value = String(data.value ?? "").trim();
      if (key === "visibility_scope" && !["own", "all"].includes(value)) {
        return NextResponse.json(
          { error: "Alcance inválido (use 'own' o 'all')." },
          { status: 400 }
        );
      }

      const { data: existingSetting } = await supabase
        .from("crm_settings")
        .select("key")
        .eq("organization_id", orgId)
        .eq("key", key)
        .maybeSingle();

      const { data: row, error } = existingSetting
        ? await supabase
            .from("crm_settings")
            .update({
              value,
              updated_by: auth.session.userId,
              updated_at: new Date().toISOString(),
            })
            .eq("organization_id", orgId)
            .eq("key", key)
            .select("*")
            .single()
        : await supabase
            .from("crm_settings")
            .insert({
              organization_id: orgId,
              key,
              value,
              updated_by: auth.session.userId,
              updated_at: new Date().toISOString(),
            })
            .select("*")
            .single();

      if (error)
        return NextResponse.json(
          { error: "No fue posible guardar el parámetro." },
          { status: 500 }
        );
      await logCrmAudit({
        organizationId: orgId,
        actorId: auth.session.userId,
        actorEmail: auth.session.profile.email,
        entityType: "crm_settings",
        entityId: key,
        action: "setting.update",
        metadata: { key, value },
      });
      return NextResponse.json({ item: row });
    }

    if (!id)
      return NextResponse.json({ error: "ID requerido." }, { status: 400 });

    const tableMap: Record<string, string> = {
      stage: "crm_pipeline_stages",
      source: "crm_lead_sources",
      activity_type: "crm_activity_types",
      product: "crm_products",
      catalog: "crm_catalog_items",
    };
    const table = tableMap[resource];
    const allowedPayload: Record<string, unknown> = {};
    for (const k of [
      "name",
      "label",
      "description",
      "color",
      "icon",
      "default_probability",
      "default_price",
      "currency",
      "sort_order",
      "active",
      "is_won",
      "is_lost",
    ]) {
      if (data[k] !== undefined) allowedPayload[k] = data[k];
    }

    const { data: row, error } = await supabase
      .from(table)
      .update(allowedPayload)
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error)
      return NextResponse.json(
        { error: "No fue posible actualizar el registro." },
        { status: 400 }
      );
    return NextResponse.json({ item: row });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const auth = await verifyCrmApiRequest(request, { requireOrgAdmin: true });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const resource = searchParams.get("resource") || "";
  const id = searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const tableMap: Record<string, string> = {
    stage: "crm_pipeline_stages",
    source: "crm_lead_sources",
    activity_type: "crm_activity_types",
    product: "crm_products",
    catalog: "crm_catalog_items",
  };
  const table = tableMap[resource];
  if (!table)
    return NextResponse.json({ error: "Recurso inválido." }, { status: 400 });

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from(table)
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId);
  if (error) {
    return NextResponse.json(
      {
        error:
          "No se puede eliminar porque está en uso; puede desactivarlo en su lugar.",
      },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true });
}
