import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import { cloneModuleSchema } from "@/lib/validators";
import {
  isSafeDocumentStoragePath,
  PDF_STORAGE_BUCKET,
  slugify,
} from "@/lib/security";
import { logAdminAction } from "@/lib/audit";
import type { ModuleConfig } from "@/types/modules";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Clona un módulo único de una empresa hacia otra empresa destino (solo ADMIN).
 * - Findex CRM (is_shared = true) no se clona; se habilita por empresa en /admin/empresas.
 * - Si el módulo es un PDF almacenado en Storage, realiza copia física independiente
 *   en corporate-documents para que ambos módulos sean 100% independientes.
 */
export async function POST(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { error: "ID de módulo inválido." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const parsed = cloneModuleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const [{ data: source }, { data: targetOrg }] = await Promise.all([
      supabase.from("modules").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("organizations")
        .select("id, name, slug, active")
        .eq("id", parsed.data.target_organization_id)
        .maybeSingle(),
    ]);

    if (!source) {
      return NextResponse.json(
        { error: "Módulo origen no encontrado." },
        { status: 404 }
      );
    }

    if (source.is_shared || source.slug === "crm") {
      return NextResponse.json(
        {
          error:
            "Findex CRM es un módulo compartido multi-empresa; habilítelo directamente en Administración → Empresas en lugar de duplicarlo.",
        },
        { status: 400 }
      );
    }

    if (!targetOrg) {
      return NextResponse.json(
        { error: "Empresa destino no encontrada." },
        { status: 404 }
      );
    }

    if (source.organization_id === targetOrg.id) {
      return NextResponse.json(
        {
          error: `Este módulo ya pertenece a la empresa "${targetOrg.name}". Seleccione una empresa destino diferente.`,
        },
        { status: 400 }
      );
    }

    // Generar slug único para la copia en la empresa destino
    const baseName = (parsed.data.name || source.name).trim();
    const candidateBase = slugify(`${baseName}-${targetOrg.slug}`).slice(0, 72) || "modulo";
    let finalSlug = candidateBase;

    const { data: slugExists } = await supabase
      .from("modules")
      .select("id")
      .eq("slug", finalSlug)
      .maybeSingle();

    if (slugExists) {
      finalSlug = `${candidateBase.slice(0, 66)}-${Math.floor(1000 + Math.random() * 9000)}`;
    }

    // Copiar archivo PDF físico en Storage si el módulo origen tiene un PDF subido
    const nextConfig: ModuleConfig = {
      ...((source.config as ModuleConfig) ?? {}),
    };
    let copiedStoragePath: string | null = null;

    if (
      source.module_type === "PDF" &&
      isSafeDocumentStoragePath(nextConfig.storage_path) &&
      isSupabaseAdminConfigured()
    ) {
      const admin = createAdminSupabaseClient();
      const now = new Date();
      const safeFileSlug =
        slugify(
          (nextConfig.file_name || baseName).replace(/\.pdf$/i, "")
        ).slice(0, 50) || "documento";
      const targetPath = `documents/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}-${safeFileSlug}.pdf`;

      const { error: copyErr } = await admin.storage
        .from(PDF_STORAGE_BUCKET)
        .copy(nextConfig.storage_path!, targetPath);

      if (copyErr) {
        return NextResponse.json(
          { error: "No fue posible copiar el archivo PDF en Storage." },
          { status: 500 }
        );
      }
      copiedStoragePath = targetPath;
      nextConfig.storage_path = targetPath;
    }

    const { data: cloned, error: insertErr } = await supabase
      .from("modules")
      .insert({
        name: baseName,
        slug: finalSlug,
        description: source.description || "",
        category_id: source.category_id,
        category: source.category || "General",
        module_type: source.module_type,
        render_mode: source.render_mode,
        source_url: source.source_url,
        icon: source.icon,
        thumbnail_url: source.thumbnail_url,
        config: nextConfig,
        sort_order: source.sort_order,
        active: parsed.data.active ?? source.active,
        is_shared: false,
        organization_id: targetOrg.id,
      })
      .select("*")
      .single();

    if (insertErr || !cloned) {
      if (copiedStoragePath && isSupabaseAdminConfigured()) {
        const admin = createAdminSupabaseClient();
        await admin.storage.from(PDF_STORAGE_BUCKET).remove([copiedStoragePath]);
      }
      return NextResponse.json(
        { error: "No fue posible crear la copia del módulo." },
        { status: 500 }
      );
    }

    // Asignar automáticamente la copia a la empresa destino
    await supabase.from("organization_modules").upsert(
      {
        organization_id: targetOrg.id,
        module_id: cloned.id,
        assigned_by: auth.session.userId,
      },
      { onConflict: "organization_id,module_id" }
    );

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "module.clone",
      targetType: "module",
      targetId: cloned.id,
      metadata: {
        source_module_id: source.id,
        source_org_id: source.organization_id,
        target_org_id: targetOrg.id,
        target_org_name: targetOrg.name,
        slug: cloned.slug,
      },
    });

    return NextResponse.json(
      {
        module: {
          ...cloned,
          organization_name: targetOrg.name,
          assigned_user_ids: [],
          assigned_users_count: 0,
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
