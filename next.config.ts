import type { NextConfig } from "next";
import { buildCspHeader } from "./src/lib/csp";

const baseSecurityHeaders = [
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Cabeceras de seguridad comunes a toda la plataforma
        source: "/(.*)",
        headers: baseSecurityHeaders,
      },
      {
        // CSP estática para rutas públicas y APIs.
        // En /intranet/* y /admin/* la CSP se emite dinámicamente en middleware
        // para incluir dominios autorizados en public.allowed_module_hosts sin redeploy.
        source: "/((?!intranet|admin).*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: buildCspHeader(),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
