import { NextResponse } from "next/server";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { organizationSchema } from "@/lib/validators";
import { slugify } from "@/lib/security";
import {
  formatChileanRut,
  isValidChileanRut,
  normalizeChileanRut,
} from "@/lib/crm/rut";
import { logAdminAction } from "@/lib/audit";

export async function GET() {
  const auth = await verifyAdminApiRequest();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const admin = createAdminSupabaseClient();
    const [{ data: orgs, error: oErr }, { data: profiles }, { data: orgMods }] =
      await Promise.all([
        admin.from("organizations").select("*").order("name", { ascending: true }),
        admin.from("profiles").select("id, organization_id"),
        admin.from("organization_modules").select("organization_id, module_id"),
      ]);

    if (oErr) {
      return NextResponse.json(
        { error: "No fue posible consultar las empresas." },
        { status: 500 }
      );
    }

    const usersByOrg = new Map<string, number>();
    for (const p of profiles ?? []) {
      usersByOrg.set(
        p.organization_id,
        (usersByOrg.get(p.organization_id) ?? 0) + 1
      );
    }

    const modsByOrg = new Map<string, string[]>();
    for (const row of orgMods ?? []) {
      const list = modsByOrg.get(row.organization_id) ?? [];
      list.push(row.module_id);
      modsByOrg.set(row.organization_id, list);
    }

    const enriched = (orgs ?? []).map((o) => {
      const moduleIds = modsByOrg.get(o.id) ?? [];
      return {
        ...o,
        users_count: usersByOrg.get(o.id) ?? 0,
        assigned_module_ids: moduleIds,
        assigned_modules_count: moduleIds.length,
      };
    });

    return NextResponse.json({ organizations: enriched });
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
    const parsed = organizationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de empresa inválidos." },
        { status: 400 }
      );
    }

    const { name, active, module_ids } = parsed.data;
    const rawRut = (parsed.data.rut || "").trim();
    if (rawRut && !isValidChileanRut(rawRut)) {
      return NextResponse.json(
        { error: "El RUT chileno ingresado no es válido." },
        { status: 400 }
      );
    }

    const slug = slugify(parsed.data.slug || name);
    if (!slug || slug.length < 2) {
      return NextResponse.json(
        { error: "No fue posible generar un slug válido para la empresa." },
        { status: 400 }
      );
    }

    const rutFormatted = rawRut ? formatChileanRut(rawRut) : null;
    const rutNormalized = rawRut ? normalizeChileanRut(rawRut) : null;

    const admin = createAdminSupabaseClient();
    const { data: org, error: createErr } = await admin
      .from("organizations")
      .insert({
        name,
        slug,
        rut: rutFormatted,
        rut_normalized: rutNormalized,
        active,
      })
      .select("*")
      .single();

    if (createErr || !org) {
      const duplicate = createErr?.code === "23505";
      return NextResponse.json(
        {
          error: duplicate
            ? "Ya existe una empresa con ese slug o RUT."
            : createErr?.message || "No fue posible crear la empresa.",
        },
        { status: duplicate ? 409 : 500 }
      );
    }

    // Asignar solo módulos compartidos (ej. Findex CRM) al crear una empresa nueva
    let assignedModuleIds: string[] = [];
    if (module_ids.length > 0) {
      const { data: validMods } = await admin
        .from("modules")
        .select("id")
        .in("id", Array.from(new Set(module_ids)))
        .eq("is_shared", true);

      assignedModuleIds = (validMods ?? []).map((m) => m.id);
      if (assignedModuleIds.length > 0) {
        const rows = assignedModuleIds.map((moduleId) => ({
          organization_id: org.id,
          module_id: moduleId,
          assigned_by: auth.session.userId,
        }));
        await admin
          .from("organization_modules")
          .upsert(rows, { onConflict: "organization_id,module_id" });
      }
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "organization.create",
      targetType: "organization",
      targetId: org.id,
      metadata: { name, slug, modules_count: assignedModuleIds.length },
    });

    return NextResponse.json(
      {
        organization: {
          ...org,
          users_count: 0,
          assigned_module_ids: assignedModuleIds,
          assigned_modules_count: assignedModuleIds.length,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error interno al crear empresa.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
