"use client";

import { useState } from "react";
import type { CorporateModule } from "@/types/modules";
import {
  isAllowedDocumentUrl,
  isSafeDocumentStoragePath,
} from "@/lib/security";
import { cn } from "@/lib/utils";
import { ModuleLoading } from "@/modules/shared/ModuleLoading";
import { ModuleError } from "@/modules/shared/ModuleError";

interface PDFViewerProps {
  module: CorporateModule;
  reloadKey: number;
  isFullscreen: boolean;
  allowedHosts?: string[];
}

export function PDFViewer({
  module,
  reloadKey,
  isFullscreen,
  allowedHosts = [],
}: PDFViewerProps) {
  const [loading, setLoading] = useState(true);

  const hasUploadedPdf = isSafeDocumentStoragePath(module.config?.storage_path);
  const rawExternalUrl = module.source_url || "";
  const hasExternalUrl =
    Boolean(rawExternalUrl) &&
    isAllowedDocumentUrl(rawExternalUrl, allowedHosts);

  if (!hasUploadedPdf && !hasExternalUrl) {
    return (
      <ModuleError
        title="Documento PDF no disponible o no autorizado"
        description="Este módulo no tiene un archivo PDF subido ni una URL HTTPS autorizada. Revise su configuración en /admin/modulos."
      />
    );
  }

  const baseSrc = hasUploadedPdf
    ? `/api/modules/${module.id}/document`
    : rawExternalUrl;

  const showToolbar = module.config?.open_toolbar !== false;
  const toolbarFlag = showToolbar ? "1" : "0";
  const viewerUrl = baseSrc.includes("#")
    ? baseSrc
    : `${baseSrc}#toolbar=${toolbarFlag}&navpanes=0&view=FitH`;

  return (
    <div className="relative h-full w-full bg-slate-100">
      {loading && (
        <div className="absolute inset-0 z-10">
          <ModuleLoading label="Cargando documento PDF..." />
        </div>
      )}
      <iframe
        key={reloadKey}
        title={module.name}
        src={viewerUrl}
        onLoad={() => setLoading(false)}
        referrerPolicy="no-referrer"
        className={cn(
          "w-full border-0",
          isFullscreen ? "h-screen" : "h-[calc(100vh-6.25rem)] min-h-[580px]"
        )}
      />
    </div>
  );
}
