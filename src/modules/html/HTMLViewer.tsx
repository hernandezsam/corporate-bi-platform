"use client";

import { useState } from "react";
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
 * Visor seguro para aplicaciones HTML/CSS/JS y plataformas externas (como Google AppSheet).
 * - Valida URL HTTPS contra allowlist explícita (variables de entorno + dominios autorizados en BD).
 * - Aplica iframe sandbox bajo principio de mínimo privilegio (nunca allow-top-navigation).
 * - Permite allow-same-origin únicamente en iframes estrictamente cross-origin (requerido por SPAs
 *   como AppSheet para su propio localStorage/IndexedDB sin exponer jamás cookies ni DOM de Findex).
 * - Nunca utiliza dangerouslySetInnerHTML ni comparte el JWT de Supabase con el iframe externo.
 */
export function HTMLViewer({
  module,
  reloadKey,
  isFullscreen,
  allowedHosts = [],
}: HTMLViewerProps) {
  const [loading, setLoading] = useState(true);
  const url = module.source_url || "";

  if (!url || !isAllowedHtmlAppUrl(url, allowedHosts)) {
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

  // Si es AppSheet y el módulo no definió allow-same-origin explícitamente, incluirlo de forma segura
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
    : baseTokens;

  const sandboxAttr = sanitizeSandboxTokens(effectiveTokens, {
    allowSameOrigin: isStrictlyCrossOrigin,
  });
  const allowAttr = sanitizeIframeAllow(module.config?.allow);

  return (
    <div className="relative h-full w-full bg-white">
      {loading && (
        <div className="absolute inset-0 z-10">
          <ModuleLoading
            label={
              isAppSheet
                ? "Cargando aplicación AppSheet..."
                : "Cargando aplicación web..."
            }
          />
        </div>
      )}
      <iframe
        key={reloadKey}
        title={module.name}
        src={url}
        sandbox={sandboxAttr}
        allow={allowAttr}
        referrerPolicy={
          isAppSheet ? "strict-origin-when-cross-origin" : "no-referrer"
        }
        onLoad={() => setLoading(false)}
        className={cn(
          "w-full border-0",
          isFullscreen ? "h-screen" : "h-[calc(100vh-6.25rem)] min-h-[580px]"
        )}
      />
    </div>
  );
}
