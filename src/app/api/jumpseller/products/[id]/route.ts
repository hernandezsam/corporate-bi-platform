import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import type {
  InventoryBalance,
  JumpsellerProduct,
  JumpsellerProductWithVariants,
  JumpsellerVariant,
} from "@/types/jumpseller";

const uuidSchema = z.string().uuid();

const updateVariantCorporateSchema = z.object({
  variant_id: z.string().uuid(),
  min_stock: z.coerce.number().min(0).max(999999).optional(),
  track_lots: z.boolean().optional(),
  cost: z.coerce.number().min(0).max(999999999).nullable().optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de producto inválido." }, { status: 400 });
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();

  const { data: prodRow, error: prodErr } = await supabase
    .from("jumpseller_products")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (prodErr || !prodRow) {
    return NextResponse.json(
      { error: "Producto no encontrado." },
      { status: 404 }
    );
  }

  const [{ data: varRows }, { data: locRows }] = await Promise.all([
    supabase
      .from("jumpseller_variants")
      .select("*")
      .eq("product_id", id)
      .eq("organization_id", orgId)
      .eq("active", true)
      .order("is_default", { ascending: false })
      .order("option_summary", { ascending: true }),
    supabase
      .from("inventory_locations")
      .select("id, name, code")
      .eq("organization_id", orgId),
  ]);

  const variantIds = (varRows ?? []).map((v) => String(v.id));
  const { data: balRows } =
    variantIds.length > 0
      ? await supabase
          .from("inventory_balances")
          .select("*")
          .eq("organization_id", orgId)
          .in("variant_id", variantIds)
      : { data: [] };

  const locMap = new Map(
    (locRows ?? []).map((l) => [
      String(l.id),
      { name: String(l.name), code: String(l.code) },
    ])
  );

  const balancesByVariant = new Map<string, InventoryBalance[]>();
  for (const b of balRows ?? []) {
    const vid = String(b.variant_id);
    const loc = locMap.get(String(b.location_id));
    const avail = Number(b.available_qty ?? 0);
    const pub = Number(b.published_qty ?? 0);
    const entry: InventoryBalance = {
      id: String(b.id),
      organization_id: String(b.organization_id),
      variant_id: vid,
      location_id: String(b.location_id),
      location_name: loc?.name ?? "Bodega Principal",
      location_code: loc?.code ?? "PRINCIPAL",
      physical_qty: Number(b.physical_qty ?? 0),
      reserved_qty: Number(b.reserved_qty ?? 0),
      blocked_qty: Number(b.blocked_qty ?? 0),
      available_qty: avail,
      published_qty: pub,
      stock_diff: avail - pub,
      last_reconciled_at: b.last_reconciled_at
        ? String(b.last_reconciled_at)
        : null,
    };
    const arr = balancesByVariant.get(vid) ?? [];
    arr.push(entry);
    balancesByVariant.set(vid, arr);
  }

  const variants: JumpsellerVariant[] = (varRows ?? []).map((v) => {
    const vid = String(v.id);
    const vBal = balancesByVariant.get(vid) ?? [];
    const physical = vBal.reduce((s, b) => s + b.physical_qty, 0);
    const reserved = vBal.reduce((s, b) => s + b.reserved_qty, 0);
    const blocked = vBal.reduce((s, b) => s + b.blocked_qty, 0);
    const available = vBal.reduce((s, b) => s + b.available_qty, 0);
    const published =
      vBal.length > 0
        ? vBal.reduce((s, b) => s + b.published_qty, 0)
        : Number(v.published_stock ?? 0);

    return {
      id: vid,
      organization_id: String(v.organization_id),
      store_id: String(v.store_id),
      product_id: String(v.product_id),
      jumpseller_variant_id:
        v.jumpseller_variant_id !== null
          ? Number(v.jumpseller_variant_id)
          : null,
      is_default: Boolean(v.is_default),
      sku: String(v.sku ?? ""),
      barcode: String(v.barcode ?? ""),
      option_summary: String(v.option_summary ?? "Estándar"),
      options_json: Array.isArray(v.options_json) ? v.options_json : [],
      price: Number(v.price ?? 0),
      compare_at_price:
        v.compare_at_price !== null ? Number(v.compare_at_price) : null,
      cost: v.cost !== null ? Number(v.cost) : null,
      published_stock: Number(v.published_stock ?? 0),
      stock_unlimited: Boolean(v.stock_unlimited),
      min_stock: Number(v.min_stock ?? 0),
      track_lots: Boolean(v.track_lots),
      active: Boolean(v.active),
      synced_at: String(v.synced_at),
      balances: vBal,
      totals: {
        physical_qty: physical,
        reserved_qty: reserved,
        blocked_qty: blocked,
        available_qty: available,
        published_qty: published,
        stock_diff: available - published,
      },
    };
  });

  const base = prodRow as unknown as JumpsellerProduct;
  const physical = variants.reduce(
    (s, v) => s + (v.totals?.physical_qty ?? 0),
    0
  );
  const reserved = variants.reduce(
    (s, v) => s + (v.totals?.reserved_qty ?? 0),
    0
  );
  const blocked = variants.reduce((s, v) => s + (v.totals?.blocked_qty ?? 0), 0);
  const available = variants.reduce(
    (s, v) => s + (v.totals?.available_qty ?? 0),
    0
  );
  const published =
    variants.length > 0
      ? variants.reduce((s, v) => s + (v.totals?.published_qty ?? 0), 0)
      : Number(base.published_stock ?? 0);

  const product: JumpsellerProductWithVariants = {
    ...base,
    price: Number(base.price ?? 0),
    compare_at_price:
      base.compare_at_price !== null ? Number(base.compare_at_price) : null,
    cost: base.cost !== null ? Number(base.cost) : null,
    published_stock: Number(base.published_stock ?? 0),
    variants,
    summary: {
      variants_count: variants.length,
      physical_qty: physical,
      reserved_qty: reserved,
      blocked_qty: blocked,
      available_qty: available,
      published_qty: published,
      stock_diff: available - published,
      has_low_stock: variants.some((v) => {
        const eff =
          (v.totals?.physical_qty ?? 0) > 0
            ? v.totals?.available_qty ?? 0
            : v.totals?.published_qty ?? 0;
        return eff > 0 && v.min_stock > 0 && eff <= v.min_stock;
      }),
      has_out_of_stock: variants.some((v) => {
        const eff =
          (v.totals?.physical_qty ?? 0) > 0
            ? v.totals?.available_qty ?? 0
            : v.totals?.published_qty ?? 0;
        return eff <= 0;
      }),
    },
  };

  return NextResponse.json({ product });
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      {
        error:
          "Solo Administrador o Encargado de inventario pueden editar parámetros corporativos de variantes.",
      },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateVariantCorporateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();
  const { variant_id, ...updates } = parsed.data;

  const { data: beforeRow } = await supabase
    .from("jumpseller_variants")
    .select("id, min_stock, track_lots, cost")
    .eq("id", variant_id)
    .eq("product_id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!beforeRow) {
    return NextResponse.json(
      { error: "Variante no encontrada." },
      { status: 404 }
    );
  }

  const { data: updated, error } = await supabase
    .from("jumpseller_variants")
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq("id", variant_id)
    .eq("organization_id", orgId)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || "No se pudo actualizar la variante." },
      { status: 400 }
    );
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "update_variant_corporate_config",
    entity_type: "jumpseller_variant",
    entity_id: variant_id,
    before_data: beforeRow,
    after_data: updates,
  });

  return NextResponse.json({ ok: true, variant: updated });
}
