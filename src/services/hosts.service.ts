import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AllowedHostType, AllowedModuleHost } from "@/types/modules";

/**
 * Obtiene la lista de hostnames activos autorizados en Supabase (public.allowed_module_hosts).
 */
export async function getActiveAllowedHostnames(
  hostType?: "HTML" | "PDF"
): Promise<string[]> {
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("allowed_module_hosts")
    .select("hostname, host_type")
    .eq("active", true);

  if (hostType) {
    query = query.in("host_type", [hostType, "ALL"]);
  }

  const { data } = await query;
  return (data ?? []).map((row) => row.hostname.toLowerCase());
}

/**
 * Obtiene el listado completo de dominios configurados para administración.
 */
export async function getAllAllowedHosts(): Promise<AllowedModuleHost[]> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("allowed_module_hosts")
    .select("*")
    .order("active", { ascending: false })
    .order("hostname", { ascending: true });

  return (data as AllowedModuleHost[]) ?? [];
}

/**
 * Autoriza (inserta o reactiva) un hostname en public.allowed_module_hosts.
 */
export async function upsertAllowedModuleHost(params: {
  hostname: string;
  hostType: AllowedHostType;
  actorId: string;
  notes?: string;
}): Promise<{ ok: true; host: AllowedModuleHost } | { ok: false; error: string }> {
  const supabase = await createServerSupabaseClient();
  const normalized = params.hostname.trim().toLowerCase();

  const { data: existing } = await supabase
    .from("allowed_module_hosts")
    .select("*")
    .eq("hostname", normalized)
    .maybeSingle();

  if (existing) {
    const nextType: AllowedHostType =
      existing.host_type === params.hostType || existing.host_type === "ALL"
        ? (existing.host_type as AllowedHostType)
        : "ALL";

    const { data, error } = await supabase
      .from("allowed_module_hosts")
      .update({
        active: true,
        host_type: nextType,
        notes: params.notes || existing.notes,
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (error || !data) {
      return { ok: false, error: "No fue posible reactivar el dominio autorizado." };
    }
    return { ok: true, host: data as AllowedModuleHost };
  }

  const { data, error } = await supabase
    .from("allowed_module_hosts")
    .insert({
      hostname: normalized,
      host_type: params.hostType,
      notes: params.notes || "",
      active: true,
      created_by: params.actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    return { ok: false, error: "No fue posible registrar el dominio autorizado." };
  }

  return { ok: true, host: data as AllowedModuleHost };
}
