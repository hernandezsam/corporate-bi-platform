import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { organizationUpdateSchema } from "@/lib/validators";
import { slugify } from "@/lib/security";
import {
  formatChileanRut,
  isValidChileanRut,
  normalizeChileanRut,
} from "@/lib/crm/rut";
import { logAdminAction } from "@/lib/audit";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de empresa inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = organizationUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const { data: existing } = await admin
      .from("organizations")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { error: "Empresa no encontrada." },
        { status: 404 }
      );
    }

    if (existing.slug === "findex" && parsed.data.active === false) {
      return NextResponse.json(
        { error: "No se puede desactivar la organización principal Findex." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.active !== undefined) updates.active = parsed.data.active;
    if (parsed.data.slug !== undefined && existing.slug !== "findex") {
      const s = slugify(parsed.data.slug);
      if (s.length >= 2) updates.slug = s;
    }
    if (parsed.data.rut !== undefined) {
      const rawRut = (parsed.data.rut || "").trim();
      if (rawRut && !isValidChileanRut(rawRut)) {
        return NextResponse.json(
          { error: "El RUT chileno ingresado no es válido." },
          { status: 400 }
        );
      }
      updates.rut = rawRut ? formatChileanRut(rawRut) : null;
      updates.rut_normalized = rawRut ? normalizeChileanRut(rawRut) : null;
    }

    let updated = existing;
    if (Object.keys(updates).length > 0) {
      const { data: row, error: upErr } = await admin
        .from("organizations")
        .update(updates)
        .eq("id", id)
        .select("*")
        .single();

      if (upErr || !row) {
        const duplicate = upErr?.code === "23505";
        return NextResponse.json(
          {
            error: duplicate
              ? "Ya existe otra empresa con ese slug o RUT."
              : "No fue posible actualizar la empresa.",
          },
          { status: duplicate ? 409 : 500 }
        );
      }
      updated = row;
    }

    let moduleIds: string[] | undefined = undefined;
    if (parsed.data.module_ids !== undefined) {
      const requestedIds = Array.from(new Set(parsed.data.module_ids));
      // Solo se pueden habilitar a esta empresa módulos compartidos (ej. Findex CRM)
      // o módulos cuya empresa dueña sea exactamente esta organización.
      if (requestedIds.length > 0) {
        const { data: validMods } = await admin
          .from("modules")
          .select("id, is_shared, organization_id")
          .in("id", requestedIds);
        moduleIds = (validMods ?? [])
          .filter((m) => m.is_shared || m.organization_id === id)
          .map((m) => m.id);
      } else {
        moduleIds = [];
      }

      await admin
        .from("organization_modules")
        .delete()
        .eq("organization_id", id);

      if (moduleIds.length > 0) {
        const rows = moduleIds.map((moduleId) => ({
          organization_id: id,
          module_id: moduleId,
          assigned_by: auth.session.userId,
        }));
        await admin.from("organization_modules").insert(rows);
      }
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "organization.update",
      targetType: "organization",
      targetId: id,
      metadata: {
        name: updated.name,
        active: updated.active,
        modules_updated: moduleIds !== undefined,
      },
    });

    return NextResponse.json({
      organization: {
        ...updated,
        ...(moduleIds !== undefined
          ? {
              assigned_module_ids: moduleIds,
              assigned_modules_count: moduleIds.length,
            }
          : {}),
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error interno del servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  const { data: existing } = await admin
    .from("organizations")
    .select("id, slug, name")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Empresa no encontrada." }, { status: 404 });
  }

  if (existing.slug === "findex") {
    return NextResponse.json(
      { error: "La organización principal Findex no puede ser eliminada." },
      { status: 400 }
    );
  }

  const { count: usersCount } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", id);

  if ((usersCount ?? 0) > 0) {
    return NextResponse.json(
      {
        error:
          "No puede eliminar una empresa que aún tiene usuarios asociados. Suspéndala o reasigne sus usuarios primero.",
      },
      { status: 409 }
    );
  }

  const { error } = await admin.from("organizations").delete().eq("id", id);
  if (error) {
    return NextResponse.json(
      { error: "No fue posible eliminar la empresa." },
      { status: 500 }
    );
  }

  await logAdminAction({
    actorId: auth.session.userId,
    actorEmail: auth.session.profile.email,
    action: "organization.delete",
    targetType: "organization",
    targetId: id,
    metadata: { name: existing.name },
  });

  return NextResponse.json({ ok: true });
}
