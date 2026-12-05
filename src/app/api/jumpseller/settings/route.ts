import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  ensureJumpsellerDefaults,
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

const updateSettingsSchema = z.object({
  action: z.literal("update_settings"),
  store_name: z.string().trim().min(2).max(120).optional(),
  expiration_alert_days: z
    .array(z.coerce.number().int().min(1).max(730))
    .min(1)
    .max(10)
    .optional(),
  default_min_stock: z.coerce.number().min(0).max(999999).optional(),
  fefo_strict: z.boolean().optional(),
  stock_diff_alert_threshold: z.coerce.number().min(0).max(999999).optional(),
  notify_email: z.boolean().optional(),
  notify_whatsapp: z.boolean().optional(),
  notification_recipients: z.array(z.string().trim().max(160)).max(20).optional(),
});

const assignRoleSchema = z.object({
  action: z.literal("assign_role"),
  user_id: z.string().uuid(),
  role: z.enum([
    "admin",
    "inventory_manager",
    "purchasing",
    "sales_ops",
    "management",
  ]),
});

const updateSyncModeSchema = z.object({
  action: z.literal("update_sync_mode"),
  sync_mode: z.enum(["read_only", "intranet_authoritative"]),
  confirm: z.literal(true),
});

const payloadSchema = z.discriminatedUnion("action", [
  updateSettingsSchema,
  assignRoleSchema,
  updateSyncModeSchema,
]);

export async function PATCH(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!hasJumpsellerRole(auth.session.jumpsellerRole, ["admin"])) {
    return NextResponse.json(
      {
        error:
          "Solo el rol Administrador del módulo puede modificar configuración o permisos.",
      },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Datos inválidos." },
      { status: 400 }
    );
  }

  const orgId = auth.session.organizationId;
  const supabase = await createServerSupabaseClient();
  const nowIso = new Date().toISOString();

  if (parsed.data.action === "assign_role") {
    const { user_id, role } = parsed.data;

    // Verificar que el usuario pertenezca a la misma empresa
    const adminClient = createAdminSupabaseClient();
    const { data: targetProfile } = await adminClient
      .from("profiles")
      .select("id, organization_id, full_name, role")
      .eq("id", user_id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (!targetProfile) {
      return NextResponse.json(
        { error: "El usuario seleccionado no pertenece a esta empresa." },
        { status: 404 }
      );
    }

    const { error } = await supabase.from("jumpseller_user_roles").upsert(
      {
        organization_id: orgId,
        user_id,
        role,
        assigned_by: auth.session.userId,
        updated_at: nowIso,
      },
      { onConflict: "organization_id,user_id" }
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await supabase.from("inventory_audit_logs").insert({
      organization_id: orgId,
      actor_id: auth.session.userId,
      action: "assign_jumpseller_role",
      entity_type: "jumpseller_user_roles",
      entity_id: user_id,
      after_data: { user_id, role, full_name: targetProfile.full_name },
    });

    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "update_sync_mode") {
    const { store } = await ensureJumpsellerDefaults(orgId, true);
    const prevMode = store.sync_mode;

    const { error } = await supabase
      .from("jumpseller_stores")
      .update({
        sync_mode: parsed.data.sync_mode,
        updated_at: nowIso,
      })
      .eq("id", store.id)
      .eq("organization_id", orgId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await supabase.from("inventory_audit_logs").insert({
      organization_id: orgId,
      actor_id: auth.session.userId,
      action: "update_sync_mode",
      entity_type: "jumpseller_store",
      entity_id: store.id,
      before_data: { sync_mode: prevMode },
      after_data: { sync_mode: parsed.data.sync_mode },
    });

    return NextResponse.json({ ok: true, sync_mode: parsed.data.sync_mode });
  }

  // update_settings
  const { store, settings: beforeSettings } = await ensureJumpsellerDefaults(
    orgId,
    true
  );

  const { store_name, action: _a, ...settingFields } = parsed.data;
  void _a;

  if (store_name && store.id) {
    await supabase
      .from("jumpseller_stores")
      .update({ store_name, updated_at: nowIso })
      .eq("id", store.id)
      .eq("organization_id", orgId);
  }

  const sortedAlertDays = settingFields.expiration_alert_days
    ? Array.from(new Set(settingFields.expiration_alert_days)).sort(
        (a, b) => b - a
      )
    : undefined;

  const updatePayload = {
    ...settingFields,
    ...(sortedAlertDays ? { expiration_alert_days: sortedAlertDays } : {}),
    updated_by: auth.session.userId,
    updated_at: nowIso,
  };

  const { data: updatedSettings, error } = await supabase
    .from("inventory_settings")
    .upsert(
      {
        organization_id: orgId,
        ...updatePayload,
      },
      { onConflict: "organization_id" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await supabase.from("inventory_audit_logs").insert({
    organization_id: orgId,
    actor_id: auth.session.userId,
    action: "update_inventory_settings",
    entity_type: "inventory_settings",
    entity_id: String(updatedSettings?.id ?? orgId),
    before_data: beforeSettings,
    after_data: updatePayload,
  });

  return NextResponse.json({ ok: true, settings: updatedSettings });
}
