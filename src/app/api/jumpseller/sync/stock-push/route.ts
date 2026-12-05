import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";
import { resolveStoreCredentials } from "@/lib/jumpseller/credentials";
import {
  updateJumpsellerProductStock,
  updateJumpsellerVariantStock,
} from "@/lib/jumpseller/client";
import { fetchAllOrgRows } from "@/lib/jumpseller/reports-engine";
import type { StockPushCandidate } from "@/types/jumpseller";

const pushSchema = z.object({
  confirm: z.literal(true, {
    errorMap: () => ({ message: "Se requiere confirmación explícita para publicar stock." }),
  }),
  variant_ids: z
    .array(z.string().uuid())
    .min(1, "Selecciona al menos una variante para publicar.")
    .max(100, "Máximo 100 variantes por lote controlado."),
});

async function computeCandidates(orgId: string): Promise<StockPushCandidate[]> {
  const supabase = await createServerSupabaseClient();
  const [products, variants, balances] = await Promise.all([
    fetchAllOrgRows<{
      id: string;
      jumpseller_product_id: number;
      name: string;
      stock_unlimited: boolean;
    }>(
      supabase,
      "jumpseller_products",
      orgId,
      "id, jumpseller_product_id, name, stock_unlimited"
    ),
    fetchAllOrgRows<{
      id: string;
      product_id: string;
      jumpseller_variant_id: number | null;
      is_default: boolean;
      sku: string;
      option_summary: string;
      published_stock: number;
      stock_unlimited: boolean;
      active: boolean;
    }>(
      supabase,
      "jumpseller_variants",
      orgId,
      "id, product_id, jumpseller_variant_id, is_default, sku, option_summary, published_stock, stock_unlimited, active"
    ),
    fetchAllOrgRows<{
      variant_id: string;
      physical_qty: number;
      reserved_qty: number;
      blocked_qty: number;
      available_qty: number;
      published_qty: number;
    }>(
      supabase,
      "inventory_balances",
      orgId,
      "variant_id, physical_qty, reserved_qty, blocked_qty, available_qty, published_qty"
    ),
  ]);

  const prodMap = new Map(products.map((p) => [p.id, p]));
  const balByVar = new Map<
    string,
    { phys: number; resv: number; blkd: number; avail: number; pub: number }
  >();

  for (const b of balances) {
    const cur = balByVar.get(b.variant_id) ?? {
      phys: 0,
      resv: 0,
      blkd: 0,
      avail: 0,
      pub: 0,
    };
    cur.phys += Number(b.physical_qty ?? 0);
    cur.resv += Number(b.reserved_qty ?? 0);
    cur.blkd += Number(b.blocked_qty ?? 0);
    cur.avail += Number(b.available_qty ?? 0);
    cur.pub += Number(b.published_qty ?? 0);
    balByVar.set(b.variant_id, cur);
  }

  const candidates: StockPushCandidate[] = [];
  for (const v of variants) {
    if (!v.active || v.stock_unlimited) continue;
    const p = prodMap.get(v.product_id);
    if (!p || p.stock_unlimited) continue;

    const bal = balByVar.get(v.id);
    const phys = bal?.phys ?? 0;
    const resv = bal?.resv ?? 0;
    const blkd = bal?.blkd ?? 0;
    const avail = bal?.avail ?? 0;
    const pub = bal ? bal.pub : Number(v.published_stock ?? 0);
    const targetPush = Math.max(0, Math.round(avail));
    const delta = targetPush - Math.round(pub);

    if (delta === 0) continue;

    candidates.push({
      variant_id: v.id,
      product_id: p.id,
      jumpseller_product_id: Number(p.jumpseller_product_id),
      jumpseller_variant_id:
        v.jumpseller_variant_id !== null ? Number(v.jumpseller_variant_id) : null,
      is_default: Boolean(v.is_default),
      product_name: p.name,
      variant_option: v.option_summary || "Estándar",
      sku: v.sku || "",
      physical_qty: phys,
      reserved_qty: resv,
      blocked_qty: blkd,
      available_qty: avail,
      published_qty: pub,
      target_push_qty: targetPush,
      delta,
    });
  }

  candidates.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return candidates;
}

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!hasJumpsellerRole(auth.session.jumpsellerRole, ["admin"])) {
    return NextResponse.json(
      { error: "Solo el Administrador puede previsualizar o publicar stock hacia Jumpseller." },
      { status: 403 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, false);
  const candidates = await computeCandidates(orgId);

  return NextResponse.json({
    sync_mode: store.sync_mode,
    total_differences: candidates.length,
    candidates: candidates.slice(0, 150),
  });
}

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!hasJumpsellerRole(auth.session.jumpsellerRole, ["admin"])) {
    return NextResponse.json(
      { error: "Solo el Administrador puede publicar stock hacia Jumpseller." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = pushSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Solicitud inválida." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const { store } = await ensureJumpsellerDefaults(orgId, false);

  if (store.sync_mode !== "intranet_authoritative") {
    return NextResponse.json(
      {
        error:
          "La tienda está en modo Solo Lectura. Cambia explícitamente la política a 'Intranet autoritativa' en Configuración antes de publicar stock.",
      },
      { status: 403 }
    );
  }

  const credentials = await resolveStoreCredentials(orgId, store.id);
  if (!credentials) {
    return NextResponse.json(
      { error: "No hay credenciales de Jumpseller configuradas para esta tienda." },
      { status: 503 }
    );
  }

  const allCandidates = await computeCandidates(orgId);
  const selectedSet = new Set(parsed.data.variant_ids);
  const toPush = allCandidates.filter((c) => selectedSet.has(c.variant_id));

  if (toPush.length === 0) {
    return NextResponse.json(
      { error: "Ninguna de las variantes seleccionadas presenta diferencias pendientes." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const startedAt = new Date().toISOString();

  const { data: syncLog } = await supabase
    .from("jumpseller_sync_logs")
    .insert({
      organization_id: orgId,
      store_id: store.id,
      sync_type: "stock_push",
      trigger_source: "manual",
      status: "running",
      triggered_by: auth.session.userId,
      started_at: startedAt,
    })
    .select("id")
    .single();

  let pushed = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const item of toPush) {
    try {
      if (item.jumpseller_variant_id && !item.is_default) {
        await updateJumpsellerVariantStock(
          credentials,
          item.jumpseller_product_id,
          item.jumpseller_variant_id,
          item.target_push_qty
        );
      } else {
        await updateJumpsellerProductStock(
          credentials,
          item.jumpseller_product_id,
          item.target_push_qty
        );
      }

      const nowIso = new Date().toISOString();
      await supabase
        .from("jumpseller_variants")
        .update({
          published_stock: item.target_push_qty,
          updated_at: nowIso,
        })
        .eq("id", item.variant_id)
        .eq("organization_id", orgId);

      // Actualizar published_qty en la ubicación por defecto o primera ubicación de esa variante
      const { data: balRows } = await supabase
        .from("inventory_balances")
        .select("id, available_qty")
        .eq("variant_id", item.variant_id)
        .eq("organization_id", orgId);

      for (const b of balRows ?? []) {
        await supabase
          .from("inventory_balances")
          .update({
            published_qty: Math.max(0, Math.round(Number(b.available_qty ?? 0))),
            last_reconciled_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", b.id);
      }

      pushed++;
    } catch (err) {
      failed++;
      errors.push(
        `${item.sku || item.product_name}: ${
          err instanceof Error ? err.message : "Error desconocido"
        }`
      );
    }
  }

  const finalStatus =
    failed === 0 ? "success" : pushed > 0 ? "partial" : "error";

  if (syncLog?.id) {
    await supabase
      .from("jumpseller_sync_logs")
      .update({
        status: finalStatus,
        items_processed: pushed,
        items_failed: failed,
        error_message: errors.slice(0, 5).join(" | "),
        details: {
          requested: toPush.length,
          pushed,
          failed,
        },
        finished_at: new Date().toISOString(),
      })
      .eq("id", syncLog.id);
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "jumpseller_controlled_stock_push",
    entity_type: "jumpseller_store",
    entity_id: store.id,
    after_data: { requested: toPush.length, pushed, failed, errors: errors.slice(0, 5) },
  });

  await supabase.rpc("jumpseller_refresh_lots_and_alerts", { p_org_id: orgId });

  return NextResponse.json({
    ok: failed === 0,
    pushed,
    failed,
    errors,
  });
}
