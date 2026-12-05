import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type { SupplierItem } from "@/types/jumpseller";

const createSupplierSchema = z.object({
  tax_id: z.string().trim().max(40).optional().default(""),
  name: z.string().trim().min(2, "Ingresa el nombre o razón social.").max(180),
  contact_name: z.string().trim().max(120).optional().default(""),
  email: z.string().trim().max(140).optional().default(""),
  phone: z.string().trim().max(50).optional().default(""),
  address: z.string().trim().max(240).optional().default(""),
  payment_terms: z.string().trim().max(80).optional().default("30 días"),
  notes: z.string().trim().max(500).optional().default(""),
});

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const orgId = auth.session.organizationId;
  const url = new URL(request.url);
  const search = (url.searchParams.get("search") || "").trim().toLowerCase();
  const includeInactive = url.searchParams.get("includeInactive") === "true";

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("suppliers")
    .select("*")
    .eq("organization_id", orgId)
    .order("name", { ascending: true });

  if (!includeInactive) {
    query = query.eq("active", true);
  }

  const [{ data: supRows, error }, { data: poRows }] = await Promise.all([
    query,
    supabase
      .from("purchase_orders")
      .select("supplier_id, status, total_amount")
      .eq("organization_id", orgId)
      .neq("status", "canceled"),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const statsBySup = new Map<string, { count: number; total: number }>();
  for (const po of poRows ?? []) {
    const sid = String(po.supplier_id);
    const cur = statsBySup.get(sid) ?? { count: 0, total: 0 };
    cur.count++;
    cur.total += Number(po.total_amount ?? 0);
    statsBySup.set(sid, cur);
  }

  const suppliers: SupplierItem[] = (supRows ?? [])
    .map((s) => {
      const id = String(s.id);
      const st = statsBySup.get(id);
      return {
        id,
        organization_id: String(s.organization_id),
        tax_id: String(s.tax_id ?? ""),
        name: String(s.name),
        contact_name: String(s.contact_name ?? ""),
        email: String(s.email ?? ""),
        phone: String(s.phone ?? ""),
        address: String(s.address ?? ""),
        payment_terms: String(s.payment_terms ?? "30 días"),
        notes: String(s.notes ?? ""),
        active: Boolean(s.active),
        orders_count: st?.count ?? 0,
        total_purchased: Math.round((st?.total ?? 0) * 100) / 100,
        created_at: String(s.created_at),
      };
    })
    .filter((s) => {
      if (!search) return true;
      const hay = `${s.name} ${s.tax_id} ${s.contact_name} ${s.email} ${s.phone}`.toLowerCase();
      return hay.includes(search);
    });

  return NextResponse.json({ suppliers });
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
      { error: "No cuentas con permisos para registrar proveedores." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createSupplierSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: created, error } = await supabase
    .from("suppliers")
    .insert({
      organization_id: orgId,
      ...parsed.data,
      created_by: auth.session.userId,
    })
    .select("*")
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || "No se pudo crear el proveedor." },
      { status: 400 }
    );
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "create_supplier",
    entity_type: "supplier",
    entity_id: String(created.id),
    after_data: parsed.data,
  });

  return NextResponse.json({ ok: true, supplier: created }, { status: 201 });
}
