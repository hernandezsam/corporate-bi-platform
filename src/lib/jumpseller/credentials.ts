import crypto from "crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { JumpsellerCredentialsStatus } from "@/types/jumpseller";

/**
 * Almacén seguro de credenciales por empresa/tienda Jumpseller (SOLO SERVIDOR).
 * - Cifrado autenticado AES-256-GCM antes de persistir en public.jumpseller_store_credentials.
 * - La tabla tiene RLS sin políticas para anon/authenticated y permisos revocados,
 *   siendo accesible únicamente mediante service_role tras validar rol admin + organization_id.
 * - NUNCA retorna credenciales en texto plano al navegador.
 */

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;

export interface JumpsellerResolvedCredentials {
  login: string;
  authtoken: string;
  hooksToken: string | null;
  source: "store_encrypted" | "env";
  loginHint: string;
}

function getEncryptionKey(): Buffer {
  if (typeof window !== "undefined") {
    throw new Error(
      "Error de seguridad: el cifrado de credenciales solo puede ejecutarse en servidor."
    );
  }
  const secretSource =
    process.env.JUMPSELLER_CREDENTIALS_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!secretSource) {
    throw new Error(
      "Falta JUMPSELLER_CREDENTIALS_KEY o SUPABASE_SERVICE_ROLE_KEY en el servidor para cifrar credenciales."
    );
  }

  return crypto
    .createHash("sha256")
    .update(`findex:jumpseller:creds:v1:${secretSource}`)
    .digest();
}

function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Formato de credencial cifrada inválido.");
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");

  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskLoginHint(login: string): string {
  const clean = login.trim();
  if (clean.length <= 4) return "••••";
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  return `${clean.slice(0, 3)}••••${clean.slice(-3)}`;
}

function getEnvCredentials(): JumpsellerResolvedCredentials | null {
  const login = process.env.JUMPSELLER_LOGIN?.trim();
  const authtoken = process.env.JUMPSELLER_AUTHTOKEN?.trim();
  if (!login || !authtoken) return null;
  return {
    login,
    authtoken,
    hooksToken: process.env.JUMPSELLER_HOOKS_TOKEN?.trim() || null,
    source: "env",
    loginHint: maskLoginHint(login),
  };
}

/**
 * Resuelve las credenciales activas de una tienda específica (solo servidor):
 * 1. Prioriza credenciales cifradas propias de la empresa/tienda en BD.
 * 2. Fallback opcional a variables de entorno globales del servidor.
 */
export async function resolveStoreCredentials(
  organizationId: string,
  storeId: string
): Promise<JumpsellerResolvedCredentials | null> {
  if (storeId) {
    try {
      const admin = createAdminSupabaseClient();
      const { data } = await admin
        .from("jumpseller_store_credentials")
        .select(
          "login_encrypted, authtoken_encrypted, hooks_token_encrypted, login_hint"
        )
        .eq("organization_id", organizationId)
        .eq("store_id", storeId)
        .maybeSingle();

      if (data?.login_encrypted && data?.authtoken_encrypted) {
        return {
          login: decryptSecret(String(data.login_encrypted)),
          authtoken: decryptSecret(String(data.authtoken_encrypted)),
          hooksToken: data.hooks_token_encrypted
            ? decryptSecret(String(data.hooks_token_encrypted))
            : null,
          source: "store_encrypted",
          loginHint: String(data.login_hint || "••••"),
        };
      }
    } catch {
      // Si falla el cliente admin o descifrado, se evalúa fallback
    }
  }

  return getEnvCredentials();
}

/**
 * Devuelve únicamente el estado seguro (metadatos sin secretos) para mostrar en UI.
 */
export async function getStoreCredentialsStatus(
  organizationId: string,
  storeId: string
): Promise<JumpsellerCredentialsStatus> {
  if (storeId) {
    try {
      const admin = createAdminSupabaseClient();
      const { data } = await admin
        .from("jumpseller_store_credentials")
        .select("login_hint, has_hooks_token, updated_at")
        .eq("organization_id", organizationId)
        .eq("store_id", storeId)
        .maybeSingle();

      if (data) {
        return {
          configured: true,
          source: "store_encrypted",
          login_hint: String(data.login_hint || "••••"),
          hooks_token_configured: Boolean(data.has_hooks_token),
          updated_at: data.updated_at ? String(data.updated_at) : null,
        };
      }
    } catch {
      // Fallback a env
    }
  }

  const envCreds = getEnvCredentials();
  if (envCreds) {
    return {
      configured: true,
      source: "env",
      login_hint: envCreds.loginHint,
      hooks_token_configured: Boolean(envCreds.hooksToken),
      updated_at: null,
    };
  }

  return {
    configured: false,
    source: "none",
    login_hint: null,
    hooks_token_configured: Boolean(process.env.JUMPSELLER_HOOKS_TOKEN?.trim()),
    updated_at: null,
  };
}

export async function saveStoreCredentials(params: {
  organizationId: string;
  storeId: string;
  login: string;
  authtoken: string;
  hooksToken?: string;
  userId: string;
}): Promise<JumpsellerCredentialsStatus> {
  const { organizationId, storeId, login, authtoken, hooksToken, userId } =
    params;

  const admin = createAdminSupabaseClient();
  const nowIso = new Date().toISOString();

  // Si no se envió hooksToken al actualizar, preservar el existente si había uno
  let hooksEncrypted: string | null = null;
  let hasHooks = false;

  if (hooksToken !== undefined) {
    const cleanHooks = hooksToken.trim();
    if (cleanHooks.length > 0) {
      hooksEncrypted = encryptSecret(cleanHooks);
      hasHooks = true;
    }
  } else {
    const { data: prev } = await admin
      .from("jumpseller_store_credentials")
      .select("hooks_token_encrypted, has_hooks_token")
      .eq("organization_id", organizationId)
      .eq("store_id", storeId)
      .maybeSingle();
    if (prev?.hooks_token_encrypted) {
      hooksEncrypted = String(prev.hooks_token_encrypted);
      hasHooks = Boolean(prev.has_hooks_token);
    }
  }

  const loginHint = maskLoginHint(login);

  const { error } = await admin.from("jumpseller_store_credentials").upsert(
    {
      organization_id: organizationId,
      store_id: storeId,
      login_encrypted: encryptSecret(login.trim()),
      authtoken_encrypted: encryptSecret(authtoken.trim()),
      hooks_token_encrypted: hooksEncrypted,
      login_hint: loginHint,
      has_hooks_token: hasHooks,
      key_version: 1,
      updated_by: userId,
      updated_at: nowIso,
    },
    { onConflict: "store_id" }
  );

  if (error) {
    throw new Error(error.message);
  }

  await admin
    .from("jumpseller_stores")
    .update({
      credentials_source: "store_encrypted",
      updated_at: nowIso,
    })
    .eq("id", storeId)
    .eq("organization_id", organizationId);

  // Auditoría segura (NUNCA guarda valores de secretos)
  await admin.from("inventory_audit_logs").insert({
    organization_id: organizationId,
    actor_id: userId,
    action: "save_jumpseller_credentials",
    entity_type: "jumpseller_store",
    entity_id: storeId,
    after_data: {
      credentials_source: "store_encrypted",
      login_hint: loginHint,
      has_hooks_token: hasHooks,
    },
  });

  return {
    configured: true,
    source: "store_encrypted",
    login_hint: loginHint,
    hooks_token_configured: hasHooks,
    updated_at: nowIso,
  };
}

export async function deleteStoreCredentials(params: {
  organizationId: string;
  storeId: string;
  userId: string;
}): Promise<void> {
  const { organizationId, storeId, userId } = params;
  const admin = createAdminSupabaseClient();
  const nowIso = new Date().toISOString();

  await admin
    .from("jumpseller_store_credentials")
    .delete()
    .eq("organization_id", organizationId)
    .eq("store_id", storeId);

  await admin
    .from("jumpseller_stores")
    .update({
      credentials_source: "env",
      last_connection_status: "untested",
      last_connection_message: "Credenciales guardadas eliminadas por administrador.",
      updated_at: nowIso,
    })
    .eq("id", storeId)
    .eq("organization_id", organizationId);

  await admin.from("inventory_audit_logs").insert({
    organization_id: organizationId,
    actor_id: userId,
    action: "delete_jumpseller_credentials",
    entity_type: "jumpseller_store",
    entity_id: storeId,
    after_data: { credentials_source: "env" },
  });
}
