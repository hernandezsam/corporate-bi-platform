import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type {
  PurchaseOrderStatus,
  PurchaseOrderSummary,
} from "@/types/jumpseller";

const createPoSchema = z.object({
  supplier_id: z.string().uuid("Selecciona un proveedor."),
  location_id: z.string().uuid("Selecciona una bodega de destino."),
  po_number: z.string().trim().max(40).optional().default(""),
  status: z.enum(["draft", "sent"]).optional().default("sent"),
  order_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
    .optional(),
  expected_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  tax_amount: z.coerce.number().min(0).max(999999999).optional().default(0),
  notes: z.string().trim().max(500).optional().default(""),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid("Variante inválida."),
        ordered_qty: z.coerce.number().positive("Cantidad debe ser mayor a 0."),
        unit_cost: z.coerce.number().min(0, "Costo inválido."),
        notes: z.string().trim().max(200).optional().default(""),
      })
    )
    .min(1, "Agrega al menos un producto a la orden de compra."),
});

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const status = (url.searchParams.get("status") || "ALL").trim();
  const supplierId = (url.searchParams.get("supplierId") || "ALL").trim();

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("purchase_orders")
    .select("*")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(250);

  if (status !== "ALL") query = query.eq("status", status);
  if (supplierId !== "ALL") query = query.eq("supplier_id", supplierId);

  const [{ data: poRows, error }, { data: supRows }, { data: locRows }] =
    await Promise.all([
      query,
      supabase
        .from("suppliers")
        .select("id, name")
        .eq("organization_id", orgId),
      supabase
        .from("inventory_locations")
        .select("id, name")
        .eq("organization_id", orgId),
    ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const poIds = (poRows ?? []).map((p) => String(p.id));
  const [{ data: itemRows }, { data: recRows }] =
    poIds.length > 0
      ? await Promise.all([
          supabase
            .from("purchase_order_items")
            .select("purchase_order_id, ordered_qty, received_qty, sku, product_name")
            .eq("organization_id", orgId)
            .in("purchase_order_id", poIds),
          supabase
            .from("purchase_receipts")
            .select("id, purchase_order_id")
            .eq("organization_id", orgId)
            .in("purchase_order_id", poIds),
        ])
      : [{ data: [] }, { data: [] }];

  const supMap = new Map(
    (supRows ?? []).map((s) => [String(s.id), String(s.name)])
  );
  const locMap = new Map(
    (locRows ?? []).map((l) => [String(l.id), String(l.name)])
  );

  const statsByPo = new Map<
    string,
    { count: number; ordered: number; received: number; search: string }
  >();
  for (const it of itemRows ?? []) {
    const pid = String(it.purchase_order_id);
    const cur = statsByPo.get(pid) ?? {
      count: 0,
      ordered: 0,
      received: 0,
      search: "",
    };
    cur.count++;
    cur.ordered += Number(it.ordered_qty ?? 0);
    cur.received += Number(it.received_qty ?? 0);
    cur.search += ` ${it.sku ?? ""} ${it.product_name ?? ""}`;
    statsByPo.set(pid, cur);
  }

  const receiptsByPo = new Map<string, number>();
  for (const r of recRows ?? []) {
    const pid = String(r.purchase_order_id);
    receiptsByPo.set(pid, (receiptsByPo.get(pid) ?? 0) + 1);
  }

  const orders: PurchaseOrderSummary[] = (poRows ?? [])
    .map((po) => {
      const id = String(po.id);
      const st = statsByPo.get(id);
      return {
        id,
        organization_id: String(po.organization_id),
        supplier_id: String(po.supplier_id),
        supplier_name: supMap.get(String(po.supplier_id)) ?? "Proveedor",
        location_id: String(po.location_id),
        location_name: locMap.get(String(po.location_id)) ?? "Bodega Principal",
        po_number: String(po.po_number),
        status: po.status as PurchaseOrderStatus,
        order_date: String(po.order_date),
        expected_date: po.expected_date ? String(po.expected_date) : null,
        currency: String(po.currency ?? "CLP"),
        subtotal: Number(po.subtotal ?? 0),
        tax_amount: Number(po.tax_amount ?? 0),
        total_amount: Number(po.total_amount ?? 0),
        notes: String(po.notes ?? ""),
        items_count: st?.count ?? 0,
        ordered_units: st?.ordered ?? 0,
        received_units: st?.received ?? 0,
        receipts_count: receiptsByPo.get(id) ?? 0,
        created_at: String(po.created_at),
      };
    })
    .filter((po) => {
      if (!search) return true;
      const st = statsByPo.get(po.id);
      const hay = `${po.po_number} ${po.supplier_name} ${po.location_name} ${st?.search ?? ""}`.toLowerCase();
      return hay.includes(search);
    });

  const summary = {
    total: orders.length,
    pending: orders.filter((o) => o.status === "draft" || o.status === "sent")
      .length,
    partial: orders.filter((o) => o.status === "partial").length,
    received: orders.filter((o) => o.status === "received").length,
    total_amount: Math.round(
      orders
        .filter((o) => o.status !== "canceled")
        .reduce((s, o) => s + o.total_amount, 0) * 100
    ) / 100,
  };

  return NextResponse.json({ orders, summary });
}

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "purchasing",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      { error: "No cuentas con permisos para crear órdenes de compra." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createPoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, true);
  const supabase = await createServerSupabaseClient();

  const variantIds = Array.from(new Set(d.items.map((i) => i.variant_id)));
  const { data: varRows } = await supabase
    .from("jumpseller_variants")
    .select("id, sku, option_summary, product_id")
    .eq("organization_id", orgId)
    .in("id", variantIds);

  const prodIds = Array.from(
    new Set((varRows ?? []).map((v) => String(v.product_id)))
  );
  const { data: prodRows } =
    prodIds.length > 0
      ? await supabase
          .from("jumpseller_products")
          .select("id, name")
          .eq("organization_id", orgId)
          .in("id", prodIds)
      : { data: [] };

  const prodMap = new Map(
    (prodRows ?? []).map((p) => [String(p.id), String(p.name)])
  );
  const varMap = new Map(
    (varRows ?? []).map((v) => [
      String(v.id),
      {
        sku: String(v.sku ?? ""),
        option: String(v.option_summary ?? "Estándar"),
        productName: prodMap.get(String(v.product_id)) ?? "Producto",
      },
    ])
  );

  for (const it of d.items) {
    if (!varMap.has(it.variant_id)) {
      return NextResponse.json(
        { error: "Una de las variantes seleccionadas no existe en esta empresa." },
        { status: 400 }
      );
    }
  }

  const subtotal =
    Math.round(
      d.items.reduce((sum, it) => sum + it.ordered_qty * it.unit_cost, 0) * 100
    ) / 100;
  const totalAmount = Math.round((subtotal + d.tax_amount) * 100) / 100;

  const poNumber =
    d.po_number ||
    `OC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

  const { data: po, error: poErr } = await supabase
    .from("purchase_orders")
    .insert({
      organization_id: orgId,
      store_id: store.id,
      supplier_id: d.supplier_id,
      location_id: d.location_id,
      po_number: poNumber,
      status: d.status,
      order_date: d.order_date ?? new Date().toISOString().slice(0, 10),
      expected_date: d.expected_date || null,
      currency: store.currency || "CLP",
      subtotal,
      tax_amount: d.tax_amount,
      total_amount: totalAmount,
      notes: d.notes,
      created_by: auth.session.userId,
    })
    .select("*")
    .single();

  if (poErr || !po) {
    return NextResponse.json(
      { error: poErr?.message || "No se pudo crear la orden de compra." },
      { status: 400 }
    );
  }

  const itemsToInsert = d.items.map((it) => {
    const meta = varMap.get(it.variant_id)!;
    return {
      organization_id: orgId,
      purchase_order_id: po.id,
      variant_id: it.variant_id,
      sku: meta.sku,
      product_name: meta.productName,
      variant_option: meta.option,
      ordered_qty: it.ordered_qty,
      unit_cost: it.unit_cost,
      notes: it.notes,
    };
  });

  const { error: itemsErr } = await supabase
    .from("purchase_order_items")
    .insert(itemsToInsert);

  if (itemsErr) {
    return NextResponse.json({ error: itemsErr.message }, { status: 400 });
  }

  if (d.status === "sent") {
    await supabase.from("inventory_alerts").insert({
      organization_id: orgId,
      alert_type: "pending_receipt",
      severity: "info",
      location_id: d.location_id,
      reference_id: String(po.id),
      title: `Orden de compra pendiente de recepción: ${poNumber}`,
      message: `OC ${poNumber} emitida por ${d.items.length} ítem(s). Fecha estimada: ${d.expected_date ?? "Sin fecha"}.`,
      dedupe_key: `pending_receipt:${po.id}`,
      status: "open",
    });
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "create_purchase_order",
    entity_type: "purchase_order",
    entity_id: String(po.id),
    after_data: { po_number: poNumber, items_count: d.items.length, total_amount: totalAmount },
  });

  return NextResponse.json({ ok: true, purchase_order: po }, { status: 201 });
}
