import type { SupabaseClient } from "@supabase/supabase-js";
import {
  INVOICE_STATUS_LABELS,
  JUMPSELLER_REPORTS_CATALOG,
  LOT_STATUS_LABELS,
  MOVEMENT_TYPE_LABELS,
  PREPARATION_STATUS_LABELS,
  PURCHASE_STATUS_LABELS,
  type InventoryLotStatus,
  type InventoryMovementType,
  type JumpsellerReportKey,
  type OrderPreparationStatus,
  type PurchaseOrderStatus,
  type SupplierInvoicePaymentStatus,
} from "@/types/jumpseller";
import type { PdfColumn } from "./pdf-builder";

export interface ReportFilters {
  from?: string;
  to?: string;
  category?: string;
  search?: string;
  status?: string;
}

export interface ReportResult {
  key: JumpsellerReportKey;
  title: string;
  subtitle: string;
  generatedAt: string;
  columns: PdfColumn[];
  rows: Record<string, string | number>[];
  summary: { label: string; value: string }[];
}

export async function fetchAllOrgRows<T>(
  supabase: SupabaseClient,
  table: string,
  orgId: string,
  selectCols: string
): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data } = await supabase
      .from(table)
      .select(selectCols)
      .eq("organization_id", orgId)
      .range(from, from + pageSize - 1);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

function fmtMoney(val: number, currency: string): string {
  const n = Math.round(val * 100) / 100;
  return `${currency} ${n.toLocaleString("es-CL")}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function matchesSearch(haystack: string, search?: string): boolean {
  if (!search?.trim()) return true;
  return haystack.toLowerCase().includes(search.trim().toLowerCase());
}

export async function buildJumpsellerReport(params: {
  supabase: SupabaseClient;
  orgId: string;
  currency: string;
  reportKey: JumpsellerReportKey;
  filters: ReportFilters;
}): Promise<ReportResult> {
  const { supabase, orgId, currency, reportKey, filters } = params;
  const meta =
    JUMPSELLER_REPORTS_CATALOG.find((r) => r.key === reportKey) ??
    JUMPSELLER_REPORTS_CATALOG[0];
  const generatedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
  const fromDate = filters.from?.trim() || "";
  const toDate = filters.to?.trim() || "";
  const categoryFilter =
    filters.category && filters.category !== "ALL" ? filters.category : "";
  const search = filters.search?.trim() || "";
  const statusFilter =
    filters.status && filters.status !== "ALL" ? filters.status : "";

  const subtitleParts = [
    fromDate || toDate
      ? `Período: ${fromDate || "Inicio"} a ${toDate || "Hoy"}`
      : "Período: Histórico completo",
  ];
  if (categoryFilter) subtitleParts.push(`Categoría: ${categoryFilter}`);
  if (search) subtitleParts.push(`Filtro: "${search}"`);
  if (statusFilter) subtitleParts.push(`Estado: ${statusFilter}`);
  const subtitle = subtitleParts.join(" · ");

  // Helper compartido para cargar catálogo + ubicaciones
  const loadCatalogMaps = async () => {
    const [products, variants, balances, locations] = await Promise.all([
      fetchAllOrgRows<{
        id: string;
        name: string;
        sku: string;
        category_name: string;
        status: string;
      }>(supabase, "jumpseller_products", orgId, "id, name, sku, category_name, status"),
      fetchAllOrgRows<{
        id: string;
        product_id: string;
        sku: string;
        option_summary: string;
        price: number;
        cost: number | null;
        published_stock: number;
        min_stock: number;
        active: boolean;
      }>(
        supabase,
        "jumpseller_variants",
        orgId,
        "id, product_id, sku, option_summary, price, cost, published_stock, min_stock, active"
      ),
      fetchAllOrgRows<{
        variant_id: string;
        location_id: string;
        physical_qty: number;
        reserved_qty: number;
        blocked_qty: number;
        available_qty: number;
        published_qty: number;
      }>(
        supabase,
        "inventory_balances",
        orgId,
        "variant_id, location_id, physical_qty, reserved_qty, blocked_qty, available_qty, published_qty"
      ),
      fetchAllOrgRows<{ id: string; name: string }>(
        supabase,
        "inventory_locations",
        orgId,
        "id, name"
      ),
    ]);

    const prodMap = new Map(products.map((p) => [p.id, p]));
    const varMap = new Map(variants.map((v) => [v.id, v]));
    const locMap = new Map(locations.map((l) => [l.id, l.name]));
    return { products, variants, balances, locations, prodMap, varMap, locMap };
  };

  // ---------------------------------------------------------------------------
  // 1. MAESTRO DE INVENTARIO
  // ---------------------------------------------------------------------------
  if (reportKey === "inventory_master") {
    const { variants, balances, prodMap, locMap } = await loadCatalogMaps();
    const balByVar = new Map<string, typeof balances>();
    for (const b of balances) {
      const arr = balByVar.get(b.variant_id) ?? [];
      arr.push(b);
      balByVar.set(b.variant_id, arr);
    }

    const rows: Record<string, string | number>[] = [];
    let totPhys = 0;
    let totAvail = 0;
    let totPub = 0;

    for (const v of variants) {
      if (!v.active) continue;
      const p = prodMap.get(v.product_id);
      if (!p) continue;
      if (categoryFilter && p.category_name !== categoryFilter) continue;
      if (statusFilter && p.status !== statusFilter) continue;
      if (!matchesSearch(`${p.name} ${v.sku} ${v.option_summary} ${p.category_name}`, search))
        continue;

      const vBals = balByVar.get(v.id);
      if (!vBals || vBals.length === 0) {
        const pub = Number(v.published_stock ?? 0);
        totPub += pub;
        rows.push({
          sku: v.sku || "-",
          producto: p.name,
          variante: v.option_summary,
          categoria: p.category_name || "General",
          ubicacion: "Bodega Principal",
          fisico: 0,
          reservado: 0,
          bloqueado: 0,
          disponible: 0,
          publicado: pub,
          diferencia: -pub,
          minimo: Number(v.min_stock ?? 0),
        });
      } else {
        for (const b of vBals) {
          const phys = Number(b.physical_qty ?? 0);
          const resv = Number(b.reserved_qty ?? 0);
          const blkd = Number(b.blocked_qty ?? 0);
          const avail = Number(b.available_qty ?? 0);
          const pub = Number(b.published_qty ?? 0);
          totPhys += phys;
          totAvail += avail;
          totPub += pub;
          rows.push({
            sku: v.sku || "-",
            producto: p.name,
            variante: v.option_summary,
            categoria: p.category_name || "General",
            ubicacion: locMap.get(b.location_id) ?? "Bodega",
            fisico: phys,
            reservado: resv,
            bloqueado: blkd,
            disponible: avail,
            publicado: pub,
            diferencia: avail - pub,
            minimo: Number(v.min_stock ?? 0),
          });
        }
      }
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "sku", label: "SKU", widthWeight: 1.1 },
        { key: "producto", label: "Producto", widthWeight: 2.2 },
        { key: "variante", label: "Variante", widthWeight: 1.2 },
        { key: "categoria", label: "Categoría", widthWeight: 1.2 },
        { key: "ubicacion", label: "Ubicación", widthWeight: 1.2 },
        { key: "fisico", label: "Físico", widthWeight: 0.7 },
        { key: "reservado", label: "Res.", widthWeight: 0.6 },
        { key: "bloqueado", label: "Bloq.", widthWeight: 0.6 },
        { key: "disponible", label: "Disp.", widthWeight: 0.7 },
        { key: "publicado", label: "Pub. JS", widthWeight: 0.7 },
        { key: "diferencia", label: "Dif.", widthWeight: 0.7 },
        { key: "minimo", label: "Mín.", widthWeight: 0.6 },
      ],
      rows,
      summary: [
        { label: "Registros SKU/Bodega", value: String(rows.length) },
        { label: "Stock Físico Total", value: String(round2(totPhys)) },
        { label: "Stock Disponible Total", value: String(round2(totAvail)) },
        { label: "Stock Publicado JS", value: String(round2(totPub)) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 2. INVENTARIO VALORIZADO
  // ---------------------------------------------------------------------------
  if (reportKey === "inventory_valuation") {
    const { variants, balances, prodMap } = await loadCatalogMaps();
    const sumByVar = new Map<string, { phys: number; pub: number }>();
    for (const b of balances) {
      const cur = sumByVar.get(b.variant_id) ?? { phys: 0, pub: 0 };
      cur.phys += Number(b.physical_qty ?? 0);
      cur.pub += Number(b.published_qty ?? 0);
      sumByVar.set(b.variant_id, cur);
    }

    const rows: Record<string, string | number>[] = [];
    let totalCostVal = 0;
    let totalSaleVal = 0;
    let totalUnits = 0;

    for (const v of variants) {
      if (!v.active) continue;
      const p = prodMap.get(v.product_id);
      if (!p) continue;
      if (categoryFilter && p.category_name !== categoryFilter) continue;
      if (!matchesSearch(`${p.name} ${v.sku} ${p.category_name}`, search)) continue;

      const s = sumByVar.get(v.id);
      const phys = s?.phys ?? 0;
      const pub = s ? s.pub : Number(v.published_stock ?? 0);
      const qty = phys > 0 ? phys : pub;
      const cost = Number(v.cost ?? 0);
      const price = Number(v.price ?? 0);
      const valCost = round2(qty * cost);
      const valSale = round2(qty * price);
      totalUnits += qty;
      totalCostVal += valCost;
      totalSaleVal += valSale;

      rows.push({
        sku: v.sku || "-",
        producto: p.name,
        variante: v.option_summary,
        categoria: p.category_name || "General",
        unidades: qty,
        fuente: phys > 0 ? "Físico" : "Publicado JS",
        costo_unit: cost,
        precio_venta: price,
        valor_costo: valCost,
        valor_venta: valSale,
      });
    }

    rows.sort((a, b) => Number(b.valor_venta) - Number(a.valor_venta));

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "sku", label: "SKU", widthWeight: 1.1 },
        { key: "producto", label: "Producto", widthWeight: 2.2 },
        { key: "variante", label: "Variante", widthWeight: 1.1 },
        { key: "categoria", label: "Categoría", widthWeight: 1.2 },
        { key: "unidades", label: "Unid.", widthWeight: 0.7 },
        { key: "fuente", label: "Base", widthWeight: 0.9 },
        { key: "costo_unit", label: "Costo U.", widthWeight: 0.9 },
        { key: "precio_venta", label: "Precio U.", widthWeight: 0.9 },
        { key: "valor_costo", label: "Val. Costo", widthWeight: 1.0 },
        { key: "valor_venta", label: "Val. Venta", widthWeight: 1.0 },
      ],
      rows,
      summary: [
        { label: "SKUs valorizados", value: String(rows.length) },
        { label: "Unidades totales", value: String(round2(totalUnits)) },
        { label: "Valorización Costo", value: fmtMoney(totalCostVal, currency) },
        { label: "Valorización Venta", value: fmtMoney(totalSaleVal, currency) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 3. PRODUCTOS SIN STOCK Y BAJO STOCK MÍNIMO
  // ---------------------------------------------------------------------------
  if (reportKey === "low_and_out_of_stock") {
    const { variants, balances, prodMap } = await loadCatalogMaps();
    const sumByVar = new Map<string, { phys: number; avail: number; pub: number }>();
    for (const b of balances) {
      const cur = sumByVar.get(b.variant_id) ?? { phys: 0, avail: 0, pub: 0 };
      cur.phys += Number(b.physical_qty ?? 0);
      cur.avail += Number(b.available_qty ?? 0);
      cur.pub += Number(b.published_qty ?? 0);
      sumByVar.set(b.variant_id, cur);
    }

    const rows: Record<string, string | number>[] = [];
    let outCount = 0;
    let lowCount = 0;

    for (const v of variants) {
      if (!v.active) continue;
      const p = prodMap.get(v.product_id);
      if (!p) continue;
      if (categoryFilter && p.category_name !== categoryFilter) continue;
      if (!matchesSearch(`${p.name} ${v.sku} ${p.category_name}`, search)) continue;

      const s = sumByVar.get(v.id);
      const phys = s?.phys ?? 0;
      const avail = s?.avail ?? 0;
      const pub = s ? s.pub : Number(v.published_stock ?? 0);
      const effective = phys > 0 ? avail : pub;
      const minStock = Number(v.min_stock ?? 0);

      let condition = "";
      if (effective <= 0) {
        condition = "Sin stock";
        outCount++;
      } else if (minStock > 0 && effective <= minStock) {
        condition = "Bajo mínimo";
        lowCount++;
      } else {
        continue;
      }

      rows.push({
        sku: v.sku || "-",
        producto: p.name,
        variante: v.option_summary,
        categoria: p.category_name || "General",
        estado: condition,
        disponible: avail,
        publicado_js: pub,
        stock_minimo: minStock,
        deficit: Math.max(0, minStock - effective),
      });
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "sku", label: "SKU", widthWeight: 1.2 },
        { key: "producto", label: "Producto", widthWeight: 2.4 },
        { key: "variante", label: "Variante", widthWeight: 1.2 },
        { key: "categoria", label: "Categoría", widthWeight: 1.3 },
        { key: "estado", label: "Condición", widthWeight: 1.0 },
        { key: "disponible", label: "Disponible", widthWeight: 0.8 },
        { key: "publicado_js", label: "Pub. JS", widthWeight: 0.8 },
        { key: "stock_minimo", label: "Mínimo", widthWeight: 0.8 },
        { key: "deficit", label: "Déficit", widthWeight: 0.8 },
      ],
      rows,
      summary: [
        { label: "Total críticos", value: String(rows.length) },
        { label: "Agotados (0 stock)", value: String(outCount) },
        { label: "Bajo stock mínimo", value: String(lowCount) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 4. DIFERENCIAS INTRANET VS JUMPSELLER
  // ---------------------------------------------------------------------------
  if (reportKey === "stock_diff_jumpseller") {
    const { variants, balances, prodMap } = await loadCatalogMaps();
    const sumByVar = new Map<string, { phys: number; avail: number; pub: number }>();
    for (const b of balances) {
      const cur = sumByVar.get(b.variant_id) ?? { phys: 0, avail: 0, pub: 0 };
      cur.phys += Number(b.physical_qty ?? 0);
      cur.avail += Number(b.available_qty ?? 0);
      cur.pub += Number(b.published_qty ?? 0);
      sumByVar.set(b.variant_id, cur);
    }

    const rows: Record<string, string | number>[] = [];
    for (const v of variants) {
      if (!v.active) continue;
      const p = prodMap.get(v.product_id);
      if (!p) continue;
      if (categoryFilter && p.category_name !== categoryFilter) continue;
      if (!matchesSearch(`${p.name} ${v.sku} ${p.category_name}`, search)) continue;

      const s = sumByVar.get(v.id);
      const avail = s?.avail ?? 0;
      const pub = s ? s.pub : Number(v.published_stock ?? 0);
      const diff = avail - pub;
      if (diff === 0) continue;

      rows.push({
        sku: v.sku || "-",
        producto: p.name,
        variante: v.option_summary,
        categoria: p.category_name || "General",
        fisico: s?.phys ?? 0,
        disponible: avail,
        publicado_js: pub,
        diferencia: diff,
      });
    }

    rows.sort((a, b) => Math.abs(Number(b.diferencia)) - Math.abs(Number(a.diferencia)));

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "sku", label: "SKU", widthWeight: 1.2 },
        { key: "producto", label: "Producto", widthWeight: 2.5 },
        { key: "variante", label: "Variante", widthWeight: 1.2 },
        { key: "categoria", label: "Categoría", widthWeight: 1.3 },
        { key: "fisico", label: "Físico", widthWeight: 0.8 },
        { key: "disponible", label: "Disp. Intranet", widthWeight: 0.9 },
        { key: "publicado_js", label: "Publicado JS", widthWeight: 0.9 },
        { key: "diferencia", label: "Brecha", widthWeight: 0.8 },
      ],
      rows,
      summary: [
        { label: "SKUs con diferencia", value: String(rows.length) },
        {
          label: "Suma absoluta brechas",
          value: String(
            round2(rows.reduce((s, r) => s + Math.abs(Number(r.diferencia)), 0))
          ),
        },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 5. KARDEX HISTÓRICO DE MOVIMIENTOS & 8. MERMAS Y DAÑOS
  // ---------------------------------------------------------------------------
  if (reportKey === "kardex_movements" || reportKey === "shrinkage_and_damages") {
    const { prodMap, varMap, locMap } = await loadCatalogMaps();

    let movQuery = supabase
      .from("inventory_movements")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(2000);

    if (fromDate) movQuery = movQuery.gte("created_at", `${fromDate}T00:00:00.000Z`);
    if (toDate) movQuery = movQuery.lte("created_at", `${toDate}T23:59:59.999Z`);
    if (reportKey === "shrinkage_and_damages") {
      movQuery = movQuery.in("movement_type", [
        "shrinkage",
        "damage",
        "adjustment_neg",
      ]);
    } else if (statusFilter) {
      movQuery = movQuery.eq("movement_type", statusFilter);
    }

    const [{ data: movRows }, lots] = await Promise.all([
      movQuery,
      fetchAllOrgRows<{ id: string; lot_code: string }>(
        supabase,
        "inventory_lots",
        orgId,
        "id, lot_code"
      ),
    ]);
    const lotMap = new Map(lots.map((l) => [l.id, l.lot_code]));

    const rows: Record<string, string | number>[] = [];
    let totalIn = 0;
    let totalOut = 0;
    let totalLossValue = 0;

    for (const m of movRows ?? []) {
      const v = varMap.get(String(m.variant_id));
      const p = v ? prodMap.get(v.product_id) : undefined;
      if (categoryFilter && p?.category_name !== categoryFilter) continue;
      const prodName = p?.name ?? "Producto";
      const sku = v?.sku ?? "";
      if (!matchesSearch(`${prodName} ${sku} ${m.reason ?? ""} ${m.reference_document ?? ""}`, search))
        continue;

      const delta = Number(m.signed_delta ?? 0);
      const qty = Number(m.quantity ?? 0);
      const unitCost = Number(m.unit_cost ?? v?.cost ?? 0);
      const lossVal = round2(qty * unitCost);
      if (delta > 0) totalIn += delta;
      if (delta < 0) totalOut += Math.abs(delta);
      totalLossValue += lossVal;

      const typeLabel =
        MOVEMENT_TYPE_LABELS[m.movement_type as InventoryMovementType] ??
        String(m.movement_type);

      rows.push({
        fecha: String(m.created_at).slice(0, 16).replace("T", " "),
        tipo: typeLabel,
        sku: sku || "-",
        producto: prodName,
        ubicacion: locMap.get(String(m.location_id)) ?? "Bodega",
        lote: m.lot_id ? lotMap.get(String(m.lot_id)) ?? "-" : "-",
        variacion: delta,
        stock_ant: Number(m.previous_stock ?? 0),
        stock_post: Number(m.new_stock ?? 0),
        valor_est: lossVal,
        documento: String(m.reference_document || m.reason || "-"),
      });
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "fecha", label: "Fecha", widthWeight: 1.2 },
        { key: "tipo", label: "Tipo", widthWeight: 1.1 },
        { key: "sku", label: "SKU", widthWeight: 1.0 },
        { key: "producto", label: "Producto", widthWeight: 2.0 },
        { key: "ubicacion", label: "Bodega", widthWeight: 1.0 },
        { key: "lote", label: "Lote", widthWeight: 1.0 },
        { key: "variacion", label: "Var.", widthWeight: 0.6 },
        { key: "stock_ant", label: "Ant.", widthWeight: 0.6 },
        { key: "stock_post", label: "Post.", widthWeight: 0.6 },
        ...(reportKey === "shrinkage_and_damages"
          ? [{ key: "valor_est", label: "Costo Est.", widthWeight: 0.9 }]
          : []),
        { key: "documento", label: "Motivo / Doc.", widthWeight: 1.6 },
      ],
      rows,
      summary:
        reportKey === "shrinkage_and_damages"
          ? [
              { label: "Eventos registrados", value: String(rows.length) },
              { label: "Unidades perdidas", value: String(round2(totalOut)) },
              {
                label: "Valor pérdida est.",
                value: fmtMoney(totalLossValue, currency),
              },
            ]
          : [
              { label: "Movimientos", value: String(rows.length) },
              { label: "Entradas (+)", value: String(round2(totalIn)) },
              { label: "Salidas (−)", value: String(round2(totalOut)) },
            ],
    };
  }

  // ---------------------------------------------------------------------------
  // 6. LOTES PRÓXIMOS A VENCER & 7. LOTES VENCIDOS / BLOQUEADOS / CUARENTENA
  // ---------------------------------------------------------------------------
  if (reportKey === "lots_expiring" || reportKey === "lots_expired_blocked") {
    const { prodMap, varMap, locMap } = await loadCatalogMaps();
    const lots = await fetchAllOrgRows<{
      id: string;
      variant_id: string;
      location_id: string;
      lot_code: string;
      expiration_date: string | null;
      available_qty: number;
      reserved_qty: number;
      blocked_qty: number;
      unit_cost: number | null;
      supplier_name: string;
      purchase_document_ref: string;
      status: string;
    }>(
      supabase,
      "inventory_lots",
      orgId,
      "id, variant_id, location_id, lot_code, expiration_date, available_qty, reserved_qty, blocked_qty, unit_cost, supplier_name, purchase_document_ref, status"
    );

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const rows: Record<string, string | number>[] = [];
    let totalUnits = 0;
    let totalRisk = 0;

    for (const l of lots) {
      if (reportKey === "lots_expiring") {
        if (!["expiring_soon", "available"].includes(l.status)) continue;
        if (!l.expiration_date) continue;
        if (Number(l.available_qty) + Number(l.reserved_qty) <= 0) continue;
      } else {
        if (!["expired", "blocked", "quarantine"].includes(l.status)) continue;
        if (
          Number(l.available_qty) +
            Number(l.reserved_qty) +
            Number(l.blocked_qty) <=
          0
        )
          continue;
      }

      const v = varMap.get(l.variant_id);
      const p = v ? prodMap.get(v.product_id) : undefined;
      if (categoryFilter && p?.category_name !== categoryFilter) continue;
      if (!matchesSearch(`${l.lot_code} ${p?.name ?? ""} ${v?.sku ?? ""} ${l.supplier_name}`, search))
        continue;

      let daysLeft: number | string = "-";
      if (l.expiration_date) {
        const d = new Date(`${l.expiration_date}T00:00:00`);
        daysLeft = Math.round((d.getTime() - today.getTime()) / 86_400_000);
      }

      const qty =
        Number(l.available_qty) + Number(l.reserved_qty) + Number(l.blocked_qty);
      const unitCost = Number(l.unit_cost ?? v?.cost ?? 0);
      const riskValue = round2(qty * unitCost);
      totalUnits += qty;
      totalRisk += riskValue;

      rows.push({
        lote: l.lot_code,
        sku: v?.sku || "-",
        producto: p?.name ?? "Producto",
        ubicacion: locMap.get(l.location_id) ?? "Bodega",
        vencimiento: l.expiration_date ?? "Sin fecha",
        dias: daysLeft,
        disponible: Number(l.available_qty),
        bloqueado: Number(l.blocked_qty),
        valor_riesgo: riskValue,
        proveedor: l.supplier_name || "-",
        estado: LOT_STATUS_LABELS[l.status as InventoryLotStatus] ?? l.status,
      });
    }

    rows.sort((a, b) =>
      String(a.vencimiento).localeCompare(String(b.vencimiento))
    );

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "lote", label: "Lote", widthWeight: 1.2 },
        { key: "sku", label: "SKU", widthWeight: 1.0 },
        { key: "producto", label: "Producto", widthWeight: 2.0 },
        { key: "ubicacion", label: "Bodega", widthWeight: 1.0 },
        { key: "vencimiento", label: "Vencimiento", widthWeight: 1.0 },
        { key: "dias", label: "Días", widthWeight: 0.6 },
        { key: "disponible", label: "Disp.", widthWeight: 0.7 },
        { key: "bloqueado", label: "Bloq.", widthWeight: 0.7 },
        { key: "valor_riesgo", label: "Valor Riesgo", widthWeight: 1.0 },
        { key: "proveedor", label: "Proveedor", widthWeight: 1.2 },
        { key: "estado", label: "Estado", widthWeight: 1.0 },
      ],
      rows,
      summary: [
        { label: "Lotes listados", value: String(rows.length) },
        { label: "Unidades involucradas", value: String(round2(totalUnits)) },
        { label: "Valor económico", value: fmtMoney(totalRisk, currency) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 9. ROTACIÓN DE PRODUCTOS
  // ---------------------------------------------------------------------------
  if (reportKey === "product_rotation") {
    const { variants, balances, prodMap } = await loadCatalogMaps();
    let movQuery = supabase
      .from("inventory_movements")
      .select("variant_id, quantity, movement_type, created_at")
      .eq("organization_id", orgId)
      .in("movement_type", ["outbound", "order_fulfillment"]);
    if (fromDate) movQuery = movQuery.gte("created_at", `${fromDate}T00:00:00.000Z`);
    if (toDate) movQuery = movQuery.lte("created_at", `${toDate}T23:59:59.999Z`);
    const { data: movRows } = await movQuery;

    // También considerar ventas de pedidos pagados si aún no hay despachos manuales
    let ordQuery = supabase
      .from("sales_orders")
      .select("id, order_date")
      .eq("organization_id", orgId)
      .eq("status_enum", "paid");
    if (fromDate) ordQuery = ordQuery.gte("order_date", `${fromDate}T00:00:00.000Z`);
    if (toDate) ordQuery = ordQuery.lte("order_date", `${toDate}T23:59:59.999Z`);
    const { data: ordRows } = await ordQuery;
    const paidOrderIds = (ordRows ?? []).map((o) => String(o.id));
    const { data: ordItems } =
      paidOrderIds.length > 0
        ? await supabase
            .from("sales_order_items")
            .select("variant_id, quantity")
            .eq("organization_id", orgId)
            .in("sales_order_id", paidOrderIds)
        : { data: [] };

    const outByVar = new Map<string, number>();
    for (const m of movRows ?? []) {
      const vid = String(m.variant_id);
      outByVar.set(vid, (outByVar.get(vid) ?? 0) + Number(m.quantity ?? 0));
    }
    const soldByVar = new Map<string, number>();
    for (const oi of ordItems ?? []) {
      if (!oi.variant_id) continue;
      const vid = String(oi.variant_id);
      soldByVar.set(vid, (soldByVar.get(vid) ?? 0) + Number(oi.quantity ?? 0));
    }

    const stockByVar = new Map<string, number>();
    for (const b of balances) {
      const prev = stockByVar.get(b.variant_id) ?? 0;
      stockByVar.set(
        b.variant_id,
        prev + (Number(b.physical_qty) > 0 ? Number(b.physical_qty) : Number(b.published_qty))
      );
    }

    const rows: Record<string, string | number>[] = [];
    for (const v of variants) {
      if (!v.active) continue;
      const p = prodMap.get(v.product_id);
      if (!p) continue;
      if (categoryFilter && p.category_name !== categoryFilter) continue;
      if (!matchesSearch(`${p.name} ${v.sku} ${p.category_name}`, search)) continue;

      const dispatched = outByVar.get(v.id) ?? 0;
      const sold = soldByVar.get(v.id) ?? 0;
      const movement = Math.max(dispatched, sold);
      const stock = stockByVar.get(v.id) ?? Number(v.published_stock ?? 0);
      const index = stock > 0 ? round2(movement / stock) : movement > 0 ? movement : 0;

      rows.push({
        sku: v.sku || "-",
        producto: p.name,
        variante: v.option_summary,
        categoria: p.category_name || "General",
        despachos_kardex: dispatched,
        vendido_js: sold,
        stock_actual: stock,
        indice_rotacion: index,
        clasificacion:
          movement >= 10 ? "Alta" : movement >= 3 ? "Media" : movement > 0 ? "Baja" : "Sin movimiento",
      });
    }

    rows.sort((a, b) => Number(b.indice_rotacion) - Number(a.indice_rotacion));

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "sku", label: "SKU", widthWeight: 1.1 },
        { key: "producto", label: "Producto", widthWeight: 2.3 },
        { key: "variante", label: "Variante", widthWeight: 1.1 },
        { key: "categoria", label: "Categoría", widthWeight: 1.2 },
        { key: "despachos_kardex", label: "Desp. Kardex", widthWeight: 0.9 },
        { key: "vendido_js", label: "Vendido JS", widthWeight: 0.9 },
        { key: "stock_actual", label: "Stock Act.", widthWeight: 0.8 },
        { key: "indice_rotacion", label: "Índice Rot.", widthWeight: 0.9 },
        { key: "clasificacion", label: "Rotación", widthWeight: 1.0 },
      ],
      rows,
      summary: [
        { label: "SKUs analizados", value: String(rows.length) },
        {
          label: "Con movimiento",
          value: String(
            rows.filter((r) => Number(r.vendido_js) > 0 || Number(r.despachos_kardex) > 0).length
          ),
        },
        {
          label: "Sin movimiento",
          value: String(rows.filter((r) => r.clasificacion === "Sin movimiento").length),
        },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 10. VENTAS POR PRODUCTO Y VARIANTE
  // ---------------------------------------------------------------------------
  if (reportKey === "sales_by_product") {
    let ordQuery = supabase
      .from("sales_orders")
      .select("id, order_date, status_enum")
      .eq("organization_id", orgId)
      .neq("status_enum", "canceled")
      .neq("status_enum", "abandoned");
    if (fromDate) ordQuery = ordQuery.gte("order_date", `${fromDate}T00:00:00.000Z`);
    if (toDate) ordQuery = ordQuery.lte("order_date", `${toDate}T23:59:59.999Z`);
    const { data: ordRows } = await ordQuery;

    const validOrderIds = (ordRows ?? []).map((o) => String(o.id));
    const { data: items } =
      validOrderIds.length > 0
        ? await supabase
            .from("sales_order_items")
            .select("sales_order_id, sku, product_name, variant_option, quantity, unit_price, dispatched_qty")
            .eq("organization_id", orgId)
            .in("sales_order_id", validOrderIds)
        : { data: [] };

    const agg = new Map<
      string,
      {
        sku: string;
        producto: string;
        variante: string;
        pedidos: Set<string>;
        unidades: number;
        despachado: number;
        ingresos: number;
      }
    >();

    for (const it of items ?? []) {
      const key = `${it.sku || ""}|${it.product_name}|${it.variant_option}`;
      if (!matchesSearch(`${it.sku ?? ""} ${it.product_name} ${it.variant_option}`, search))
        continue;
      const cur = agg.get(key) ?? {
        sku: String(it.sku || "-"),
        producto: String(it.product_name),
        variante: String(it.variant_option || "Estándar"),
        pedidos: new Set<string>(),
        unidades: 0,
        despachado: 0,
        ingresos: 0,
      };
      cur.pedidos.add(String(it.sales_order_id));
      const qty = Number(it.quantity ?? 0);
      cur.unidades += qty;
      cur.despachado += Number(it.dispatched_qty ?? 0);
      cur.ingresos += qty * Number(it.unit_price ?? 0);
      agg.set(key, cur);
    }

    const rows = Array.from(agg.values())
      .map((a) => ({
        sku: a.sku,
        producto: a.producto,
        variante: a.variante,
        pedidos: a.pedidos.size,
        unidades: a.unidades,
        despachado: a.despachado,
        ingresos: round2(a.ingresos),
      }))
      .sort((a, b) => b.ingresos - a.ingresos);

    const totalRev = rows.reduce((s, r) => s + r.ingresos, 0);
    const totalQty = rows.reduce((s, r) => s + r.unidades, 0);

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "sku", label: "SKU", widthWeight: 1.2 },
        { key: "producto", label: "Producto", widthWeight: 2.6 },
        { key: "variante", label: "Variante", widthWeight: 1.3 },
        { key: "pedidos", label: "Pedidos", widthWeight: 0.8 },
        { key: "unidades", label: "Unid. Vend.", widthWeight: 0.9 },
        { key: "despachado", label: "Unid. Desp.", widthWeight: 0.9 },
        { key: "ingresos", label: `Ingresos (${currency})`, widthWeight: 1.2 },
      ],
      rows,
      summary: [
        { label: "SKUs vendidos", value: String(rows.length) },
        { label: "Unidades vendidas", value: String(round2(totalQty)) },
        { label: "Ingresos acumulados", value: fmtMoney(totalRev, currency) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 11. PEDIDOS Y ESTADO DE CUMPLIMIENTO FEFO
  // ---------------------------------------------------------------------------
  if (reportKey === "orders_fulfillment") {
    let q = supabase
      .from("sales_orders")
      .select("*")
      .eq("organization_id", orgId)
      .order("order_date", { ascending: false })
      .limit(1000);
    if (fromDate) q = q.gte("order_date", `${fromDate}T00:00:00.000Z`);
    if (toDate) q = q.lte("order_date", `${toDate}T23:59:59.999Z`);
    if (statusFilter) q = q.eq("preparation_status", statusFilter);
    const { data: ordRows } = await q;

    const rows: Record<string, string | number>[] = [];
    let totalAmount = 0;

    for (const o of ordRows ?? []) {
      if (
        !matchesSearch(
          `${o.order_number} ${o.customer_name} ${o.customer_email}`,
          search
        )
      )
        continue;
      const tot = Number(o.total_amount ?? 0);
      totalAmount += tot;
      rows.push({
        pedido: `#${o.order_number}`,
        fecha: String(o.order_date).slice(0, 16).replace("T", " "),
        cliente: String(o.customer_name || "Sin nombre"),
        email: String(o.customer_email || "-"),
        pago: String(o.status_enum || "-"),
        preparacion:
          PREPARATION_STATUS_LABELS[o.preparation_status as OrderPreparationStatus] ??
          String(o.preparation_status),
        envio: String(o.shipping_status || o.fulfillment_status || "-"),
        restituido: o.restock_processed ? "Sí" : "No",
        total: tot,
      });
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "pedido", label: "Pedido", widthWeight: 1.0 },
        { key: "fecha", label: "Fecha", widthWeight: 1.3 },
        { key: "cliente", label: "Cliente", widthWeight: 1.8 },
        { key: "email", label: "Email", widthWeight: 1.8 },
        { key: "pago", label: "Pago", widthWeight: 0.8 },
        { key: "preparacion", label: "Preparación FEFO", widthWeight: 1.4 },
        { key: "envio", label: "Envío JS", widthWeight: 1.0 },
        { key: "restituido", label: "Rest.", widthWeight: 0.6 },
        { key: "total", label: `Total (${currency})`, widthWeight: 1.0 },
      ],
      rows,
      summary: [
        { label: "Total pedidos", value: String(rows.length) },
        { label: "Monto total", value: fmtMoney(totalAmount, currency) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 12. ÓRDENES DE COMPRA Y ABASTECIMIENTO
  // ---------------------------------------------------------------------------
  if (reportKey === "purchases_orders") {
    let q = supabase
      .from("purchase_orders")
      .select("*")
      .eq("organization_id", orgId)
      .order("order_date", { ascending: false })
      .limit(1000);
    if (fromDate) q = q.gte("order_date", fromDate);
    if (toDate) q = q.lte("order_date", toDate);
    if (statusFilter) q = q.eq("status", statusFilter);

    const [{ data: pos }, { data: sups }, { data: locs }] = await Promise.all([
      q,
      supabase.from("suppliers").select("id, name").eq("organization_id", orgId),
      supabase.from("inventory_locations").select("id, name").eq("organization_id", orgId),
    ]);
    const supMap = new Map((sups ?? []).map((s) => [String(s.id), String(s.name)]));
    const locMap = new Map((locs ?? []).map((l) => [String(l.id), String(l.name)]));

    const rows: Record<string, string | number>[] = [];
    let sumTotal = 0;

    for (const po of pos ?? []) {
      const supName = supMap.get(String(po.supplier_id)) ?? "Proveedor";
      if (!matchesSearch(`${po.po_number} ${supName}`, search)) continue;
      const tot = Number(po.total_amount ?? 0);
      sumTotal += tot;
      rows.push({
        oc: String(po.po_number),
        fecha: String(po.order_date),
        esperada: po.expected_date ? String(po.expected_date) : "-",
        proveedor: supName,
        bodega: locMap.get(String(po.location_id)) ?? "Bodega",
        estado:
          PURCHASE_STATUS_LABELS[po.status as PurchaseOrderStatus] ??
          String(po.status),
        subtotal: Number(po.subtotal ?? 0),
        impuesto: Number(po.tax_amount ?? 0),
        total: tot,
      });
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "oc", label: "N° OC", widthWeight: 1.2 },
        { key: "fecha", label: "Fecha", widthWeight: 1.0 },
        { key: "esperada", label: "Estimada", widthWeight: 1.0 },
        { key: "proveedor", label: "Proveedor", widthWeight: 2.0 },
        { key: "bodega", label: "Bodega", widthWeight: 1.3 },
        { key: "estado", label: "Estado", widthWeight: 1.2 },
        { key: "subtotal", label: "Subtotal", widthWeight: 1.0 },
        { key: "impuesto", label: "Impuesto", widthWeight: 0.9 },
        { key: "total", label: `Total (${currency})`, widthWeight: 1.0 },
      ],
      rows,
      summary: [
        { label: "Órdenes de compra", value: String(rows.length) },
        { label: "Monto acumulado", value: fmtMoney(sumTotal, currency) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 13. RECEPCIONES DE MERCADERÍA Y LOTES GENERADOS
  // ---------------------------------------------------------------------------
  if (reportKey === "purchase_receipts_lots") {
    let q = supabase
      .from("purchase_receipts")
      .select("*")
      .eq("organization_id", orgId)
      .order("received_at", { ascending: false })
      .limit(500);
    if (fromDate) q = q.gte("received_at", `${fromDate}T00:00:00.000Z`);
    if (toDate) q = q.lte("received_at", `${toDate}T23:59:59.999Z`);

    const [{ data: receipts }, { data: sups }, { data: locs }, { data: pos }] =
      await Promise.all([
        q,
        supabase.from("suppliers").select("id, name").eq("organization_id", orgId),
        supabase.from("inventory_locations").select("id, name").eq("organization_id", orgId),
        supabase.from("purchase_orders").select("id, po_number").eq("organization_id", orgId),
      ]);

    const recIds = (receipts ?? []).map((r) => String(r.id));
    const { data: recItems } =
      recIds.length > 0
        ? await supabase
            .from("purchase_receipt_items")
            .select("*")
            .eq("organization_id", orgId)
            .in("purchase_receipt_id", recIds)
        : { data: [] };

    const { prodMap, varMap } = await loadCatalogMaps();
    const supMap = new Map((sups ?? []).map((s) => [String(s.id), String(s.name)]));
    const locMap = new Map((locs ?? []).map((l) => [String(l.id), String(l.name)]));
    const poMap = new Map((pos ?? []).map((p) => [String(p.id), String(p.po_number)]));
    const recMap = new Map((receipts ?? []).map((r) => [String(r.id), r]));

    const rows: Record<string, string | number>[] = [];
    let totalUnits = 0;

    for (const ri of recItems ?? []) {
      const rec = recMap.get(String(ri.purchase_receipt_id));
      if (!rec) continue;
      const v = varMap.get(String(ri.variant_id));
      const p = v ? prodMap.get(v.product_id) : undefined;
      const supName = supMap.get(String(rec.supplier_id)) ?? "Proveedor";
      const poNum = poMap.get(String(rec.purchase_order_id)) ?? "-";

      if (
        !matchesSearch(
          `${rec.receipt_number} ${poNum} ${supName} ${ri.lot_code} ${v?.sku ?? ""} ${p?.name ?? ""}`,
          search
        )
      )
        continue;

      const qty = Number(ri.received_qty ?? 0);
      totalUnits += qty;

      rows.push({
        fecha: String(rec.received_at).slice(0, 16).replace("T", " "),
        recepcion: String(rec.receipt_number),
        oc: poNum,
        documento: `${rec.document_type} ${rec.document_number || "-"}`,
        proveedor: supName,
        bodega: locMap.get(String(rec.location_id)) ?? "Bodega",
        sku: v?.sku || "-",
        producto: p?.name ?? "Producto",
        lote: String(ri.lot_code || "-"),
        vencimiento: ri.expiration_date ? String(ri.expiration_date) : "-",
        cantidad: qty,
        costo_u: Number(ri.unit_cost ?? 0),
      });
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "fecha", label: "Fecha", widthWeight: 1.1 },
        { key: "oc", label: "OC", widthWeight: 1.0 },
        { key: "documento", label: "Documento", widthWeight: 1.1 },
        { key: "proveedor", label: "Proveedor", widthWeight: 1.4 },
        { key: "bodega", label: "Bodega", widthWeight: 1.0 },
        { key: "sku", label: "SKU", widthWeight: 0.9 },
        { key: "producto", label: "Producto", widthWeight: 1.8 },
        { key: "lote", label: "Lote", widthWeight: 1.1 },
        { key: "vencimiento", label: "Venc.", widthWeight: 0.9 },
        { key: "cantidad", label: "Cant.", widthWeight: 0.6 },
        { key: "costo_u", label: "Costo U.", widthWeight: 0.8 },
      ],
      rows,
      summary: [
        { label: "Líneas recepcionadas", value: String(rows.length) },
        { label: "Unidades ingresadas", value: String(round2(totalUnits)) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 15. FACTURAS DE PROVEEDORES Y CONTROL DE PAGOS POR VENCIMIENTO
  // ---------------------------------------------------------------------------
  if (reportKey === "supplier_invoices_ap") {
    let q = supabase
      .from("supplier_invoices")
      .select("*")
      .eq("organization_id", orgId)
      .order("due_date", { ascending: true })
      .limit(1000);
    if (fromDate) q = q.gte("due_date", fromDate);
    if (toDate) q = q.lte("due_date", toDate);

    const [{ data: invs }, { data: sups }] = await Promise.all([
      q,
      supabase.from("suppliers").select("id, name").eq("organization_id", orgId),
    ]);
    const supMap = new Map((sups ?? []).map((s) => [String(s.id), String(s.name)]));
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const rows: Record<string, string | number>[] = [];
    let sumTotal = 0;
    let sumPaid = 0;
    let sumBalance = 0;

    for (const inv of invs ?? []) {
      const supName = supMap.get(String(inv.supplier_id)) ?? "Proveedor";
      if (!matchesSearch(`${inv.invoice_number} ${supName}`, search)) continue;
      const total = Number(inv.total_amount ?? 0);
      const paid = Number(inv.paid_amount ?? 0);
      const balance = Math.max(0, round2(total - paid));
      const due = new Date(`${String(inv.due_date)}T00:00:00`);
      const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
      const rawSt = inv.payment_status as SupplierInvoicePaymentStatus;
      const effSt: SupplierInvoicePaymentStatus =
        rawSt !== "paid" && rawSt !== "canceled" && days < 0 ? "overdue" : rawSt;

      if (statusFilter && effSt !== statusFilter) continue;
      if (effSt !== "canceled") {
        sumTotal += total;
        sumPaid += paid;
        sumBalance += balance;
      }

      rows.push({
        factura: String(inv.invoice_number),
        tipo: String(inv.invoice_type),
        proveedor: supName,
        emision: String(inv.issue_date),
        vencimiento: String(inv.due_date),
        dias: effSt === "paid" ? "Pagada" : days,
        estado: INVOICE_STATUS_LABELS[effSt] ?? effSt,
        total,
        pagado: paid,
        saldo: balance,
      });
    }

    return {
      key: reportKey,
      title: meta.title,
      subtitle,
      generatedAt,
      columns: [
        { key: "factura", label: "N° Factura", widthWeight: 1.2 },
        { key: "tipo", label: "Tipo", widthWeight: 0.9 },
        { key: "proveedor", label: "Proveedor", widthWeight: 2.0 },
        { key: "emision", label: "Emisión", widthWeight: 1.0 },
        { key: "vencimiento", label: "Vencimiento", widthWeight: 1.0 },
        { key: "dias", label: "Días", widthWeight: 0.7 },
        { key: "estado", label: "Estado", widthWeight: 1.2 },
        { key: "total", label: `Total (${currency})`, widthWeight: 1.0 },
        { key: "pagado", label: "Pagado", widthWeight: 1.0 },
        { key: "saldo", label: "Saldo Pend.", widthWeight: 1.0 },
      ],
      rows,
      summary: [
        { label: "Facturas", value: String(rows.length) },
        { label: "Total facturado", value: fmtMoney(sumTotal, currency) },
        { label: "Total pagado", value: fmtMoney(sumPaid, currency) },
        { label: "Saldo por pagar", value: fmtMoney(sumBalance, currency) },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // 14. DIRECTORIO Y VOLUMEN POR PROVEEDOR
  // ---------------------------------------------------------------------------
  const [{ data: sups }, { data: pos }] = await Promise.all([
    supabase
      .from("suppliers")
      .select("*")
      .eq("organization_id", orgId)
      .order("name", { ascending: true }),
    supabase
      .from("purchase_orders")
      .select("supplier_id, status, total_amount")
      .eq("organization_id", orgId)
      .neq("status", "canceled"),
  ]);

  const stats = new Map<string, { count: number; total: number }>();
  for (const po of pos ?? []) {
    const sid = String(po.supplier_id);
    const cur = stats.get(sid) ?? { count: 0, total: 0 };
    cur.count++;
    cur.total += Number(po.total_amount ?? 0);
    stats.set(sid, cur);
  }

  const rows: Record<string, string | number>[] = [];
  let sumPurchased = 0;

  for (const s of sups ?? []) {
    if (!matchesSearch(`${s.name} ${s.tax_id} ${s.contact_name} ${s.email}`, search))
      continue;
    const st = stats.get(String(s.id)) ?? { count: 0, total: 0 };
    sumPurchased += st.total;
    rows.push({
      rut: String(s.tax_id || "-"),
      proveedor: String(s.name),
      contacto: String(s.contact_name || "-"),
      email: String(s.email || "-"),
      telefono: String(s.phone || "-"),
      condiciones: String(s.payment_terms || "-"),
      estado: s.active ? "Activo" : "Inactivo",
      ordenes: st.count,
      monto_total: round2(st.total),
    });
  }

  return {
    key: "suppliers_directory",
    title: meta.title,
    subtitle,
    generatedAt,
    columns: [
      { key: "rut", label: "RUT / ID Fiscal", widthWeight: 1.1 },
      { key: "proveedor", label: "Proveedor", widthWeight: 2.0 },
      { key: "contacto", label: "Contacto", widthWeight: 1.4 },
      { key: "email", label: "Email", widthWeight: 1.6 },
      { key: "telefono", label: "Teléfono", widthWeight: 1.1 },
      { key: "condiciones", label: "Condiciones", widthWeight: 1.0 },
      { key: "estado", label: "Estado", widthWeight: 0.7 },
      { key: "ordenes", label: "OCs", widthWeight: 0.6 },
      { key: "monto_total", label: `Total (${currency})`, widthWeight: 1.1 },
    ],
    rows,
    summary: [
      { label: "Proveedores registrados", value: String(rows.length) },
      { label: "Volumen comprado", value: fmtMoney(sumPurchased, currency) },
    ],
  };
}
