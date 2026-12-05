import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const createHhSchema = z.object({
  action: z.literal("create_hh"),
  fecha: z.string().trim().optional(),
  proyecto_id: z.string().uuid("Seleccione un proyecto."),
  trabajador_nombre: z.string().trim().max(140).optional().default(""),
  horas_normales: z.coerce.number().min(0).max(24),
  horas_extras: z.coerce.number().min(0).max(24).optional().default(0),
  actividad: z.string().trim().max(200).optional().default(""),
  observaciones: z.string().trim().max(600).optional().default(""),
});

const gridCellSchema = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  proyecto_id: z.string().uuid(),
  trabajador_nombre: z.string().trim().min(1).max(140),
  horas_normales: z.coerce.number().min(0).max(24),
  horas_extras: z.coerce.number().min(0).max(24),
});

const saveGridSchema = z.object({
  action: z.literal("save_grid"),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  trabajador_nombres: z.array(z.string().trim().min(1)).min(1),
  proyecto_ids: z.array(z.string().uuid()).min(1).optional(),
  cells: z.array(gridCellSchema).max(5000),
});

const savePatronSchema = z.object({
  action: z.literal("save_patron"),
  lunes: z.coerce.number().min(0).max(24),
  martes: z.coerce.number().min(0).max(24),
  miercoles: z.coerce.number().min(0).max(24),
  jueves: z.coerce.number().min(0).max(24),
  viernes: z.coerce.number().min(0).max(24),
  sabado: z.coerce.number().min(0).max(24),
  domingo: z.coerce.number().min(0).max(24),
});

const payloadSchema = z.discriminatedUnion("action", [
  createHhSchema,
  saveGridSchema,
  savePatronSchema,
]);

export async function POST(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const orgId = auth.session.organizationId;
    const canManageTeam =
      auth.session.isAdmin || auth.session.profile.role === "ORG_ADMIN";
    const activeUserName =
      auth.session.profile.full_name.trim() || auth.session.profile.email;
    const d = parsed.data;

    if (d.action === "save_patron") {
      if (!canManageTeam) {
        return NextResponse.json(
          { error: "Solo administradores pueden modificar el patrón semanal." },
          { status: 403 }
        );
      }
      const { action: _a, ...days } = d;
      void _a;
      const { data, error } = await supabase
        .from("frp_hh_patron")
        .upsert(
          {
            organization_id: orgId,
            ...days,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id" }
        )
        .select("*")
        .single();
      if (error || !data) {
        return NextResponse.json(
          { error: error?.message || "No se pudo guardar el patrón." },
          { status: 400 }
        );
      }
      return NextResponse.json({ patron: data });
    }

    // Construye mapa de nombres válidos provenientes exclusivamente de usuarios autenticados activos de la intranet
    const allowedUsersByLower = new Map<string, string>();
    allowedUsersByLower.set(activeUserName.toLowerCase(), activeUserName);

    if (canManageTeam) {
      try {
        const adminClient = createAdminSupabaseClient();
        const { data: orgUsers } = await adminClient
          .from("profiles")
          .select("full_name, email")
          .eq("organization_id", orgId)
          .eq("active", true);
        for (const u of orgUsers ?? []) {
          const canonical =
            String(u.full_name ?? "").trim() || String(u.email ?? "").trim();
          if (canonical) {
            allowedUsersByLower.set(canonical.toLowerCase(), canonical);
          }
        }
      } catch {
        // Fallback al usuario activo
      }
    }

    if (d.action === "save_grid") {
      const targetWorkerNames = canManageTeam
        ? Array.from(
            new Set(
              d.trabajador_nombres
                .map((n) => allowedUsersByLower.get(n.trim().toLowerCase()))
                .filter((n): n is string => Boolean(n))
            )
          )
        : [activeUserName];

      if (targetWorkerNames.length === 0) {
        return NextResponse.json(
          {
            error:
              "Las HH solo pueden registrarse para usuarios autenticados activos de la intranet.",
          },
          { status: 400 }
        );
      }

      const targetSet = new Set(targetWorkerNames.map((n) => n.toLowerCase()));

      // Reemplaza únicamente los registros del rango [desde, hasta] para los usuarios
      // autenticados y proyectos visibles en la grilla.
      let delQuery = supabase
        .from("frp_hh_diarias")
        .delete()
        .eq("organization_id", orgId)
        .gte("fecha", d.desde)
        .lte("fecha", d.hasta)
        .in("trabajador_nombre", targetWorkerNames);

      if (d.proyecto_ids && d.proyecto_ids.length > 0) {
        delQuery = delQuery.in("proyecto_id", d.proyecto_ids);
      }

      const { error: delErr } = await delQuery;
      if (delErr) {
        return NextResponse.json({ error: delErr.message }, { status: 400 });
      }

      const validCells = d.cells
        .filter((c) => c.horas_normales > 0 || c.horas_extras > 0)
        .map((c) => {
          const canonical = allowedUsersByLower.get(
            c.trabajador_nombre.trim().toLowerCase()
          );
          if (!canonical || !targetSet.has(canonical.toLowerCase())) {
            return null;
          }
          return {
            organization_id: orgId,
            fecha: c.fecha,
            proyecto_id: c.proyecto_id,
            trabajador_id: null,
            trabajador_nombre: canonical,
            horas_normales: c.horas_normales,
            horas_extras: c.horas_extras,
            actividad: "Carga en grilla HH",
            observaciones: "",
            created_by: auth.session.userId,
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null);

      if (validCells.length > 0) {
        const { error: insErr } = await supabase
          .from("frp_hh_diarias")
          .insert(validCells);

        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 400 });
        }
      }

      return NextResponse.json({ ok: true, saved_cells: validCells.length });
    }

    const requestedName = d.trabajador_nombre.trim() || activeUserName;
    const resolvedNombre = canManageTeam
      ? allowedUsersByLower.get(requestedName.toLowerCase())
      : activeUserName;

    if (!resolvedNombre) {
      return NextResponse.json(
        {
          error:
            "Las HH solo pueden registrarse para usuarios autenticados activos de la intranet.",
        },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("frp_hh_diarias")
      .insert({
        organization_id: orgId,
        fecha: d.fecha || new Date().toISOString().slice(0, 10),
        proyecto_id: d.proyecto_id,
        trabajador_id: null,
        trabajador_nombre: resolvedNombre,
        horas_normales: d.horas_normales,
        horas_extras: d.horas_extras,
        actividad: d.actividad,
        observaciones: d.observaciones,
        created_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ hh: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Error al procesar HH diarias." },
      { status: 500 }
    );
  }
}
