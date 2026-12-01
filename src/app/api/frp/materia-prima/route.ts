import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const INDUSTRY_TEMPLATES: Record<
  "construccion" | "manufactura" | "servicios" | "frp",
  {
    codigo: string;
    descripcion: string;
    unidad: string;
    categoria: "FIBRAS" | "RESINAS" | "PEROXIDOS" | "ACEROS" | "MADERAS" | "OTROS";
    rubro: string;
    stock_minimo: number;
  }[]
> = {
  construccion: [
    { codigo: "MAT-01", descripcion: "Cemento Portland (saco 25 Kg)", unidad: "Unid", categoria: "OTROS", rubro: "Materiales", stock_minimo: 40 },
    { codigo: "MAT-02", descripcion: "Acero estructural A630-420H", unidad: "Kg", categoria: "ACEROS", rubro: "Aceros", stock_minimo: 500 },
    { codigo: "MAT-03", descripcion: "Madera pino impregnado 2x4", unidad: "Unid", categoria: "MADERAS", rubro: "Maderas", stock_minimo: 60 },
    { codigo: "MAT-04", descripcion: "Áridos / Gravilla lavada", unidad: "m3", categoria: "OTROS", rubro: "Materiales", stock_minimo: 10 },
    { codigo: "MAT-05", descripcion: "Pernos y fijaciones estructurales", unidad: "Caja", categoria: "ACEROS", rubro: "Insumos", stock_minimo: 15 },
    { codigo: "EQP-01", descripcion: "EPP y consumibles de obra", unidad: "Kit", categoria: "OTROS", rubro: "Consumibles", stock_minimo: 20 },
  ],
  manufactura: [
    { codigo: "INS-01", descripcion: "Plancha acero carbono 4mm", unidad: "Unid", categoria: "ACEROS", rubro: "Materiales", stock_minimo: 25 },
    { codigo: "INS-02", descripcion: "Soldadura MIG / Electrodos", unidad: "Kg", categoria: "OTROS", rubro: "Consumibles", stock_minimo: 40 },
    { codigo: "INS-03", descripcion: "Pintura anticorrosiva industrial", unidad: "L", categoria: "OTROS", rubro: "Insumos", stock_minimo: 50 },
    { codigo: "REP-01", descripcion: "Rodamientos y sellos estándar", unidad: "Unid", categoria: "OTROS", rubro: "Repuestos", stock_minimo: 10 },
    { codigo: "HER-01", descripcion: "Discos de corte y desbaste", unidad: "Unid", categoria: "OTROS", rubro: "Herramientas", stock_minimo: 30 },
  ],
  servicios: [
    { codigo: "SRV-01", descripcion: "Licencia software / nube", unidad: "Lic", categoria: "OTROS", rubro: "Servicios", stock_minimo: 0 },
    { codigo: "SRV-02", descripcion: "Equipamiento de terreno / hardware", unidad: "Unid", categoria: "OTROS", rubro: "Equipos", stock_minimo: 2 },
    { codigo: "SRV-03", descripcion: "Insumos operativos / papelería", unidad: "Kit", categoria: "OTROS", rubro: "Consumibles", stock_minimo: 5 },
    { codigo: "SRV-04", descripcion: "Subcontrato especializado", unidad: "Gl", categoria: "OTROS", rubro: "Servicios", stock_minimo: 0 },
  ],
  frp: [
    { codigo: "MP-01", descripcion: "Velo F Tipo C 30 Gr2", unidad: "Kg", categoria: "FIBRAS", rubro: "Fibras", stock_minimo: 50 },
    { codigo: "MP-03", descripcion: "Tela 800 Biaxial", unidad: "Kg", categoria: "FIBRAS", rubro: "Fibras", stock_minimo: 200 },
    { codigo: "MP-04", descripcion: "Tela 600j HS 56KG", unidad: "Kg", categoria: "FIBRAS", rubro: "Fibras", stock_minimo: 150 },
    { codigo: "MP-07", descripcion: "Roving 2200 TEX", unidad: "Kg", categoria: "FIBRAS", rubro: "Fibras", stock_minimo: 250 },
    { codigo: "MP-09", descripcion: "Resina Viniléster", unidad: "Kg", categoria: "RESINAS", rubro: "Resinas", stock_minimo: 400 },
    { codigo: "MP-10", descripcion: "Resina Isoftálica", unidad: "Kg", categoria: "RESINAS", rubro: "Resinas", stock_minimo: 600 },
    { codigo: "MP-12", descripcion: "Peróxido M-50", unidad: "Kg", categoria: "PEROXIDOS", rubro: "Peróxidos", stock_minimo: 30 },
    { codigo: "MP-18", descripcion: "Gelcoat Isoftálico", unidad: "Kg", categoria: "RESINAS", rubro: "Resinas", stock_minimo: 50 },
  ],
};

function mapRubroToLegacyCategoria(
  rubro: string
): "FIBRAS" | "RESINAS" | "PEROXIDOS" | "ACEROS" | "MADERAS" | "OTROS" {
  const r = rubro.trim().toLowerCase();
  if (r.includes("fibra")) return "FIBRAS";
  if (r.includes("resina")) return "RESINAS";
  if (r.includes("perox") || r.includes("peróx")) return "PEROXIDOS";
  if (r.includes("acero") || r.includes("metal")) return "ACEROS";
  if (r.includes("madera")) return "MADERAS";
  return "OTROS";
}

const insumoSchema = z.object({
  action: z.literal("create_insumo"),
  codigo: z.string().trim().max(30).optional().default(""),
  descripcion: z.string().trim().min(2, "Descripción obligatoria.").max(180),
  unidad: z.string().trim().min(1).max(20).optional().default("Unid"),
  rubro: z.string().trim().min(1).max(60).optional().default("Materiales"),
  categoria: z
    .enum(["FIBRAS", "RESINAS", "PEROXIDOS", "ACEROS", "MADERAS", "OTROS"])
    .optional(),
  stock_actual: z.coerce.number().optional().default(0),
  stock_minimo: z.coerce.number().min(0).optional().default(0),
});

const updateInsumoSchema = z.object({
  action: z.literal("update_insumo"),
  id: z.string().uuid(),
  codigo: z.string().trim().max(30).optional(),
  descripcion: z.string().trim().min(2).max(180).optional(),
  unidad: z.string().trim().min(1).max(20).optional(),
  rubro: z.string().trim().min(1).max(60).optional(),
  stock_actual: z.coerce.number().optional(),
  stock_minimo: z.coerce.number().min(0).optional(),
});

const seedTemplateSchema = z.object({
  action: z.literal("seed_template"),
  template: z.enum(["construccion", "manufactura", "servicios", "frp"]),
});

const upsertPresupuestoSchema = z.object({
  action: z.literal("upsert_presupuesto"),
  proyecto_id: z.string().uuid(),
  insumo_id: z.string().uuid(),
  cantidad_presupuestada: z.coerce.number().min(0),
  unidad: z.string().trim().min(1).max(20).optional().default("Unid"),
  notas: z.string().trim().max(500).optional().default(""),
});

const upsertProyeccionSchema = z.object({
  action: z.literal("upsert_proyeccion"),
  proyecto_id: z.string().uuid(),
  insumo_id: z.string().uuid(),
  semana: z.string().trim().min(2).max(30),
  cantidad: z.coerce.number().min(0),
  nota: z.string().trim().max(400).optional().default(""),
});

const deletePresupuestoSchema = z.object({
  action: z.literal("delete_presupuesto"),
  id: z.string().uuid(),
});

const deleteInsumoSchema = z.object({
  action: z.literal("delete_insumo"),
  id: z.string().uuid(),
});

const payloadSchema = z.discriminatedUnion("action", [
  insumoSchema,
  updateInsumoSchema,
  seedTemplateSchema,
  upsertPresupuestoSchema,
  upsertProyeccionSchema,
  deletePresupuestoSchema,
  deleteInsumoSchema,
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
    const data = parsed.data;

    if (data.action === "seed_template") {
      const items = INDUSTRY_TEMPLATES[data.template];
      const { data: existing } = await supabase
        .from("frp_insumos")
        .select("descripcion")
        .eq("organization_id", orgId);
      const existingNames = new Set(
        (existing ?? []).map((e) => (e.descripcion as string).toLowerCase())
      );

      const toInsert = items
        .filter((it) => !existingNames.has(it.descripcion.toLowerCase()))
        .map((it) => ({
          organization_id: orgId,
          codigo: it.codigo,
          descripcion: it.descripcion,
          unidad: it.unidad,
          categoria: it.categoria,
          rubro: it.rubro,
          stock_actual: 0,
          stock_minimo: it.stock_minimo,
        }));

      if (toInsert.length > 0) {
        const { error } = await supabase.from("frp_insumos").insert(toInsert);
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
      }
      return NextResponse.json({ inserted: toInsert.length }, { status: 201 });
    }

    if (data.action === "create_insumo") {
      const rubro = data.rubro || "Materiales";
      const categoria = data.categoria ?? mapRubroToLegacyCategoria(rubro);
      const { data: row, error } = await supabase
        .from("frp_insumos")
        .insert({
          organization_id: orgId,
          codigo: data.codigo.toUpperCase(),
          descripcion: data.descripcion,
          unidad: data.unidad,
          categoria,
          rubro,
          stock_actual: data.stock_actual,
          stock_minimo: data.stock_minimo,
        })
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ insumo: row }, { status: 201 });
    }

    if (data.action === "update_insumo") {
      const { id, action: _a, ...rest } = data;
      void _a;
      const patch: Record<string, unknown> = {
        ...rest,
        updated_at: new Date().toISOString(),
      };
      if (rest.rubro) {
        patch.categoria = mapRubroToLegacyCategoria(rest.rubro);
      }
      const { data: row, error } = await supabase
        .from("frp_insumos")
        .update(patch)
        .eq("id", id)
        .eq("organization_id", orgId)
        .select("*")
        .single();
      if (error || !row) {
        return NextResponse.json(
          { error: error?.message || "Ítem no encontrado." },
          { status: 400 }
        );
      }
      return NextResponse.json({ insumo: row });
    }

    if (data.action === "upsert_presupuesto") {
      const { data: row, error } = await supabase
        .from("frp_proyecto_mp")
        .upsert(
          {
            organization_id: orgId,
            proyecto_id: data.proyecto_id,
            insumo_id: data.insumo_id,
            cantidad_presupuestada: data.cantidad_presupuestada,
            unidad: data.unidad,
            notas: data.notas,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "proyecto_id,insumo_id" }
        )
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ presupuesto: row });
    }

    if (data.action === "upsert_proyeccion") {
      const { data: row, error } = await supabase
        .from("frp_proyecciones")
        .upsert(
          {
            organization_id: orgId,
            proyecto_id: data.proyecto_id,
            insumo_id: data.insumo_id,
            semana: data.semana,
            cantidad: data.cantidad,
            nota: data.nota,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "proyecto_id,insumo_id,semana" }
        )
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ proyeccion: row });
    }

    if (data.action === "delete_presupuesto") {
      const { error } = await supabase
        .from("frp_proyecto_mp")
        .delete()
        .eq("id", data.id)
        .eq("organization_id", orgId);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }

    if (data.action === "delete_insumo") {
      const { error } = await supabase
        .from("frp_insumos")
        .delete()
        .eq("id", data.id)
        .eq("organization_id", orgId);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Error al procesar operación de materiales e insumos." },
      { status: 500 }
    );
  }
}
