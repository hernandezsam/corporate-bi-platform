import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createTrabajadorSchema = z.object({
  action: z.literal("create_trabajador"),
  nombre: z.string().trim().min(2, "Nombre del trabajador obligatorio.").max(140),
  rut: z.string().trim().max(24).optional().default(""),
  cargo: z.string().trim().max(100).optional().default("Especialista"),
  planta: z.string().trim().max(100).optional().default("Sede Principal"),
});

const updateTrabajadorSchema = z.object({
  action: z.literal("update_trabajador"),
  id: z.string().uuid(),
  nombre: z.string().trim().min(2).max(140).optional(),
  rut: z.string().trim().max(24).optional(),
  cargo: z.string().trim().max(100).optional(),
  planta: z.string().trim().max(100).optional(),
  activo: z.boolean().optional(),
});

const createHhSchema = z.object({
  action: z.literal("create_hh"),
  fecha: z.string().trim().optional(),
  proyecto_id: z.string().uuid("Seleccione un proyecto."),
  trabajador_id: z.string().uuid().nullable().optional(),
  trabajador_nombre: z.string().trim().max(140).optional().default(""),
  horas_normales: z.coerce.number().min(0).max(24),
  horas_extras: z.coerce.number().min(0).max(24).optional().default(0),
  actividad: z.string().trim().max(200).optional().default(""),
  observaciones: z.string().trim().max(600).optional().default(""),
});

const gridCellSchema = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  proyecto_id: z.string().uuid(),
  trabajador_id: z.string().uuid().nullable().optional(),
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
  createTrabajadorSchema,
  updateTrabajadorSchema,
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

    async function findTrabajadorIdByName(
      nombre: string
    ): Promise<string | null> {
      const target = nombre.trim().toLowerCase();
      if (!target) return null;
      const { data: workers } = await supabase
        .from("frp_trabajadores")
        .select("id, nombre")
        .eq("organization_id", orgId);
      const match = (workers ?? []).find(
        (w) => String(w.nombre).trim().toLowerCase() === target
      );
      return match ? String(match.id) : null;
    }

    if (d.action === "create_trabajador") {
      if (!canManageTeam) {
        return NextResponse.json(
          { error: "Solo administradores pueden agregar integrantes al equipo." },
          { status: 403 }
        );
      }
      const { data, error } = await supabase
        .from("frp_trabajadores")
        .insert({
          organization_id: orgId,
          nombre: d.nombre,
          rut: d.rut,
          cargo: d.cargo,
          planta: d.planta,
        })
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ trabajador: data }, { status: 201 });
    }

    if (d.action === "update_trabajador") {
      if (!canManageTeam) {
        return NextResponse.json(
          { error: "Solo administradores pueden editar integrantes del equipo." },
          { status: 403 }
        );
      }
      const { id, action: _a, ...rest } = d;
      void _a;
      const { data, error } = await supabase
        .from("frp_trabajadores")
        .update(rest)
        .eq("id", id)
        .eq("organization_id", orgId)
        .select("*")
        .single();
      if (error || !data) {
        return NextResponse.json(
          { error: error?.message || "Trabajador no encontrado." },
          { status: 400 }
        );
      }
      return NextResponse.json({ trabajador: data });
    }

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

    if (d.action === "save_grid") {
      // Para usuarios estándar (USER), se restringe estrictamente al usuario activo.
      const activeTrabajadorId = await findTrabajadorIdByName(activeUserName);
      const targetWorkerNames = canManageTeam
        ? d.trabajador_nombres
        : [activeUserName];

      // Reemplaza únicamente los registros del rango [desde, hasta] para los trabajadores
      // y proyectos visibles en la grilla (nunca borra HH de otros proyectos o proyectos cerrados).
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

      const scopedCells = canManageTeam
        ? d.cells
        : d.cells
            .filter(
              (c) =>
                c.trabajador_nombre.trim().toLowerCase() ===
                activeUserName.toLowerCase()
            )
            .map((c) => ({
              ...c,
              trabajador_nombre: activeUserName,
              trabajador_id: activeTrabajadorId,
            }));

      const nonEmpty = scopedCells.filter(
        (c) => c.horas_normales > 0 || c.horas_extras > 0
      );

      if (nonEmpty.length > 0) {
        const rows = nonEmpty.map((c) => {
          const isActive =
            c.trabajador_nombre.trim().toLowerCase() ===
            activeUserName.toLowerCase();
          return {
            organization_id: orgId,
            fecha: c.fecha,
            proyecto_id: c.proyecto_id,
            trabajador_id:
              c.trabajador_id || (isActive ? activeTrabajadorId : null),
            trabajador_nombre: isActive ? activeUserName : c.trabajador_nombre,
            horas_normales: c.horas_normales,
            horas_extras: c.horas_extras,
            actividad: "Carga en grilla HH",
            observaciones: "",
            created_by: auth.session.userId,
          };
        });

        const { error: insErr } = await supabase
          .from("frp_hh_diarias")
          .insert(rows);

        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 400 });
        }
      }

      return NextResponse.json({ ok: true, saved_cells: nonEmpty.length });
    }

    const resolvedNombre = canManageTeam
      ? d.trabajador_nombre.trim() || activeUserName
      : activeUserName;
    const resolvedTrabajadorId = canManageTeam
      ? d.trabajador_id || (await findTrabajadorIdByName(resolvedNombre))
      : await findTrabajadorIdByName(activeUserName);

    const { data, error } = await supabase
      .from("frp_hh_diarias")
      .insert({
        organization_id: orgId,
        fecha: d.fecha || new Date().toISOString().slice(0, 10),
        proyecto_id: d.proyecto_id,
        trabajador_id: resolvedTrabajadorId,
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
