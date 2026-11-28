"use client";

import { CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import type { AllowedModuleHost } from "@/types/modules";
import {
  extractPublicHttpsHostname,
  isAllowedDocumentUrl,
  isAllowedHtmlAppUrl,
} from "@/lib/security";
import { Checkbox } from "@/components/ui/checkbox";

interface HostAuthorizationNoticeProps {
  url: string;
  hostType: "HTML" | "PDF";
  allowedHosts: AllowedModuleHost[];
  autoAuthorize: boolean;
  onAutoAuthorizeChange: (next: boolean) => void;
}

export function HostAuthorizationNotice({
  url,
  hostType,
  allowedHosts,
  autoAuthorize,
  onAutoAuthorizeChange,
}: HostAuthorizationNoticeProps) {
  const trimmed = url.trim();
  if (!trimmed) return null;

  const hostname = extractPublicHttpsHostname(trimmed);

  if (!hostname) {
    return (
      <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          La URL debe utilizar <strong>HTTPS</strong> y apuntar a un dominio
          público válido (se bloquean HTTP, localhost e IPs privadas).
        </span>
      </div>
    );
  }

  const activeHostnames = allowedHosts
    .filter((h) => h.active && (h.host_type === hostType || h.host_type === "ALL"))
    .map((h) => h.hostname);

  const alreadyAllowed =
    hostType === "HTML"
      ? isAllowedHtmlAppUrl(trimmed, activeHostnames)
      : isAllowedDocumentUrl(trimmed, activeHostnames);

  if (alreadyAllowed) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-[#159F91]/35 bg-[#EBF7F5] px-3 py-2 text-xs text-[#0F7E73]">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>
          Dominio <strong className="font-mono">{hostname}</strong> ya está
          autorizado en la plataforma.
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border border-[#D99A55]/50 bg-[#FDF6EC] px-3 py-2.5 text-xs text-slate-800">
      <label className="flex cursor-pointer items-start gap-2.5">
        <Checkbox
          checked={autoAuthorize}
          onCheckedChange={(val) => onAutoAuthorizeChange(Boolean(val))}
          className="mt-0.5"
        />
        <span className="leading-relaxed">
          <span className="font-semibold text-[#0D1B2A]">
            Autorizar y habilitar el dominio{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#B97A35]">
              {hostname}
            </code>{" "}
            automáticamente al guardar
          </span>
          <span className="mt-0.5 block text-[11px] text-slate-600">
            Se agregará a la lista de dominios autorizados y se aplicará de
            inmediato en la política CSP sin redesplegar. El iframe mantendrá
            sandbox estricto sin compartir cookies ni tokens.
          </span>
        </span>
      </label>
      <div className="flex items-center gap-1.5 pl-6 text-[11px] text-[#0F7E73]">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        <span>Puedes revocar este dominio en cualquier momento desde &quot;Dominios autorizados&quot;.</span>
      </div>
    </div>
  );
}
