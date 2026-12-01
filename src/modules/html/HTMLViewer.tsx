"use client";

import { useEffect, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import type { CorporateModule } from "@/types/modules";
import {
  isAllowedHtmlAppUrl,
  isAppSheetUrl,
  sanitizeIframeAllow,
  sanitizeSandboxTokens,
} from "@/lib/security";
import { cn } from "@/lib/utils";
import { ModuleLoading } from "@/modules/shared/ModuleLoading";
import { ModuleError } from "@/modules/shared/ModuleError";

interface HTMLViewerProps {
  module: CorporateModule;
  reloadKey: number;
  isFullscreen: boolean;
  allowedHosts?: string[];
}

/**
 * Visor seguro para aplicaciones HTML/CSS/JS y plataformas externas (como Google AppSheet o Sistema FRP).
 * - Valida URL HTTPS contra allowlist explícita (variables de entorno + dominios autorizados en BD).
 * - Aplica iframe sandbox bajo principio de mínimo privilegio (nunca allow-top-navigation).
 * - Permite allow-same-origin únicamente en iframes estrictamente cross-origin (requerido por SPAs
 *   para su propio localStorage/IndexedDB sin exponer jamás cookies ni DOM de Findex).
 * - Cuando config.sso_mode === "sg_frp", solicita un token SSO efímero (60 s) firmado en servidor
 *   y lo pasa en el fragmento #sso=... (nunca viaja en logs HTTP ni comparte el JWT de Supabase).
 */
export function HTMLViewer({
  module,
  reloadKey,
  isFullscreen,
  allowedHosts = [],
}: HTMLViewerProps) {
  const [loading, setLoading] = useState(true);
  const [slowHint, setSlowHint] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [ssoNotice, setSsoNotice] = useState<string | null>(null);

  const url = module.source_url || "";
  const isSgFrpSso = module.config?.sso_mode === "sg_frp";
  const isAllowed = Boolean(url) && isAllowedHtmlAppUrl(url, allowedHosts);

  // Resolver URL (con token SSO efímero en hash cuando corresponda)
  useEffect(() => {
    if (!isAllowed) {
      setResolvedUrl(null);
      return;
    }

    if (!isSgFrpSso) {
      setSsoNotice(null);
      setResolvedUrl(url);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setSsoNotice(null);
    setResolvedUrl(null);

    fetch(`/api/modules/${module.id}/sso-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          token?: string;
          error?: string;
        };
        if (cancelled) return;
        if (res.ok && data.token) {
          const baseWithoutHash = url.split("#")[0];
          setResolvedUrl(
            `${baseWithoutHash}#sso=${encodeURIComponent(data.token)}`
          );
          return;
        }
        // Fallback seguro: cargar la app igualmente para permitir login manual si falta configurar el secreto
        setSsoNotice(
          data.error ||
            "El inicio de sesión automático no está disponible; puede ingresar con sus credenciales."
        );
        setResolvedUrl(url);
      })
      .catch(() => {
        if (cancelled) return;
        setSsoNotice(
          "No se pudo obtener el token SSO automático; puede ingresar con sus credenciales."
        );
        setResolvedUrl(url);
      });

    return () => {
      cancelled = true;
    };
  }, [isAllowed, isSgFrpSso, module.id, url, reloadKey]);

  // Nunca bloquear indefinidamente con el overlay de carga si el iframe tarda o el servidor remoto rechaza framing
  useEffect(() => {
    if (!resolvedUrl) return;
    setLoading(true);
    setSlowHint(false);
    const timer = window.setTimeout(() => {
      setLoading(false);
      setSlowHint(true);
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [resolvedUrl, reloadKey]);

  if (!isAllowed) {
    return (
      <ModuleError
        title="Aplicación web en dominio no autorizado"
        description="Por política de seguridad, este módulo requiere una URL HTTPS cuyo dominio esté habilitado en /admin/modulos (Dominios autorizados) o en ALLOWED_HTML_APP_HOSTS."
      />
    );
  }

  const isAppSheet = isAppSheetUrl(url);

  // Confirmar estrictamente cross-origin antes de habilitar allow-same-origin
  let isStrictlyCrossOrigin = true;
  if (typeof window !== "undefined") {
    try {
      isStrictlyCrossOrigin = new URL(url).origin !== window.location.origin;
    } catch {
      isStrictlyCrossOrigin = false;
    }
  }

  const baseTokens =
    module.config?.sandbox && module.config.sandbox.length > 0
      ? module.config.sandbox
      : ["allow-scripts", "allow-forms"];

  const effectiveTokens = isAppSheet
    ? Array.from(
        new Set([
          ...baseTokens,
          "allow-scripts",
          "allow-same-origin",
          "allow-forms",
          "allow-popups",
          "allow-popups-to-escape-sandbox",
        ])
      )
    : isSgFrpSso
      ? Array.from(
          new Set([
            ...baseTokens,
            "allow-scripts",
            "allow-same-origin",
            "allow-forms",
            "allow-downloads",
            "allow-modals",
          ])
        )
      : baseTokens;

  const sandboxAttr = sanitizeSandboxTokens(effectiveTokens, {
    allowSameOrigin: isStrictlyCrossOrigin,
  });
  const allowAttr = sanitizeIframeAllow(module.config?.allow);

  return (
    <div className="relative h-full w-full bg-white">
      {(loading || !resolvedUrl) && (
        <div className="absolute inset-0 z-10">
          <ModuleLoading
            label={
              isSgFrpSso
                ? "Conectando sesión segura con Sistema FRP..."
                : isAppSheet
                  ? "Cargando aplicación AppSheet..."
                  : "Cargando aplicación web..."
            }
          />
        </div>
      )}

      {ssoNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          <span>{ssoNotice}</span>
          <button
            type="button"
            onClick={() => setSsoNotice(null)}
            className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
            aria-label="Cerrar aviso SSO"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {slowHint && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D99A55]/40 bg-[#FDF6EC] px-3 py-1.5 text-xs text-slate-700">
          <span>
            ¿La aplicación externa no se muestra correctamente? Puede abrirla
            directamente en una nueva pestaña.
          </span>
          <div className="flex items-center gap-2">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0D1B2A] underline hover:text-[#159F91]"
            >
              Abrir en pestaña
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={() => setSlowHint(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-black/5 hover:text-slate-700"
              aria-label="Cerrar aviso"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {resolvedUrl && (
        <iframe
          key={`${reloadKey}-${resolvedUrl.length}`}
          title={module.name}
          src={resolvedUrl}
          sandbox={sandboxAttr}
          allow={allowAttr}
          referrerPolicy={
            isAppSheet || isSgFrpSso
              ? "strict-origin-when-cross-origin"
              : "no-referrer"
          }
          onLoad={() => {
            setLoading(false);
            setSlowHint(false);
          }}
          className={cn(
            "w-full border-0",
            isFullscreen ? "h-screen" : "h-[calc(100vh-6.25rem)] min-h-[580px]"
          )}
        />
      )}
    </div>
  );
}
