import { NextResponse } from "next/server";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createModuleSchema } from "@/lib/validators";
import {
  extractPublicHttpsHostname,
  isAllowedDocumentUrl,
  isAllowedHtmlAppUrl,
  isSafeDocumentStoragePath,
  slugify,
} from "@/lib/security";
import {
  getActiveAllowedHostnames,
  upsertAllowedModuleHost,
} from "@/services/hosts.service";
import { logAdminAction } from "@/lib/audit";
import { DEFAULT_RENDER_MODE_BY_TYPE } from "@/types/modules";

export async function GET(request: Request) {
  const auth = await verifyAdminApiRequest();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const typeFilter = searchParams.get("type");
  const categoryId = searchParams.get("category_id");
  const orgIdFilter = searchParams.get("organization_id");

  const supabase = await createServerSupabaseClient();
  let modulesQuery = supabase
    .from("modules")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (typeFilter && typeFilter !== "ALL") {
    modulesQuery = modulesQuery.eq("module_type", typeFilter);
  }
  if (categoryId && categoryId !== "ALL") {
    modulesQuery = modulesQuery.eq("category_id", categoryId);
  }
  if (orgIdFilter && orgIdFilter !== "ALL") {
    if (orgIdFilter === "SHARED") {
      modulesQuery = modulesQuery.eq("is_shared", true);
    } else {
      modulesQuery = modulesQuery.eq("organization_id", orgIdFilter);
    }
  }

  const [
    { data: modules, error: mErr },
    { data: assignments, error: aErr },
    { data: orgs },
  ] = await Promise.all([
    modulesQuery,
    supabase.from("user_modules").select("module_id, user_id"),
    supabase.from("organizations").select("id, name"),
  ]);

  if (mErr || aErr) {
    return NextResponse.json(
      { error: "No fue posible obtener el catálogo de módulos." },
      { status: 500 }
    );
  }

  const orgMap = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  const map = new Map<string, string[]>();
  for (const row of assignments ?? []) {
    const list = map.get(row.module_id) ?? [];
    list.push(row.user_id);
    map.set(row.module_id, list);
  }

  const enriched = (modules ?? []).map((m) => {
    const ids = map.get(m.id) ?? [];
    return {
      ...m,
      organization_name: m.is_shared
        ? null
        : (m.organization_id ? orgMap.get(m.organization_id) ?? null : null),
      assigned_user_ids: ids,
      assigned_users_count: ids.length,
    };
  });

  return NextResponse.json({ modules: enriched });
}

export async function POST(request: Request) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createModuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Datos de módulo inválidos.",
        },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    let authorizedHostRecord = null;

    // Validar allowlist de dominios externos (env vars + tabla allowed_module_hosts)
    // y autorizar automáticamente el dominio si el ADMIN marcó auto_authorize_host
    if (parsed.data.module_type === "HTML" && parsed.data.source_url) {
      const dbHtmlHosts = await getActiveAllowedHostnames("HTML");
      if (!isAllowedHtmlAppUrl(parsed.data.source_url, dbHtmlHosts)) {
        const hostname = extractPublicHttpsHostname(parsed.data.source_url);
        if (!hostname) {
          return NextResponse.json(
            {
              error:
                "La URL HTML debe usar HTTPS y un dominio público válido.",
            },
            { status: 400 }
          );
        }
        if (!parsed.data.auto_authorize_host) {
          return NextResponse.json(
            {
              error: `El dominio "${hostname}" aún no está autorizado. Active la opción "Autorizar este dominio automáticamente" para habilitarlo.`,
            },
            { status: 400 }
          );
        }
        const authRes = await upsertAllowedModuleHost({
          hostname,
          hostType: "HTML",
          actorId: auth.session.userId,
          notes: `Autorizado al crear módulo "${parsed.data.name}"`,
        });
        if (!authRes.ok) {
          return NextResponse.json({ error: authRes.error }, { status: 500 });
        }
        authorizedHostRecord = authRes.host;
        await logAdminAction({
          actorId: auth.session.userId,
          actorEmail: auth.session.profile.email,
          action: "host.auto_authorize",
          targetType: "module",
          targetId: authRes.host.id,
          metadata: { hostname, host_type: "HTML", module_name: parsed.data.name },
        });
      }
    } else if (
      parsed.data.module_type === "PDF" &&
      !isSafeDocumentStoragePath(parsed.data.config?.storage_path) &&
      parsed.data.source_url
    ) {
      const dbPdfHosts = await getActiveAllowedHostnames("PDF");
      if (!isAllowedDocumentUrl(parsed.data.source_url, dbPdfHosts)) {
        const hostname = extractPublicHttpsHostname(parsed.data.source_url);
        if (!hostname) {
          return NextResponse.json(
            { error: "La URL del PDF debe usar HTTPS y un dominio público válido." },
            { status: 400 }
          );
        }
        if (!parsed.data.auto_authorize_host) {
          return NextResponse.json(
            {
              error: `El dominio "${hostname}" aún no está autorizado para documentos PDF. Active la autorización automática o suba el archivo PDF directamente.`,
            },
            { status: 400 }
          );
        }
        const authRes = await upsertAllowedModuleHost({
          hostname,
          hostType: "PDF",
          actorId: auth.session.userId,
          notes: `Autorizado al crear documento "${parsed.data.name}"`,
        });
        if (!authRes.ok) {
          return NextResponse.json({ error: authRes.error }, { status: 500 });
        }
        authorizedHostRecord = authRes.host;
      }
    }

    const baseSlug = parsed.data.slug || slugify(parsed.data.name) || "modulo";

    // Garantizar unicidad del slug si fue autogenerado
    let finalSlug = baseSlug;
    const { data: existingSlug } = await supabase
      .from("modules")
      .select("id")
      .eq("slug", finalSlug)
      .maybeSingle();

    if (existingSlug) {
      if (parsed.data.slug) {
        return NextResponse.json(
          { error: `El slug "${finalSlug}" ya está en uso por otro módulo.` },
          { status: 409 }
        );
      }
      finalSlug = `${baseSlug.slice(0, 72)}-${Math.floor(1000 + Math.random() * 9000)}`;
    }

    const renderMode =
      parsed.data.render_mode ||
      DEFAULT_RENDER_MODE_BY_TYPE[parsed.data.module_type];

    const isInternalApp =
      parsed.data.module_type === "APP" || parsed.data.module_type === "TOOL";

    // Resolver empresa propietaria (todos los módulos nuevos son únicos por empresa)
    let ownerOrgId = parsed.data.organization_id || null;
    let ownerOrgName = "Findex";
    if (ownerOrgId) {
      const { data: orgRow } = await supabase
        .from("organizations")
        .select("id, name")
        .eq("id", ownerOrgId)
        .maybeSingle();
      if (!orgRow) {
        return NextResponse.json(
          { error: "La empresa seleccionada para el módulo no existe." },
          { status: 400 }
        );
      }
      ownerOrgName = orgRow.name;
    } else {
      const { data: defaultOrg } = await supabase
        .from("organizations")
        .select("id, name")
        .eq("slug", "findex")
        .maybeSingle();
      ownerOrgId = defaultOrg?.id ?? null;
      ownerOrgName = defaultOrg?.name ?? "Findex";
    }

    if (!ownerOrgId) {
      return NextResponse.json(
        { error: "Debe seleccionar una empresa propietaria para el módulo." },
        { status: 400 }
      );
    }

    const payload = {
      name: parsed.data.name,
      slug: finalSlug,
      description: parsed.data.description || "",
      category_id: parsed.data.category_id || null,
      category: parsed.data.category || "General",
      module_type: parsed.data.module_type,
      render_mode: renderMode,
      source_url: isInternalApp ? null : parsed.data.source_url || null,
      icon: parsed.data.icon,
      thumbnail_url: parsed.data.thumbnail_url || null,
      config: parsed.data.config || {},
      sort_order: parsed.data.sort_order,
      active: parsed.data.active,
      is_shared: false,
      organization_id: ownerOrgId,
    };

    const { data, error } = await supabase
      .from("modules")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      const msg =
        error.code === "23505"
          ? "Ya existe un módulo con ese slug."
          : "No fue posible crear el módulo.";
      return NextResponse.json({ error: msg }, { status: error.code === "23505" ? 409 : 500 });
    }

    // Vincular automáticamente el módulo a su empresa propietaria
    await supabase.from("organization_modules").upsert(
      {
        organization_id: ownerOrgId,
        module_id: data.id,
        assigned_by: auth.session.userId,
      },
      { onConflict: "organization_id,module_id" }
    );

    const assignedUserIds = parsed.data.user_ids ?? [];
    if (assignedUserIds.length > 0) {
      const rows = assignedUserIds.map((userId) => ({
        user_id: userId,
        module_id: data.id,
        assigned_by: auth.session.userId,
      }));
      await supabase
        .from("user_modules")
        .upsert(rows, { onConflict: "user_id,module_id" });
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "module.create",
      targetType: "module",
      targetId: data.id,
      metadata: {
        name: data.name,
        slug: data.slug,
        module_type: data.module_type,
        category: data.category,
        organization_id: ownerOrgId,
        assigned_users_count: assignedUserIds.length,
      },
    });

    return NextResponse.json(
      {
        module: {
          ...data,
          organization_name: ownerOrgName,
          assigned_user_ids: assignedUserIds,
          assigned_users_count: assignedUserIds.length,
        },
        authorized_host: authorizedHostRecord,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
