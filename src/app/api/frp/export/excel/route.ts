import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0D1B2A" },
  };
  row.alignment = { vertical: "middle", horizontal: "left" };
  row.height = 22;
}

export async function GET(request: Request) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const url = new URL(request.url);
  const rawProyectoId = url.searchParams.get("proyecto_id") || "";
  const proyectoId = uuidSchema.safeParse(rawProyectoId).success
    ? rawProyectoId
    : null;

  const supabase = await createServerSupabaseClient();
  const orgId = auth.session.organizationId;

  const [
    proyectosRes,
    insumosRes,
    componentesRes,
    proyectoMpRes,
    proyeccionesRes,
    requisicionesRes,
    reqItemsRes,
    movimientosRes,
    hhRes,
  ] = await Promise.all([
    proyectoId
      ? supabase
          .from("frp_proyectos")
          .select("*")
          .eq("organization_id", orgId)
          .eq("id", proyectoId)
      : supabase
          .from("frp_proyectos")
          .select("*")
          .eq("organization_id", orgId)
          .order("codigo", { ascending: true }),
    supabase
      .from("frp_insumos")
      .select("*")
      .eq("organization_id", orgId)
      .order("categoria", { ascending: true })
      .order("descripcion", { ascending: true }),
    proyectoId
      ? supabase
          .from("frp_componentes")
          .select("*")
          .eq("organization_id", orgId)
          .eq("proyecto_id", proyectoId)
          .order("orden", { ascending: true })
      : supabase
          .from("frp_componentes")
          .select("*")
          .eq("organization_id", orgId)
          .order("orden", { ascending: true }),
    proyectoId
      ? supabase
          .from("frp_proyecto_mp")
          .select("*")
          .eq("organization_id", orgId)
          .eq("proyecto_id", proyectoId)
      : supabase.from("frp_proyecto_mp").select("*").eq("organization_id", orgId),
    proyectoId
      ? supabase
          .from("frp_proyecciones")
          .select("*")
          .eq("organization_id", orgId)
          .eq("proyecto_id", proyectoId)
      : supabase.from("frp_proyecciones").select("*").eq("organization_id", orgId),
    proyectoId
      ? supabase
          .from("frp_requisiciones")
          .select("*")
          .eq("organization_id", orgId)
          .eq("proyecto_id", proyectoId)
          .order("fecha_emision", { ascending: false })
      : supabase
          .from("frp_requisiciones")
          .select("*")
          .eq("organization_id", orgId)
          .order("fecha_emision", { ascending: false }),
    supabase
      .from("frp_requisicion_items")
      .select("*")
      .eq("organization_id", orgId),
    proyectoId
      ? supabase
          .from("frp_movimientos")
          .select("*")
          .eq("organization_id", orgId)
          .eq("proyecto_id", proyectoId)
          .order("fecha", { ascending: false })
      : supabase
          .from("frp_movimientos")
          .select("*")
          .eq("organization_id", orgId)
          .order("fecha", { ascending: false }),
    proyectoId
      ? supabase
          .from("frp_hh_diarias")
          .select("*")
          .eq("organization_id", orgId)
          .eq("proyecto_id", proyectoId)
          .order("fecha", { ascending: false })
      : supabase
          .from("frp_hh_diarias")
          .select("*")
          .eq("organization_id", orgId)
          .order("fecha", { ascending: false }),
  ]);

  const proyectos = proyectosRes.data ?? [];
  const insumos = insumosRes.data ?? [];
  const componentes = componentesRes.data ?? [];
  const proyectoMp = proyectoMpRes.data ?? [];
  const proyecciones = proyeccionesRes.data ?? [];
  const requisiciones = requisicionesRes.data ?? [];
  const activeReqIdSet = new Set(
    requisiciones
      .filter((r) => r.estado !== "anulada")
      .map((r) => r.id as string)
  );
  const allReqIdSet = new Set(requisiciones.map((r) => r.id as string));
  const reqItems = (reqItemsRes.data ?? []).filter((it) =>
    allReqIdSet.has(it.requisicion_id as string)
  );
  const activeReqItems = reqItems.filter((it) =>
    activeReqIdSet.has(it.requisicion_id as string)
  );
  const movimientos = movimientosRes.data ?? [];
  const hhDiarias = hhRes.data ?? [];

  const proyMap = new Map(
    proyectos.map((p) => [p.id as string, `${p.codigo} — ${p.nombre}`])
  );
  const insumoMap = new Map(
    insumos.map((i) => [i.id as string, i.descripcion as string])
  );

  const wb = new ExcelJS.Workbook();
  wb.creator = "Findex Intranet — Gestión de Proyectos y Operaciones";
  wb.created = new Date();

  // 1. Hoja Resumen
  const wsResumen = wb.addWorksheet("Resumen");
  wsResumen.columns = [
    { header: "Indicador", key: "k", width: 36 },
    { header: "Valor", key: "v", width: 28 },
  ];
  styleHeaderRow(wsResumen.getRow(1));
  const totalHh = hhDiarias.reduce(
    (s, h) => s + Number(h.horas_normales ?? 0) + Number(h.horas_extras ?? 0),
    0
  );
  const avgAvance =
    proyectos.length > 0
      ? Math.round(
          (proyectos.reduce((s, p) => s + Number(p.avance_pct ?? 0), 0) /
            proyectos.length) *
            10
        ) / 10
      : 0;
  wsResumen.addRows([
    { k: "Empresa", v: auth.session.organizationName },
    { k: "Fecha de emisión", v: new Date().toISOString().slice(0, 10) },
    { k: "Proyectos incluidos", v: proyectos.length },
    { k: "Avance promedio (%)", v: avgAvance },
    { k: "Tareas / Componentes Gantt", v: componentes.length },
    { k: "Requisiciones (OC)", v: requisiciones.length },
    { k: "Movimientos Logística/Stock", v: movimientos.length },
    { k: "HH Diarias acumuladas", v: Math.round(totalHh * 100) / 100 },
  ]);

  // 2. Hoja Proyectos
  const wsProy = wb.addWorksheet("Proyectos");
  wsProy.columns = [
    { header: "Código", key: "codigo", width: 16 },
    { header: "Nombre", key: "nombre", width: 34 },
    { header: "Cliente", key: "cliente", width: 24 },
    { header: "Planta", key: "planta", width: 18 },
    { header: "Etapa", key: "etapa", width: 16 },
    { header: "Inicio", key: "inicio", width: 14 },
    { header: "Término", key: "fin", width: 14 },
    { header: "Avance %", key: "avance", width: 12 },
    { header: "HH Presup.", key: "hh", width: 14 },
  ];
  styleHeaderRow(wsProy.getRow(1));
  for (const p of proyectos) {
    wsProy.addRow({
      codigo: p.codigo,
      nombre: p.nombre,
      cliente: p.cliente,
      planta: p.planta,
      etapa: p.etapa,
      inicio: p.fecha_inicio ?? "",
      fin: p.fecha_fin ?? "",
      avance: Number(p.avance_pct ?? 0),
      hh: Number(p.hh_presupuestadas ?? 0),
    });
  }

  // 3. Hoja Cronograma Gantt
  const wsGantt = wb.addWorksheet("Cronograma Gantt");
  wsGantt.columns = [
    { header: "Proyecto", key: "proyecto", width: 28 },
    { header: "Descripción", key: "descripcion", width: 36 },
    { header: "Cantidad", key: "cantidad", width: 14 },
    { header: "Hito", key: "hito", width: 14 },
    { header: "Inicio", key: "inicio", width: 14 },
    { header: "Término", key: "fin", width: 14 },
    { header: "Avance %", key: "pct", width: 12 },
    { header: "Estado", key: "estado", width: 16 },
    { header: "HH Est.", key: "hh", width: 12 },
  ];
  styleHeaderRow(wsGantt.getRow(1));
  for (const c of componentes) {
    wsGantt.addRow({
      proyecto: proyMap.get(c.proyecto_id as string) ?? "",
      descripcion: c.descripcion,
      cantidad: c.cantidad,
      hito: c.tipo_hito,
      inicio: c.fecha_inicio ?? "",
      fin: c.fecha_fin ?? "",
      pct: Number(c.porcentaje ?? 0),
      estado: c.estado,
      hh: Number(c.hh_estimadas ?? 0),
    });
  }

  // 4. Hoja Balance Materiales e Insumos
  const wsMp = wb.addWorksheet("Balance Materiales");
  wsMp.columns = [
    { header: "Código", key: "codigo", width: 12 },
    { header: "Material / Insumo", key: "descripcion", width: 32 },
    { header: "Rubro", key: "categoria", width: 14 },
    { header: "Unidad", key: "unidad", width: 10 },
    { header: "Presupuestado", key: "presup", width: 15 },
    { header: "Proyectado", key: "proy", width: 14 },
    { header: "Solicitado (OC)", key: "sol", width: 16 },
    { header: "Recibido", key: "rec", width: 14 },
    { header: "Stock Actual", key: "stock", width: 14 },
    { header: "Saldo por Pedir", key: "saldo", width: 16 },
  ];
  styleHeaderRow(wsMp.getRow(1));
  for (const ins of insumos) {
    const id = ins.id as string;
    const presup = proyectoMp
      .filter((m) => m.insumo_id === id)
      .reduce((s, m) => s + Number(m.cantidad_presupuestada ?? 0), 0);
    const proy = proyecciones
      .filter((pr) => pr.insumo_id === id)
      .reduce((s, pr) => s + Number(pr.cantidad ?? 0), 0);
    const sol = activeReqItems
      .filter((it) => it.insumo_id === id)
      .reduce((s, it) => s + Number(it.cantidad ?? 0), 0);
    const rec = activeReqItems
      .filter((it) => it.insumo_id === id)
      .reduce((s, it) => s + Number(it.cantidad_recibida ?? 0), 0);
    wsMp.addRow({
      codigo: ins.codigo,
      descripcion: ins.descripcion,
      categoria: (ins.rubro as string) || (ins.categoria as string),
      unidad: ins.unidad,
      presup,
      proy,
      sol,
      rec,
      stock: Number(ins.stock_actual ?? 0),
      saldo: Math.max(0, presup - sol),
    });
  }

  // 5. Hoja Requisiciones
  const wsReq = wb.addWorksheet("Requisiciones");
  wsReq.columns = [
    { header: "Folio", key: "folio", width: 18 },
    { header: "Proyecto", key: "proyecto", width: 28 },
    { header: "Estado", key: "estado", width: 14 },
    { header: "Emisión", key: "emision", width: 14 },
    { header: "Esperada", key: "esperada", width: 14 },
    { header: "Proveedor", key: "proveedor", width: 24 },
    { header: "Ítem", key: "item", width: 30 },
    { header: "Cantidad", key: "cant", width: 12 },
    { header: "Unidad", key: "unidad", width: 10 },
  ];
  styleHeaderRow(wsReq.getRow(1));
  for (const r of requisiciones) {
    const lines = reqItems.filter((it) => it.requisicion_id === r.id);
    for (const it of lines) {
      wsReq.addRow({
        folio: r.folio,
        proyecto: proyMap.get(r.proyecto_id as string) ?? "",
        estado: r.estado,
        emision: r.fecha_emision,
        esperada: r.fecha_esperada ?? "",
        proveedor: r.proveedor,
        item: it.descripcion,
        cant: Number(it.cantidad ?? 0),
        unidad: it.unidad,
      });
    }
  }

  // 6. Hoja Logística y Stock
  const wsLog = wb.addWorksheet("Logística y Stock");
  wsLog.columns = [
    { header: "Fecha", key: "fecha", width: 14 },
    { header: "Tipo", key: "tipo", width: 16 },
    { header: "Estado", key: "estado", width: 14 },
    { header: "Proyecto", key: "proyecto", width: 26 },
    { header: "Insumo", key: "insumo", width: 26 },
    { header: "Descripción", key: "desc", width: 32 },
    { header: "Cantidad", key: "cant", width: 12 },
    { header: "Unidad", key: "unidad", width: 10 },
    { header: "Doc / Guía", key: "doc", width: 18 },
    { header: "Destino", key: "destino", width: 22 },
  ];
  styleHeaderRow(wsLog.getRow(1));
  for (const mv of movimientos) {
    wsLog.addRow({
      fecha: mv.fecha,
      tipo: mv.tipo,
      estado: mv.estado,
      proyecto: mv.proyecto_id ? proyMap.get(mv.proyecto_id as string) ?? "" : "",
      insumo: mv.insumo_id ? insumoMap.get(mv.insumo_id as string) ?? "" : "",
      desc: mv.descripcion,
      cant: Number(mv.cantidad ?? 0),
      unidad: mv.unidad,
      doc: mv.documento_ref,
      destino: mv.destino,
    });
  }

  // 7. Hoja HH Diarias
  const wsHh = wb.addWorksheet("HH Diarias");
  wsHh.columns = [
    { header: "Fecha", key: "fecha", width: 14 },
    { header: "Proyecto", key: "proyecto", width: 28 },
    { header: "Trabajador", key: "trab", width: 26 },
    { header: "HH Normales", key: "hn", width: 14 },
    { header: "HH Extras", key: "he", width: 12 },
    { header: "Total HH", key: "tot", width: 12 },
    { header: "Actividad", key: "act", width: 32 },
  ];
  styleHeaderRow(wsHh.getRow(1));
  for (const h of hhDiarias) {
    const hn = Number(h.horas_normales ?? 0);
    const he = Number(h.horas_extras ?? 0);
    wsHh.addRow({
      fecha: h.fecha,
      proyecto: proyMap.get(h.proyecto_id as string) ?? "",
      trab: h.trabajador_nombre,
      hn,
      he,
      tot: hn + he,
      act: h.actividad,
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `Reporte_Proyectos_Operaciones_${dateStamp}.xlsx`;

  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
