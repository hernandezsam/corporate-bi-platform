import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { updateUserSchema } from "@/lib/validators";
import { logAdminAction } from "@/lib/audit";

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
    return NextResponse.json({ error: "ID de usuario inválido." }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  const [{ data: profile }, { data: assignments }] = await Promise.all([
    admin.from("profiles").select("*").eq("id", id).maybeSingle(),
    admin.from("user_reports").select("report_id").eq("user_id", id),
  ]);

  if (!profile) {
    return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
  }

  return NextResponse.json({
    user: {
      ...profile,
      assigned_report_ids: (assignments ?? []).map((a) => a.report_id),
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
    return NextResponse.json({ error: "ID de usuario inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = updateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const { full_name, role, organization_id, active, password } = parsed.data;

    // Protección: un administrador no puede desactivarse ni quitarse su propio rol ADMIN
    if (id === auth.session.userId) {
      if (active === false) {
        return NextResponse.json(
          { error: "No puede desactivar su propia cuenta de administrador." },
          { status: 400 }
        );
      }
      if (role && role !== "ADMIN") {
        return NextResponse.json(
          { error: "No puede revocar su propio rol de administrador." },
          { status: 400 }
        );
      }
    }

    const admin = createAdminSupabaseClient();
    const profileUpdates: Record<string, unknown> = {};
    if (full_name !== undefined) profileUpdates.full_name = full_name;
    if (role !== undefined) profileUpdates.role = role;
    if (organization_id !== undefined) {
      const { data: org } = await admin
        .from("organizations")
        .select("id")
        .eq("id", organization_id)
        .maybeSingle();
      if (!org) {
        return NextResponse.json(
          { error: "La empresa seleccionada no existe." },
          { status: 400 }
        );
      }
      profileUpdates.organization_id = organization_id;
    }
    if (active !== undefined) profileUpdates.active = active;

    if (Object.keys(profileUpdates).length > 0) {
      const { error: updateErr } = await admin
        .from("profiles")
        .update(profileUpdates)
        .eq("id", id);

      if (updateErr) {
        const isRoleConstraint =
          updateErr.message?.includes("profiles_role_check") &&
          role === "ORG_ADMIN";
        return NextResponse.json(
          {
            error: isRoleConstraint
              ? "Ejecute primero el script SQL 20261129_multitenant_constraints_and_seed_up.sql en Supabase para habilitar el rol ORG_ADMIN."
              : "No fue posible actualizar el perfil.",
          },
          { status: isRoleConstraint ? 400 : 500 }
        );
      }

      // Si se cambia de empresa a un usuario no-ADMIN, limpiar asignaciones individuales
      // de módulos que pertenezcan exclusivamente a otras empresas.
      if (organization_id !== undefined && role !== "ADMIN") {
        const [{ data: otherOrgMods }, { data: ownOrgMods }] = await Promise.all([
          admin
            .from("organization_modules")
            .select("module_id")
            .neq("organization_id", organization_id),
          admin
            .from("organization_modules")
            .select("module_id")
            .eq("organization_id", organization_id),
        ]);
        const ownSet = new Set((ownOrgMods ?? []).map((r) => r.module_id));
        const forbiddenModIds = Array.from(
          new Set(
            (otherOrgMods ?? [])
              .map((r) => r.module_id)
              .filter((mid) => !ownSet.has(mid))
          )
        );
        if (forbiddenModIds.length > 0) {
          await admin
            .from("user_modules")
            .delete()
            .eq("user_id", id)
            .in("module_id", forbiddenModIds);
        }
      }
    }

    // Sincronizar cambios con Supabase Auth (estado ban, metadata o contraseña)
    const authUpdates: Record<string, unknown> = {};
    if (full_name !== undefined) {
      authUpdates.user_metadata = { full_name };
    }
    if (active !== undefined) {
      authUpdates.ban_duration = active ? "none" : "876000h";
    }
    if (password && password.length >= 8) {
      authUpdates.password = password;
    }

    if (Object.keys(authUpdates).length > 0) {
      const { error: authErr } = await admin.auth.admin.updateUserById(
        id,
        authUpdates
      );
      if (authErr) {
        return NextResponse.json(
          { error: "Error al sincronizar cambios con Supabase Auth." },
          { status: 500 }
        );
      }
    }

    const { data: updated } = await admin
      .from("profiles")
      .select("*")
      .eq("id", id)
      .single();

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "user.update",
      targetType: "user",
      targetId: id,
      metadata: {
        role,
        active,
        password_changed: Boolean(password && password.length >= 8),
      },
    });

    return NextResponse.json({ user: updated });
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
    return NextResponse.json({ error: "ID de usuario inválido." }, { status: 400 });
  }

  if (id === auth.session.userId) {
    return NextResponse.json(
      { error: "No puede eliminar su propia cuenta de administrador." },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminSupabaseClient();
    // Eliminar en Supabase Auth dispara ON DELETE CASCADE en profiles y user_reports
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) {
      return NextResponse.json(
        { error: "No fue posible eliminar el usuario." },
        { status: 500 }
      );
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "user.delete",
      targetType: "user",
      targetId: id,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error interno al eliminar usuario.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
