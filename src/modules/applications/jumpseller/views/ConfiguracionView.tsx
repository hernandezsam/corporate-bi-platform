"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Users,
  Webhook,
  XCircle,
} from "lucide-react";
import {
  JUMPSELLER_ROLE_DESCRIPTIONS,
  JUMPSELLER_ROLE_LABELS,
  type JumpsellerBootstrapData,
  type JumpsellerConnectionTestResult,
  type JumpsellerRole,
  type JumpsellerWebhookEventItem,
} from "@/types/jumpseller";
import { formatDateTime, jumpsellerFetch } from "../jumpseller-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

interface ConfiguracionViewProps {
  moduleId: string;
  data: JumpsellerBootstrapData;
  syncing: boolean;
  onSyncProducts: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

const ALL_ROLES: JumpsellerRole[] = [
  "admin",
  "inventory_manager",
  "purchasing",
  "sales_ops",
  "management",
];

const SUPPORTED_WEBHOOK_EVENTS = [
  "product_created",
  "product_updated",
  "product_deleted",
  "product_stock_update",
  "order_pending",
  "order_paid",
  "order_updated",
  "order_canceled",
  "order_shipped",
];

export function ConfiguracionView({
  moduleId,
  data,
  syncing,
  onSyncProducts,
  onRefresh,
  onNotify,
}: ConfiguracionViewProps) {
  const isAdmin = data.currentUser.permissions.canManageConfig;

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] =
    useState<JumpsellerConnectionTestResult | null>(null);

  // Formulario seguro de credenciales (write-only: nunca precarga secretos desde el servidor)
  const [apiLogin, setApiLogin] = useState("");
  const [apiAuthToken, setApiAuthToken] = useState("");
  const [hooksToken, setHooksToken] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);
  const [deletingCreds, setDeletingCreds] = useState(false);

  const [storeName, setStoreName] = useState(data.store.store_name);
  const [alertDaysText, setAlertDaysText] = useState(
    data.settings.expiration_alert_days.join(", ")
  );
  const [defaultMinStock, setDefaultMinStock] = useState(
    String(data.settings.default_min_stock)
  );
  const [stockDiffThreshold, setStockDiffThreshold] = useState(
    String(data.settings.stock_diff_alert_threshold)
  );
  const [fefoStrict, setFefoStrict] = useState(data.settings.fefo_strict);
  const [notifyEmail, setNotifyEmail] = useState(data.settings.notify_email);
  const [notifyWhatsapp, setNotifyWhatsapp] = useState(
    data.settings.notify_whatsapp
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingRoleUserId, setSavingRoleUserId] = useState<string | null>(null);

  // Webhooks HMAC SHA-256 (Fase 4)
  const [webhookEvents, setWebhookEvents] = useState<
    JumpsellerWebhookEventItem[]
  >([]);
  const [loadingWebhooks, setLoadingWebhooks] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [originUrl, setOriginUrl] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOriginUrl(window.location.origin);
    }
  }, []);

  const loadWebhookEvents = useCallback(async () => {
    setLoadingWebhooks(true);
    try {
      const res = await jumpsellerFetch<{
        events: JumpsellerWebhookEventItem[];
      }>(moduleId, "/api/jumpseller/webhooks/events");
      setWebhookEvents(res.events);
    } catch {
      // Silencioso si aún no hay eventos o el usuario no tiene acceso
    } finally {
      setLoadingWebhooks(false);
    }
  }, [moduleId]);

  useEffect(() => {
    void loadWebhookEvents();
  }, [loadWebhookEvents]);

  const webhookEndpointUrl = `${originUrl || "https://TU-DOMINIO"}/api/jumpseller/webhooks?store_id=${data.store.id}`;

  async function handleCopyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookEndpointUrl);
      setCopiedWebhookUrl(true);
      onNotify("success", "URL del webhook copiada al portapapeles.");
      setTimeout(() => setCopiedWebhookUrl(false), 2500);
    } catch {
      onNotify("error", "No se pudo copiar la URL automáticamente.");
    }
  }

  async function handleSaveCredentials(e: React.FormEvent) {
    e.preventDefault();
    setSavingCreds(true);
    setTestResult(null);
    try {
      const res = await jumpsellerFetch<{
        ok: boolean;
        testResult: JumpsellerConnectionTestResult | null;
      }>(moduleId, "/api/jumpseller/credentials", {
        method: "POST",
        body: JSON.stringify({
          login: apiLogin.trim(),
          authtoken: apiAuthToken.trim(),
          hooks_token: hooksToken.trim() || undefined,
          test_after_save: true,
        }),
      });

      // Limpiar inmediatamente los campos del navegador
      setApiLogin("");
      setApiAuthToken("");
      setHooksToken("");

      if (res.testResult) {
        setTestResult(res.testResult);
        if (res.testResult.ok) {
          onNotify(
            "success",
            `Credenciales cifradas guardadas y conexión verificada con ${res.testResult.store?.name || "Jumpseller"}.`
          );
        } else {
          onNotify(
            "error",
            `Credenciales guardadas, pero la prueba de conexión falló: ${res.testResult.error || "revisa los valores"}`
          );
        }
      } else {
        onNotify("success", "Credenciales cifradas guardadas correctamente.");
      }

      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudieron guardar las credenciales."
      );
    } finally {
      setSavingCreds(false);
    }
  }

  async function handleDeleteCredentials() {
    if (
      !window.confirm(
        `¿Eliminar las credenciales Jumpseller guardadas para "${data.organization.name}"?`
      )
    ) {
      return;
    }
    setDeletingCreds(true);
    setTestResult(null);
    try {
      await jumpsellerFetch(moduleId, "/api/jumpseller/credentials", {
        method: "DELETE",
      });
      onNotify("success", "Credenciales guardadas eliminadas.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudieron eliminar las credenciales."
      );
    } finally {
      setDeletingCreds(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await jumpsellerFetch<JumpsellerConnectionTestResult>(
        moduleId,
        "/api/jumpseller/connection/test",
        { method: "POST" }
      );
      setTestResult(res);
      if (res.ok) {
        onNotify(
          "success",
          `Conexión verificada con ${res.store?.name || "Jumpseller"}.`
        );
      } else {
        onNotify("error", res.error || "Error al conectar con Jumpseller.");
      }
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Error al probar conexión."
      );
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const parsedDays = alertDaysText
        .split(/[,\s;]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 730);

      if (parsedDays.length === 0) {
        throw new Error(
          "Indica al menos un plazo válido de alerta en días (ej. 90, 60, 30, 15, 7)."
        );
      }

      await jumpsellerFetch(moduleId, "/api/jumpseller/settings", {
        method: "PATCH",
        body: JSON.stringify({
          action: "update_settings",
          store_name: storeName.trim(),
          expiration_alert_days: parsedDays,
          default_min_stock: Number(defaultMinStock) || 0,
          stock_diff_alert_threshold: Number(stockDiffThreshold) || 0,
          fefo_strict: fefoStrict,
          notify_email: notifyEmail,
          notify_whatsapp: notifyWhatsapp,
        }),
      });
      onNotify("success", "Configuración corporativa guardada.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error
          ? err.message
          : "No se pudo guardar la configuración."
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAssignRole(userId: string, role: JumpsellerRole) {
    setSavingRoleUserId(userId);
    try {
      await jumpsellerFetch(moduleId, "/api/jumpseller/settings", {
        method: "PATCH",
        body: JSON.stringify({
          action: "assign_role",
          user_id: userId,
          role,
        }),
      });
      onNotify("success", "Rol del usuario actualizado.");
      await onRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "No se pudo asignar el rol."
      );
    } finally {
      setSavingRoleUserId(null);
    }
  }

  const credStatus = data.credentialsStatus;

  return (
    <div className="space-y-5">
      {/* 1. Conexión API Jumpseller y Credenciales Multi-Empresa */}
      <Card className="border-slate-200/90">
        <CardHeader className="pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
              <PlugZap className="h-4 w-4 text-[#159F91]" />
              Conexión API Jumpseller · {data.organization.name}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testing || !credStatus.configured}
                  onClick={handleTestConnection}
                  className="h-8 text-xs"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="h-3.5 w-3.5 text-[#159F91]" />
                  )}
                  Probar conexión (solo lectura)
                </Button>
              )}
              {data.currentUser.permissions.canSyncCatalog && (
                <Button
                  type="button"
                  size="sm"
                  disabled={syncing || !credStatus.configured}
                  onClick={onSyncProducts}
                  className="h-8 bg-[#0D1B2A] text-xs hover:bg-[#159F91]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                  />
                  Sincronizar catálogo
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Credenciales API
                </span>
                {credStatus.configured ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-500" />
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {credStatus.source === "store_encrypted" ? (
                  <>
                    <strong>Propias cifradas (AES-256-GCM)</strong> · Login:{" "}
                    <code className="font-mono text-slate-700">
                      {credStatus.login_hint}
                    </code>
                  </>
                ) : credStatus.source === "env" ? (
                  <>
                    Usando respaldo del servidor (.env) · Login:{" "}
                    <code className="font-mono text-slate-700">
                      {credStatus.login_hint}
                    </code>
                  </>
                ) : (
                  "Sin credenciales configuradas para esta empresa."
                )}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Webhooks HMAC SHA-256
                </span>
                {credStatus.hooks_token_configured ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Lock className="h-4 w-4 text-slate-400" />
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {credStatus.hooks_token_configured
                  ? "Hooks Token cifrado activo. Firma Jumpseller-Hmac-Sha256 verificada en servidor."
                  : "Pega tu Hooks Token abajo para activar la recepción en tiempo real con firma HMAC SHA-256."}
              </p>
            </div>

            <div className="rounded-lg border border-[#159F91]/30 bg-[#EBF7F5]/60 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0D1B2A]">
                  Política de stock
                </span>
                <ShieldCheck className="h-4 w-4 text-[#159F91]" />
              </div>
              <p className="text-[11px] text-[#0D1B2A]">
                <strong>Solo lectura y reconciliación.</strong> La escritura
                automática hacia Jumpseller permanece bloqueada hasta validar la
                Fase 6.
              </p>
            </div>
          </div>

          {/* Formulario seguro para que Administradores peguen credenciales por empresa */}
          {isAdmin && (
            <form
              onSubmit={handleSaveCredentials}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#159F91]" />
                  <h4 className="text-xs font-bold text-[#0D1B2A]">
                    {credStatus.source === "store_encrypted"
                      ? "Rotar / Actualizar credenciales de esta empresa"
                      : "Conectar tienda Jumpseller de esta empresa"}
                  </h4>
                </div>
                {credStatus.source === "store_encrypted" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={deletingCreds}
                    onClick={handleDeleteCredentials}
                    className="h-7 border-red-200 text-[11px] text-red-600 hover:bg-red-50 hover:text-red-700"
                  >
                    {deletingCreds ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                    Eliminar credenciales guardadas
                  </Button>
                )}
              </div>

              <p className="text-[11px] text-slate-600">
                Obtén el <strong>Login</strong> y el <strong>Auth Token</strong>{" "}
                en tu panel de Jumpseller (<em>Cuenta / Configuración → API</em>
                ). Las credenciales se cifran con{" "}
                <strong>AES-256-GCM</strong> en el servidor, quedan aisladas
                exclusivamente para <strong>{data.organization.name}</strong> y
                nunca vuelven a exponerse en el navegador.
              </p>

              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="js-api-login" className="text-xs">
                    API Login *
                  </Label>
                  <Input
                    id="js-api-login"
                    type="text"
                    autoComplete="off"
                    required
                    placeholder="Pega tu Login de Jumpseller"
                    value={apiLogin}
                    onChange={(e) => setApiLogin(e.target.value)}
                    className="h-9 bg-white font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="js-api-token" className="text-xs">
                    API Auth Token *
                  </Label>
                  <Input
                    id="js-api-token"
                    type="password"
                    autoComplete="new-password"
                    required
                    placeholder="••••••••••••••••••••"
                    value={apiAuthToken}
                    onChange={(e) => setApiAuthToken(e.target.value)}
                    className="h-9 bg-white font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="js-hooks-token" className="text-xs">
                    Hooks Token (opcional)
                  </Label>
                  <Input
                    id="js-hooks-token"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Token de firma HMAC SHA-256"
                    value={hooksToken}
                    onChange={(e) => setHooksToken(e.target.value)}
                    className="h-9 bg-white font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500">
                  {credStatus.updated_at
                    ? `Última actualización de credenciales: ${formatDateTime(credStatus.updated_at)}`
                    : "Al clonar este módulo a otra empresa, cada empresa conecta su propia tienda Jumpseller."}
                </span>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingCreds || !apiLogin.trim() || !apiAuthToken.trim()}
                  className="h-8 bg-[#159F91] text-xs text-white hover:bg-[#0F7E73]"
                >
                  {savingCreds ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Guardar cifrado y probar conexión
                </Button>
              </div>
            </form>
          )}

          {testResult && (
            <div
              className={`rounded-lg border p-3.5 ${
                testResult.ok
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                  : "border-red-200 bg-red-50/70 text-red-900"
              }`}
            >
              {testResult.ok ? (
                <div className="space-y-1">
                  <p className="font-bold">
                    ✓ Conexión exitosa con {testResult.store?.name} (
                    {testResult.store?.currency})
                  </p>
                  <p className="text-[11px]">
                    Productos en Jumpseller:{" "}
                    <strong>{testResult.counts?.products ?? "N/D"}</strong> ·
                    Pedidos en Jumpseller:{" "}
                    <strong>{testResult.counts?.orders ?? "N/D"}</strong> ·
                    Multi-ubicación:{" "}
                    <strong>
                      {testResult.locations?.supported
                        ? `Habilitada (${testResult.locations.count} ubicaciones)`
                        : "Plan de ubicación única (usando Bodega Principal)"}
                    </strong>
                  </p>
                </div>
              ) : (
                <p className="font-medium">✗ {testResult.error}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
            <span>
              Última verificación:{" "}
              <strong>{formatDateTime(data.store.last_connection_check_at)}</strong>
            </span>
            <span>
              Estado:{" "}
              <strong className="uppercase">
                {data.store.last_connection_status}
              </strong>
            </span>
            {data.store.last_connection_message && (
              <span>· {data.store.last_connection_message}</span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 1B. Webhooks Jumpseller (HMAC SHA-256) y Bitácora de Recepción */}
      <Card className="border-slate-200/90 overflow-hidden">
        <CardHeader className="pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
              <Webhook className="h-4 w-4 text-[#159F91]" />
              Webhooks Jumpseller (HMAC SHA-256) · Tiempo Real
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loadingWebhooks}
              onClick={() => void loadWebhookEvents()}
              className="h-7 text-[11px]"
            >
              <RefreshCw
                className={`h-3 w-3 ${loadingWebhooks ? "animate-spin" : ""}`}
              />
              Actualizar eventos
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-4 space-y-4 text-xs">
          <div className="grid gap-3 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-2">
              <p className="text-[11px] font-semibold text-slate-700">
                Endpoint de recepción exclusivo para {data.store.store_name}:
              </p>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={webhookEndpointUrl}
                  className="h-8 bg-slate-50 font-mono text-[11px] text-slate-700"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopyWebhookUrl}
                  className="h-8 shrink-0 text-xs"
                >
                  {copiedWebhookUrl ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedWebhookUrl ? "Copiada" : "Copiar URL"}
                </Button>
              </div>
              <p className="text-[11px] text-slate-500">
                Configura esta URL en Jumpseller (<em>Configuración → Webhooks</em>
                ) y asegúrate de guardar el <strong>Hooks Token</strong> arriba.
                Cada solicitud se valida con{" "}
                <code className="font-mono">Jumpseller-Hmac-Sha256</code> y se
                deduplica por <code className="font-mono">delivery_id</code>.
              </p>
            </div>

            <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <p className="text-[11px] font-semibold text-[#0D1B2A]">
                Eventos soportados ({SUPPORTED_WEBHOOK_EVENTS.length})
              </p>
              <div className="flex flex-wrap gap-1">
                {SUPPORTED_WEBHOOK_EVENTS.map((ev) => (
                  <span
                    key={ev}
                    className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                  >
                    {ev}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-600">
              Últimos eventos webhook recibidos ({webhookEvents.length})
            </div>
            {webhookEvents.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Aún no se han recibido webhooks para esta tienda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-slate-100 bg-white text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Recibido</th>
                      <th className="px-3 py-2">Evento</th>
                      <th className="px-3 py-2">Recurso</th>
                      <th className="px-3 py-2">HMAC</th>
                      <th className="px-3 py-2">Estado</th>
                      <th className="px-3 py-2">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {webhookEvents.slice(0, 15).map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                          {formatDateTime(ev.received_at)}
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0D1B2A]">
                          {ev.event_name}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600">
                          {ev.resource_id || "—"}
                        </td>
                        <td className="px-3 py-2">
                          {ev.hmac_verified ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              OK
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600">
                              <XCircle className="h-3.5 w-3.5" />
                              Falló
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            variant="outline"
                            className={
                              ev.status === "processed"
                                ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                                : ev.status === "ignored_duplicate"
                                  ? "border-slate-200 bg-slate-100 text-[10px] text-slate-600"
                                  : ev.status === "failed"
                                    ? "border-red-200 bg-red-50 text-[10px] text-red-700"
                                    : "border-amber-200 bg-amber-50 text-[10px] text-amber-800"
                            }
                          >
                            {ev.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-500">
                          {ev.error_message || ev.delivery_id.slice(0, 18)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 2. Parámetros Operacionales y Alertas */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="border-slate-200/90 lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-[#0D1B2A]">
              Parámetros de Inventario, FEFO y Alertas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSettings} className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <Label>Nombre de tienda en intranet</Label>
                <Input
                  disabled={!isAdmin}
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label>Alertas de vencimiento (días antes, separados por coma)</Label>
                <Input
                  disabled={!isAdmin}
                  value={alertDaysText}
                  onChange={(e) => setAlertDaysText(e.target.value)}
                  placeholder="90, 60, 30, 15, 7"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Stock mínimo por defecto</Label>
                  <Input
                    type="number"
                    min={0}
                    disabled={!isAdmin}
                    value={defaultMinStock}
                    onChange={(e) => setDefaultMinStock(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Umbral diferencia vs JS</Label>
                  <Input
                    type="number"
                    min={0}
                    disabled={!isAdmin}
                    value={stockDiffThreshold}
                    onChange={(e) => setStockDiffThreshold(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={fefoStrict}
                    onChange={(e) => setFefoStrict(e.target.checked)}
                  />
                  <span>
                    <strong>FEFO estricto:</strong> sugerir primero lotes con
                    vencimiento más próximo y bloquear vencidos.
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={notifyEmail}
                    onChange={(e) => setNotifyEmail(e.target.checked)}
                  />
                  <span>Preparar notificaciones por correo electrónico</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={notifyWhatsapp}
                    onChange={(e) => setNotifyWhatsapp(e.target.checked)}
                  />
                  <span>Preparar notificaciones por WhatsApp</span>
                </label>
              </div>

              {isAdmin && (
                <Button
                  type="submit"
                  disabled={savingSettings}
                  className="w-full bg-[#0D1B2A] hover:bg-[#159F91]"
                >
                  {savingSettings ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Guardar configuración
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        {/* 3. Roles y Permisos Granulares del Módulo */}
        <Card className="border-slate-200/90 lg:col-span-7 overflow-hidden">
          <CardHeader className="pb-2 border-b border-slate-100">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[#0D1B2A]">
              <Users className="h-4 w-4 text-[#159F91]" />
              Roles y Permisos del Módulo JUMPSELLER
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!isAdmin ? (
              <div className="p-5 text-xs text-slate-500">
                Tu rol actual en este módulo es{" "}
                <strong className="text-[#0D1B2A]">
                  {JUMPSELLER_ROLE_LABELS[data.currentUser.role]}
                </strong>
                . Solo un Administrador puede gestionar los permisos de otros
                usuarios.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Usuario Intranet</th>
                      <th className="px-3 py-2.5">Rol Intranet</th>
                      <th className="px-4 py-2.5">Rol en JUMPSELLER</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data.roleMembers ?? []).map((m) => (
                      <tr key={m.user_id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[#0D1B2A]">
                            {m.full_name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {m.email}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant="outline" className="text-[10px]">
                            {m.intranet_role}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          {m.is_inherited_admin ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#EBF7F5] px-2 py-1 text-[11px] font-semibold text-[#0F7E73]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Administrador (heredado)
                            </span>
                          ) : (
                            <select
                              disabled={savingRoleUserId === m.user_id}
                              value={m.jumpseller_role}
                              onChange={(e) =>
                                handleAssignRole(
                                  m.user_id,
                                  e.target.value as JumpsellerRole
                                )
                              }
                              className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-[#0D1B2A]"
                            >
                              {ALL_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {JUMPSELLER_ROLE_LABELS[r]}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="border-t border-slate-100 bg-slate-50/70 p-3.5 space-y-1 text-[11px] text-slate-600">
                  {ALL_ROLES.map((r) => (
                    <p key={r}>
                      <strong>{JUMPSELLER_ROLE_LABELS[r]}:</strong>{" "}
                      {JUMPSELLER_ROLE_DESCRIPTIONS[r]}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
