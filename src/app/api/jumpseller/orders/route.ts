import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import type {
  OrderPreparationStatus,
  SalesOrderSummary,
} from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const statusEnum = (url.searchParams.get("status") || "ALL").trim().toLowerCase();
  const prepStatus = (url.searchParams.get("prepStatus") || "ALL").trim();
  const fromDate = (url.searchParams.get("from") || "").trim();
  const toDate = (url.searchParams.get("to") || "").trim();

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("sales_orders")
    .select("*")
    .eq("organization_id", orgId)
    .order("order_date", { ascending: false })
    .limit(300);

  if (statusEnum !== "all") {
    query = query.eq("status_enum", statusEnum);
  }
  if (prepStatus !== "ALL") {
    query = query.eq("preparation_status", prepStatus);
  }
  if (fromDate) {
    query = query.gte("order_date", `${fromDate}T00:00:00.000Z`);
  }
  if (toDate) {
    query = query.lte("order_date", `${toDate}T23:59:59.999Z`);
  }

  const { data: orderRows, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const orderIds = (orderRows ?? []).map((o) => String(o.id));
  const { data: itemRows } =
    orderIds.length > 0
      ? await supabase
          .from("sales_order_items")
          .select(
            "sales_order_id, sku, product_name, quantity, allocated_qty, dispatched_qty"
          )
          .eq("organization_id", orgId)
          .in("sales_order_id", orderIds)
      : { data: [] };

  const statsByOrder = new Map<
    string,
    {
      count: number;
      units: number;
      allocated: number;
      dispatched: number;
      searchText: string;
    }
  >();

  for (const it of itemRows ?? []) {
    const oid = String(it.sales_order_id);
    const cur = statsByOrder.get(oid) ?? {
      count: 0,
      units: 0,
      allocated: 0,
      dispatched: 0,
      searchText: "",
    };
    cur.count++;
    cur.units += Number(it.quantity ?? 0);
    cur.allocated += Number(it.allocated_qty ?? 0);
    cur.dispatched += Number(it.dispatched_qty ?? 0);
    cur.searchText += ` ${it.sku ?? ""} ${it.product_name ?? ""}`;
    statsByOrder.set(oid, cur);
  }

  const orders: SalesOrderSummary[] = (orderRows ?? [])
    .map((o) => {
      const id = String(o.id);
      const st = statsByOrder.get(id);
      return {
        id,
        organization_id: String(o.organization_id),
        store_id: String(o.store_id),
        jumpseller_order_id: Number(o.jumpseller_order_id),
        order_number: String(o.order_number),
        order_date: String(o.order_date),
        customer_name: String(o.customer_name ?? ""),
        customer_email: String(o.customer_email ?? ""),
        customer_phone: String(o.customer_phone ?? ""),
        payment_status: String(o.payment_status ?? ""),
        status_enum: String(o.status_enum ?? "pending"),
        preparation_status: o.preparation_status as OrderPreparationStatus,
        fulfillment_status: String(o.fulfillment_status ?? ""),
        shipping_status: String(o.shipping_status ?? ""),
        shipping_method_name: String(o.shipping_method_name ?? ""),
        shipping_price: Number(o.shipping_price ?? 0),
        subtotal: Number(o.subtotal ?? 0),
        total_amount: Number(o.total_amount ?? 0),
        currency: String(o.currency ?? "CLP"),
        stock_reconciled: Boolean(o.stock_reconciled),
        restock_processed: Boolean(o.restock_processed),
        items_count: st?.count ?? 0,
        units_total: st?.units ?? 0,
        units_allocated: st?.allocated ?? 0,
        units_dispatched: st?.dispatched ?? 0,
        synced_at: String(o.synced_at),
      };
    })
    .filter((o) => {
      if (!search) return true;
      const st = statsByOrder.get(o.id);
      const hay = `${o.order_number} ${o.customer_name} ${o.customer_email} ${st?.searchText ?? ""}`.toLowerCase();
      return hay.includes(search);
    });

  const summary = {
    total: orders.length,
    paid_pending_prep: orders.filter(
      (o) =>
        o.status_enum === "paid" &&
        (o.preparation_status === "pending" ||
          o.preparation_status === "reserved")
    ).length,
    allocated: orders.filter((o) => o.preparation_status === "allocated").length,
    dispatched: orders.filter((o) => o.preparation_status === "dispatched")
      .length,
    canceled: orders.filter(
      (o) =>
        o.preparation_status === "canceled" ||
        o.status_enum === "canceled" ||
        o.status_enum === "abandoned"
    ).length,
  };

  return NextResponse.json({ orders, summary });
}
