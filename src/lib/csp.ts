/**
 * Construye la cabecera Content-Security-Policy (CSP) de forma centralizada
 * para next.config.ts (rutas públicas) y middleware.ts (rutas intranet/admin
 * con dominios dinámicos autorizados en public.allowed_module_hosts).
 */

const VALID_CSP_HOST_REGEX =
  /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function normalizeToHttpsOrigin(raw: string): string | null {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  if (!clean || !VALID_CSP_HOST_REGEX.test(clean)) {
    return null;
  }
  return `https://${clean}`;
}

export function buildCspHeader(dynamicHosts: string[] = []): string {
  const envRaw = [
    process.env.NEXT_PUBLIC_EXTRA_FRAME_HOSTS || "",
    process.env.NEXT_PUBLIC_ALLOWED_HTML_HOSTS || "",
    process.env.ALLOWED_HTML_APP_HOSTS || "",
    process.env.NEXT_PUBLIC_ALLOWED_DOCUMENT_HOSTS || "",
    process.env.ALLOWED_DOCUMENT_HOSTS || "",
  ]
    .join(" ")
    .split(/[\s,]+/)
    .filter(Boolean);

  const extraOrigins = Array.from(
    new Set(
      [...envRaw, ...dynamicHosts]
        .map(normalizeToHttpsOrigin)
        .filter((v): v is string => Boolean(v))
    )
  ).join(" ");

  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    `frame-src 'self' https://app.powerbi.com https://*.powerbi.com https://*.analysis.windows.net https://*.fabric.microsoft.com https://*.supabase.co https://www.appsheet.com https://*.appsheet.com ${extraOrigins}`.trim(),
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
