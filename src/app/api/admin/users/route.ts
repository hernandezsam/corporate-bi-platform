import { NextResponse } from "next/server";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createUserSchema } from "@/lib/validators";
import { logAdminAction } from "@/lib/audit";

export async function GET() {
  const auth = await verifyAdminApiRequest();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const admin = createAdminSupabaseClient();
    const [
      { data: profiles, error: pErr },
      { data: assignments, error: aErr },
      { data: orgs },
    ] = await Promise.all([
      admin.from("profiles").select("*").order("created_at", { ascending: false }),
      admin.from("user_modules").select("user_id, module_id"),
      admin.from("organizations").select("id, name"),
    ]);

    if (pErr || aErr) {
      return NextResponse.json(
        { error: "No fue posible consultar los usuarios." },
        { status: 500 }
      );
    }

    const orgMap = new Map((orgs ?? []).map((o) => [o.id, o.name]));
    const map = new Map<string, string[]>();
    for (const row of assignments ?? []) {
      const list = map.get(row.user_id) ?? [];
      list.push(row.module_id);
      map.set(row.user_id, list);
    }

    const enriched = (profiles ?? []).map((p) => {
      const ids = map.get(p.id) ?? [];
      return {
        ...p,
        organization_name: orgMap.get(p.organization_id) ?? "Findex",
        assigned_module_ids: ids,
        assigned_modules_count: ids.length,
        assigned_report_ids: ids,
        assigned_reports_count: ids.length,
      };
    });

    return NextResponse.json({ users: enriched });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error interno del servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const {
      full_name,
      email,
      password,
      role,
      organization_id,
      active,
      report_ids,
      module_ids,
    } = parsed.data;
    const initialModuleIds =
      module_ids && module_ids.length > 0 ? module_ids : report_ids;
    const admin = createAdminSupabaseClient();

    // Resolver organización destino (default: Findex)
    let resolvedOrgId = organization_id;
    let resolvedOrgName = "Findex";
    if (resolvedOrgId) {
      const { data: org } = await admin
        .from("organizations")
        .select("id, name")
        .eq("id", resolvedOrgId)
        .maybeSingle();
      if (!org) {
        return NextResponse.json(
          { error: "La empresa seleccionada no existe." },
          { status: 400 }
        );
      }
      resolvedOrgName = org.name;
    } else {
      const { data: defaultOrg } = await admin
        .from("organizations")
        .select("id, name")
        .eq("slug", "findex")
        .maybeSingle();
      resolvedOrgId = defaultOrg?.id;
      resolvedOrgName = defaultOrg?.name ?? "Findex";
    }

    // 1. Crear usuario en Supabase Auth mediante API administrativa segura
    const { data: created, error: createError } =
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name },
        ban_duration: active ? "none" : "876000h",
      });

    if (createError || !created.user) {
      const msg = createError?.message?.toLowerCase().includes("already")
        ? "Ya existe un usuario registrado con ese correo electrónico."
        : createError?.message || "No fue posible crear el usuario en Auth.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const userId = created.user.id;

    // 2. Actualizar/asegurar registro en public.profiles con rol, empresa y estado reales
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .upsert(
        {
          id: userId,
          full_name,
          email: email.toLowerCase(),
          role,
          organization_id: resolvedOrgId,
          active,
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();

    if (profileError) {
      // Rollback del usuario en Auth si falla la tabla profiles
      await admin.auth.admin.deleteUser(userId);
      const isRoleConstraint =
        profileError.message?.includes("profiles_role_check") &&
        role === "ORG_ADMIN";
      return NextResponse.json(
        {
          error: isRoleConstraint
            ? "Ejecute primero el script SQL 20261129_multitenant_constraints_and_seed_up.sql en Supabase para habilitar el rol ORG_ADMIN."
            : "No fue posible registrar el perfil del usuario.",
        },
        { status: isRoleConstraint ? 400 : 500 }
      );
    }

    // 3. Asignar módulos iniciales si se seleccionaron
    if (initialModuleIds.length > 0) {
      const rows = initialModuleIds.map((moduleId) => ({
        user_id: userId,
        module_id: moduleId,
        assigned_by: auth.session.userId,
      }));
      await admin
        .from("user_modules")
        .upsert(rows, { onConflict: "user_id,module_id" });
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "user.create",
      targetType: "user",
      targetId: userId,
      metadata: {
        email,
        role,
        organization_id: resolvedOrgId,
        active,
        modules_count: initialModuleIds.length,
      },
    });

    return NextResponse.json(
      {
        user: {
          ...profile,
          organization_name: resolvedOrgName,
          assigned_module_ids: initialModuleIds,
          assigned_modules_count: initialModuleIds.length,
          assigned_report_ids: initialModuleIds,
          assigned_reports_count: initialModuleIds.length,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error interno al crear el usuario.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
