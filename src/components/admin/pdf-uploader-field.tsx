"use client";

import { useRef, useState } from "react";
import {
  CheckCircle2,
  FileText,
  Link2,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { MAX_PDF_UPLOAD_BYTES } from "@/lib/security";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface PdfUploadValue {
  storage_path: string;
  file_name: string;
  file_size: number;
}

interface PdfUploaderFieldProps {
  storagePath: string;
  fileName: string;
  fileSize: number | null;
  sourceUrl: string;
  onUploaded: (file: PdfUploadValue) => void;
  onClearUpload: () => void;
  onSourceUrlChange: (url: string) => void;
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PdfUploaderField({
  storagePath,
  fileName,
  fileSize,
  sourceUrl,
  onUploaded,
  onClearUpload,
  onSourceUrlChange,
}: PdfUploaderFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<"upload" | "url">(
    !storagePath && sourceUrl ? "url" : "upload"
  );
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uploadFile(file: File) {
    setError(null);

    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Solo se permiten archivos con extensión .pdf.");
      return;
    }
    if (file.size > MAX_PDF_UPLOAD_BYTES) {
      setError("El archivo supera el límite máximo permitido de 20 MB.");
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);

      const res = await fetch("/api/admin/modules/upload-pdf", {
        method: "POST",
        body: fd,
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No fue posible subir el archivo PDF.");
        return;
      }

      onUploaded({
        storage_path: data.storage_path,
        file_name: data.file_name,
        file_size: data.file_size,
      });
    } catch {
      setError("Error de conexión al subir el archivo PDF.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  }

  return (
    <div className="space-y-3">
      {/* Selector de origen */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setMode("upload");
            setError(null);
          }}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
            mode === "upload"
              ? "border-[#0D1B2A] bg-[#0D1B2A] text-white"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          )}
        >
          <Upload className="h-3.5 w-3.5" />
          Subir archivo PDF
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("url");
            setError(null);
          }}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
            mode === "url"
              ? "border-[#0D1B2A] bg-[#0D1B2A] text-white"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          )}
        >
          <Link2 className="h-3.5 w-3.5" />
          Usar URL HTTPS externa
        </button>
      </div>

      {mode === "upload" ? (
        <div className="space-y-2">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
            }}
          />

          {storagePath ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#159F91]/40 bg-white px-3.5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EBF7F5] text-[#0F7E73]">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-slate-900">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#159F91]" />
                    <span className="truncate">
                      {fileName || "Documento PDF cargado"}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Almacenado en Storage privado{" "}
                    {fileSize ? `· ${formatFileSize(fileSize)}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  disabled={uploading}
                  onClick={() => inputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Reemplazar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                  disabled={uploading}
                  onClick={onClearUpload}
                  title="Quitar PDF"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => !uploading && inputRef.current?.click()}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors",
                dragging
                  ? "border-[#159F91] bg-[#EBF7F5]/60"
                  : "border-slate-300 bg-white hover:border-[#159F91]/60 hover:bg-slate-50/70",
                uploading && "pointer-events-none opacity-70"
              )}
            >
              {uploading ? (
                <>
                  <Loader2 className="h-7 w-7 animate-spin text-[#159F91]" />
                  <p className="mt-2 text-xs font-medium text-slate-700">
                    Validando y subiendo PDF al almacenamiento privado...
                  </p>
                </>
              ) : (
                <>
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FDF6EC] text-[#B97A35]">
                    <Upload className="h-5 w-5" />
                  </div>
                  <p className="mt-2 text-xs font-semibold text-slate-800">
                    Haga clic para seleccionar o arrastre un archivo PDF aquí
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Solo formato PDF válido · Máximo 20 MB · Almacenamiento
                    privado protegido por RLS
                  </p>
                </>
              )}
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-red-600">{error}</p>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="pdf-external-url">URL HTTPS del documento PDF *</Label>
          <Input
            id="pdf-external-url"
            type="url"
            placeholder="https://tu-proyecto.supabase.co/storage/v1/object/public/..."
            value={sourceUrl}
            onChange={(e) => onSourceUrlChange(e.target.value)}
          />
          <p className="text-[11px] text-slate-600">
            Autorizado para Supabase Storage (*.supabase.co) y dominios en{" "}
            <code className="rounded bg-white px-1">ALLOWED_DOCUMENT_HOSTS</code>.
          </p>
        </div>
      )}
    </div>
  );
}
