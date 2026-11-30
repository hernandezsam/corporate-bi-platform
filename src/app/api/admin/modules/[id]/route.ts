import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import {
  extractPublicHttpsHostname,
  isAllowedDocumentUrl,
  isAllowedHtmlAppUrl,
  isSafeDocumentStoragePath,
  PDF_STORAGE_BUCKET,
} from "@/lib/security";
import {
  getActiveAllowedHostnames,
  upsertAllowedModuleHost,
} from "@/services/hosts.service";
import { createModuleSchema, updateModuleSchema } from "@/lib/validators";
import { logAdminAction } from "@/lib/audit";
import { DEFAULT_RENDER_MODE_BY_TYPE } from "@/types/modules";

async function removeStoragePdfBestEffort(path: unknown) {
  if (
    typeof path !== "string" ||
    !isSafeDocumentStoragePath(path) ||
    !isSupabaseAdminConfigured()
  ) {
    return;
  }
  try {
    const admin = createAdminSupabaseClient();
    await admin.storage.from(PDF_STORAGE_BUCKET).remove([path]);
  } catch {
    // Limpieza best-effort: no interrumpir la operación principal
  }
}

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de módulo inválido." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const [{ data: mod }, { data: assignments }] = await Promise.all([
    supabase.from("modules").select("*").eq("id", id).maybeSingle(),
    supabase.from("user_modules").select("user_id").eq("module_id", id),
  ]);

  if (!mod) {
    return NextResponse.json({ error: "Módulo no encontrado." }, { status: 404 });
  }

  const assignedUserIds = (assignments ?? []).map((a) => a.user_id);

  return NextResponse.json({
    module: {
      ...mod,
      assigned_user_ids: assignedUserIds,
      assigned_users_count: assignedUserIds.length,
    },
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de módulo inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = updateModuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: current, error: fetchErr } = await supabase
      .from("modules")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr || !current) {
      return NextResponse.json(
        { error: "Módulo no encontrado." },
        { status: 404 }
      );
    }

    const nextType = parsed.data.module_type ?? current.module_type;
    const isInternalApp = nextType === "APP" || nextType === "TOOL";
    const mergedForValidation = {
      name: parsed.data.name ?? current.name,
      slug: parsed.data.slug ?? current.slug,
      description: parsed.data.description ?? current.description,
      category_id:
        parsed.data.category_id !== undefined
          ? parsed.data.category_id
          : current.category_id,
      category: parsed.data.category ?? current.category,
      module_type: nextType,
      render_mode:
        parsed.data.render_mode ??
        (parsed.data.module_type
          ? DEFAULT_RENDER_MODE_BY_TYPE[parsed.data.module_type]
          : current.render_mode),
      source_url: isInternalApp
        ? null
        : parsed.data.source_url !== undefined
          ? parsed.data.source_url
          : current.source_url,
      icon: parsed.data.icon ?? current.icon,
      thumbnail_url:
        parsed.data.thumbnail_url !== undefined
          ? parsed.data.thumbnail_url
          : current.thumbnail_url,
      config:
        parsed.data.config !== undefined ? parsed.data.config : current.config,
      sort_order: parsed.data.sort_order ?? current.sort_order,
      active: parsed.data.active ?? current.active,
    };

    const fullCheck = createModuleSchema.safeParse(mergedForValidation);
    if (!fullCheck.success) {
      return NextResponse.json(
        {
          error:
            fullCheck.error.issues[0]?.message ||
            "La configuración resultante del módulo no es válida.",
        },
        { status: 400 }
      );
    }

    // Verificar allowlist de dominios externos (con autorización automática opcional por ADMIN)
    let authorizedHostRecord = null;
    if (nextType === "HTML" && mergedForValidation.source_url) {
      const dbHtmlHosts = await getActiveAllowedHostnames("HTML");
      if (!isAllowedHtmlAppUrl(mergedForValidation.source_url, dbHtmlHosts)) {
        const hostname = extractPublicHttpsHostname(
          mergedForValidation.source_url
        );
        if (!hostname) {
          return NextResponse.json(
            { error: "La URL HTML debe usar HTTPS y un dominio público válido." },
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
          notes: `Autorizado al actualizar módulo "${mergedForValidation.name}"`,
        });
        if (!authRes.ok) {
          return NextResponse.json({ error: authRes.error }, { status: 500 });
        }
        authorizedHostRecord = authRes.host;
      }
    } else if (
      nextType === "PDF" &&
      !isSafeDocumentStoragePath(mergedForValidation.config?.storage_path) &&
      mergedForValidation.source_url
    ) {
      const dbPdfHosts = await getActiveAllowedHostnames("PDF");
      if (!isAllowedDocumentUrl(mergedForValidation.source_url, dbPdfHosts)) {
        const hostname = extractPublicHttpsHostname(
          mergedForValidation.source_url
        );
        if (!hostname) {
          return NextResponse.json(
            { error: "La URL del PDF debe usar HTTPS y un dominio público válido." },
            { status: 400 }
          );
        }
        if (!parsed.data.auto_authorize_host) {
          return NextResponse.json(
            {
              error: `El dominio "${hostname}" aún no está autorizado para PDF. Active la autorización automática o suba el archivo PDF.`,
            },
            { status: 400 }
          );
        }
        const authRes = await upsertAllowedModuleHost({
          hostname,
          hostType: "PDF",
          actorId: auth.session.userId,
          notes: `Autorizado al actualizar documento "${mergedForValidation.name}"`,
        });
        if (!authRes.ok) {
          return NextResponse.json({ error: authRes.error }, { status: 500 });
        }
        authorizedHostRecord = authRes.host;
      }
    }

    const updatePayload: Record<string, unknown> = {};
    const fields = [
      "name",
      "slug",
      "description",
      "category_id",
      "category",
      "module_type",
      "render_mode",
      "source_url",
      "icon",
      "thumbnail_url",
      "config",
      "sort_order",
      "active",
    ] as const;

    for (const key of fields) {
      if (parsed.data[key] !== undefined) {
        updatePayload[key] =
          key === "thumbnail_url" && parsed.data[key] === ""
            ? null
            : parsed.data[key];
      }
    }

    if (parsed.data.module_type && !parsed.data.render_mode) {
      updatePayload.render_mode =
        DEFAULT_RENDER_MODE_BY_TYPE[parsed.data.module_type];
    }
    if (isInternalApp) {
      updatePayload.source_url = null;
    }

    // Permitir reasignar empresa propietaria solo en módulos no compartidos
    let orgChangedTo: string | null = null;
    if (
      !current.is_shared &&
      parsed.data.organization_id &&
      parsed.data.organization_id !== current.organization_id
    ) {
      const { data: targetOrg } = await supabase
        .from("organizations")
        .select("id")
        .eq("id", parsed.data.organization_id)
        .maybeSingle();
      if (!targetOrg) {
        return NextResponse.json(
          { error: "La empresa seleccionada no existe." },
          { status: 400 }
        );
      }
      updatePayload.organization_id = targetOrg.id;
      orgChangedTo = targetOrg.id;
    }

    const { data, error } = await supabase
      .from("modules")
      .update(updatePayload)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      const msg =
        error.code === "23505"
          ? "Ya existe otro módulo con ese slug."
          : "No fue posible actualizar el módulo.";
      return NextResponse.json(
        { error: msg },
        { status: error.code === "23505" ? 409 : 500 }
      );
    }

    if (orgChangedTo) {
      await supabase.from("organization_modules").delete().eq("module_id", id);
      await supabase.from("organization_modules").upsert(
        {
          organization_id: orgChangedTo,
          module_id: id,
          assigned_by: auth.session.userId,
        },
        { onConflict: "organization_id,module_id" }
      );
    }

    // Limpiar PDF anterior en Storage si fue reemplazado o si el módulo dejó de ser PDF
    const oldStoragePath = (current.config as Record<string, unknown> | null)
      ?.storage_path;
    const newStoragePath = (data.config as Record<string, unknown> | null)
      ?.storage_path;
    if (
      typeof oldStoragePath === "string" &&
      oldStoragePath !== newStoragePath
    ) {
      await removeStoragePdfBestEffort(oldStoragePath);
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "module.update",
      targetType: "module",
      targetId: id,
      metadata: { updated_fields: Object.keys(updatePayload) },
    });

    return NextResponse.json({
      module: data,
      authorized_host: authorizedHostRecord,
    });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de módulo inválido." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const { data: existing } = await supabase
    .from("modules")
    .select("config")
    .eq("id", id)
    .maybeSingle();

  const { error } = await supabase.from("modules").delete().eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: "No fue posible eliminar el módulo." },
      { status: 500 }
    );
  }

  const oldStoragePath = (existing?.config as Record<string, unknown> | null)
    ?.storage_path;
  await removeStoragePdfBestEffort(oldStoragePath);

  await logAdminAction({
    actorId: auth.session.userId,
    actorEmail: auth.session.profile.email,
    action: "module.delete",
    targetType: "module",
    targetId: id,
  });

  return NextResponse.json({ ok: true });
}
