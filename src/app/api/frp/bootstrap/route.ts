import { NextResponse } from "next/server";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  FrpBootstrapData,
  FrpComponente,
  FrpHhDiaria,
  FrpInsumo,
  FrpMovimiento,
  FrpProyeccion,
  FrpProyecto,
  FrpProyectoMp,
  FrpRequisicion,
  FrpRequisicionItem,
  FrpTrabajador,
} from "@/types/frp";

const DEFAULT_FRP_INSUMOS = [
  { codigo: "MP-01", descripcion: "Velo F Tipo C 30 Gr2", unidad: "Kg", categoria: "FIBRAS", stock_actual: 0, stock_minimo: 50 },
  { codigo: "MP-03", descripcion: "Tela 800 Biaxial", unidad: "Kg", categoria: "FIBRAS", stock_actual: 0, stock_minimo: 200 },
  { codigo: "MP-04", descripcion: "Tela 600j HS 56KG", unidad: "Kg", categoria: "FIBRAS", stock_actual: 0, stock_minimo: 150 },
  { codigo: "MP-06", descripcion: "Roving Unidireccional 300mm", unidad: "Kg", categoria: "FIBRAS", stock_actual: 0, stock_minimo: 100 },
  { codigo: "MP-07", descripcion: "Roving 2200 TEX", unidad: "Kg", categoria: "FIBRAS", stock_actual: 0, stock_minimo: 250 },
  { codigo: "MP-09", descripcion: "Resina Viniléster", unidad: "Kg", categoria: "RESINAS", stock_actual: 0, stock_minimo: 400 },
  { codigo: "MP-10", descripcion: "Resina Isoftálica", unidad: "Kg", categoria: "RESINAS", stock_actual: 0, stock_minimo: 600 },
  { codigo: "MP-12", descripcion: "Peróxido M-50", unidad: "Kg", categoria: "PEROXIDOS", stock_actual: 0, stock_minimo: 30 },
  { codigo: "MP-15", descripcion: "Monoestireno", unidad: "Kg", categoria: "RESINAS", stock_actual: 0, stock_minimo: 80 },
  { codigo: "MP-16", descripcion: "MAT-450 ECR", unidad: "Kg", categoria: "FIBRAS", stock_actual: 0, stock_minimo: 200 },
  { codigo: "MP-18", descripcion: "Gelcoat Isoftálico", unidad: "Kg", categoria: "RESINAS", stock_actual: 0, stock_minimo: 50 },
];

export async function GET(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const supabase = await createServerSupabaseClient();
  const orgId = auth.session.organizationId;

  // Auto-sembrar catálogo base de insumos FRP cuando una empresa nueva abre el módulo por primera vez
  const { count: insumosCount } = await supabase
    .from("frp_insumos")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId);

  if ((insumosCount ?? 0) === 0) {
    await supabase.from("frp_insumos").insert(
      DEFAULT_FRP_INSUMOS.map((item) => ({
        ...item,
        organization_id: orgId,
      }))
    );
  }

  const [
    proyectosRes,
    insumosRes,
    componentesRes,
    proyectoMpRes,
    proyeccionesRes,
    requisicionesRes,
    reqItemsRes,
    movimientosRes,
    trabajadoresRes,
    hhRes,
    patronRes,
  ] = await Promise.all([
    supabase
      .from("frp_proyectos")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    supabase
      .from("frp_insumos")
      .select("*")
      .eq("organization_id", orgId)
      .order("categoria", { ascending: true })
      .order("descripcion", { ascending: true }),
    supabase
      .from("frp_componentes")
      .select("*")
      .eq("organization_id", orgId)
      .order("orden", { ascending: true })
      .order("fecha_inicio", { ascending: true }),
    supabase
      .from("frp_proyecto_mp")
      .select("*")
      .eq("organization_id", orgId),
    supabase
      .from("frp_proyecciones")
      .select("*")
      .eq("organization_id", orgId)
      .order("semana", { ascending: true }),
    supabase
      .from("frp_requisiciones")
      .select("*")
      .eq("organization_id", orgId)
      .order("fecha_emision", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("frp_requisicion_items")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    supabase
      .from("frp_movimientos")
      .select("*")
      .eq("organization_id", orgId)
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("frp_trabajadores")
      .select("*")
      .eq("organization_id", orgId)
      .order("nombre", { ascending: true }),
    supabase
      .from("frp_hh_diarias")
      .select("*")
      .eq("organization_id", orgId)
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("frp_hh_patron")
      .select("*")
      .eq("organization_id", orgId)
      .maybeSingle(),
  ]);

  const itemsByReq = new Map<string, FrpRequisicionItem[]>();
  for (const row of reqItemsRes.data ?? []) {
    const item: FrpRequisicionItem = {
      id: row.id as string,
      requisicion_id: row.requisicion_id as string,
      insumo_id: (row.insumo_id as string | null) ?? null,
      descripcion: row.descripcion as string,
      cantidad: Number(row.cantidad ?? 0),
      cantidad_recibida: Number(row.cantidad_recibida ?? 0),
      unidad: (row.unidad as string) || "Kg",
    };
    const arr = itemsByReq.get(item.requisicion_id) ?? [];
    arr.push(item);
    itemsByReq.set(item.requisicion_id, arr);
  }

  const requisiciones: FrpRequisicion[] = (requisicionesRes.data ?? []).map(
    (r) => ({
      ...(r as Omit<FrpRequisicion, "items">),
      items: itemsByReq.get(r.id as string) ?? [],
    })
  );

  const payload: FrpBootstrapData = {
    organization: {
      id: orgId,
      name: auth.session.organizationName,
    },
    proyectos: ((proyectosRes.data ?? []) as FrpProyecto[]).map((p) => ({
      ...p,
      avance_pct: Number(p.avance_pct ?? 0),
      hh_presupuestadas: Number(p.hh_presupuestadas ?? 0),
    })),
    insumos: ((insumosRes.data ?? []) as FrpInsumo[]).map((i) => ({
      ...i,
      stock_actual: Number(i.stock_actual ?? 0),
      stock_minimo: Number(i.stock_minimo ?? 0),
    })),
    componentes: ((componentesRes.data ?? []) as FrpComponente[]).map((c) => ({
      ...c,
      porcentaje: Number(c.porcentaje ?? 0),
      hh_estimadas: Number(c.hh_estimadas ?? 0),
      orden: Number(c.orden ?? 0),
    })),
    proyectoMp: ((proyectoMpRes.data ?? []) as FrpProyectoMp[]).map((m) => ({
      ...m,
      cantidad_presupuestada: Number(m.cantidad_presupuestada ?? 0),
    })),
    proyecciones: ((proyeccionesRes.data ?? []) as FrpProyeccion[]).map((pr) => ({
      ...pr,
      cantidad: Number(pr.cantidad ?? 0),
    })),
    requisiciones,
    movimientos: ((movimientosRes.data ?? []) as FrpMovimiento[]).map((mv) => ({
      ...mv,
      cantidad: Number(mv.cantidad ?? 0),
    })),
    trabajadores: (trabajadoresRes.data ?? []) as FrpTrabajador[],
    hhDiarias: ((hhRes.data ?? []) as FrpHhDiaria[]).map((h) => ({
      ...h,
      horas_normales: Number(h.horas_normales ?? 0),
      horas_extras: Number(h.horas_extras ?? 0),
    })),
    hhPatron: {
      lunes: Number(patronRes.data?.lunes ?? 9),
      martes: Number(patronRes.data?.martes ?? 9),
      miercoles: Number(patronRes.data?.miercoles ?? 9),
      jueves: Number(patronRes.data?.jueves ?? 9),
      viernes: Number(patronRes.data?.viernes ?? 8),
      sabado: Number(patronRes.data?.sabado ?? 0),
      domingo: Number(patronRes.data?.domingo ?? 0),
    },
  };

  return NextResponse.json(payload);
}
