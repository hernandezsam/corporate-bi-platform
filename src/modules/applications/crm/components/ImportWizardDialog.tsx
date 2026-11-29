"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ImportPreviewRow {
  rowNumber: number;
  status: "new" | "duplicate" | "error";
  error: string | null;
  record: Record<string, unknown>;
}

interface PreviewResponse {
  entity: string;
  total: number;
  newCount: number;
  duplicateCount: number;
  errorCount: number;
  rows: ImportPreviewRow[];
}

interface ImportWizardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entity: "companies" | "contacts";
  onCompleted: () => void;
}

export function ImportWizardDialog({
  open,
  onOpenChange,
  entity,
  onCompleted,
}: ImportWizardDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [overwriteDuplicates, setOverwriteDuplicates] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    inserted: number;
    updated: number;
    skipped: number;
  } | null>(null);

  function resetState() {
    setFile(null);
    setPreview(null);
    setOverwriteDuplicates(false);
    setError(null);
    setResult(null);
  }

  async function handlePreview(selectedFile: File) {
    setFile(selectedFile);
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      fd.append("entity", entity);
      fd.append("mode", "preview");

      const res = await fetch("/api/crm/import", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No fue posible analizar el archivo.");
        return;
      }
      setPreview(data as PreviewResponse);
    } catch {
      setError("Error de conexión al analizar el archivo.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCommit() {
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("entity", entity);
      fd.append("mode", "commit");
      fd.append("overwrite_duplicates", String(overwriteDuplicates));

      const res = await fetch("/api/crm/import", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No fue posible completar la importación.");
        return;
      }
      setResult({
        inserted: data.inserted,
        updated: data.updated,
        skipped: data.skipped,
      });
      onCompleted();
    } catch {
      setError("Error de conexión al guardar la importación.");
    } finally {
      setLoading(false);
    }
  }

  const label = entity === "companies" ? "Empresas" : "Contactos";
  const expectedCols =
    entity === "companies"
      ? "razon_social, rut, industria, giro, correo, telefono, ciudad, region, estado"
      : "nombre, apellido, correo, cargo, area, telefono, movil, empresa, rut_empresa";

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) resetState();
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#159F91]" />
            Importar {label} desde CSV o Excel (.xlsx)
          </DialogTitle>
          <DialogDescription>
            Columnas reconocidas: <code className="text-[11px]">{expectedCols}</code>.
            Se validará cada fila y se detectarán duplicados antes de guardar.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </Alert>
        )}

        {result && (
          <Alert variant="success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Importación finalizada: <strong>{result.inserted}</strong> creados,{" "}
              <strong>{result.updated}</strong> actualizados y{" "}
              <strong>{result.skipped}</strong> omitidos.
            </span>
          </Alert>
        )}

        {!result && (
          <div className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center hover:border-[#159F91]">
              <input
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePreview(f);
                }}
              />
              {loading ? (
                <Loader2 className="h-6 w-6 animate-spin text-[#159F91]" />
              ) : (
                <Upload className="h-6 w-6 text-[#D99A55]" />
              )}
              <p className="mt-2 text-xs font-semibold text-slate-800">
                {file ? file.name : "Seleccione un archivo .csv o .xlsx (máx. 500 filas)"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Vista previa obligatoria antes de escribir en base de datos
              </p>
            </label>

            {preview && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">Total: {preview.total}</Badge>
                  <Badge variant="success">Nuevos: {preview.newCount}</Badge>
                  <Badge variant="amber">
                    Duplicados: {preview.duplicateCount}
                  </Badge>
                  {preview.errorCount > 0 && (
                    <Badge variant="destructive">
                      Con error: {preview.errorCount}
                    </Badge>
                  )}
                </div>

                {preview.duplicateCount > 0 && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-md border border-[#D99A55]/40 bg-[#FDF6EC] p-3 text-xs text-slate-800">
                    <Checkbox
                      checked={overwriteDuplicates}
                      onCheckedChange={(v) => setOverwriteDuplicates(Boolean(v))}
                      className="mt-0.5"
                    />
                    <span>
                      <strong>Sobrescribir registros duplicados existentes</strong>
                      <span className="block text-[11px] text-slate-600">
                        Si deja esta opción desmarcada (recomendado), los
                        duplicados se omitirán sin modificar la información actual.
                      </span>
                    </span>
                  </label>
                )}

                <div className="max-h-60 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600">
                      <tr>
                        <th className="px-2.5 py-1.5">Fila</th>
                        <th className="px-2.5 py-1.5">Estado</th>
                        <th className="px-2.5 py-1.5">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {preview.rows.slice(0, 50).map((row) => (
                        <tr key={row.rowNumber}>
                          <td className="px-2.5 py-1.5 text-slate-500">
                            #{row.rowNumber}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <Badge
                              variant={
                                row.status === "new"
                                  ? "success"
                                  : row.status === "duplicate"
                                    ? "amber"
                                    : "destructive"
                              }
                              className="text-[10px]"
                            >
                              {row.status === "new"
                                ? "Nuevo"
                                : row.status === "duplicate"
                                  ? "Duplicado"
                                  : "Error"}
                            </Badge>
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-700">
                            {row.error ||
                              String(
                                row.record.legal_name ||
                                  `${row.record.first_name || ""} ${row.record.last_name || ""}`
                              )}
                            {row.record.rut ? ` · ${String(row.record.rut)}` : ""}
                            {row.record.email ? ` · ${String(row.record.email)}` : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              resetState();
              onOpenChange(false);
            }}
          >
            Cerrar
          </Button>
          {preview && !result && (
            <Button
              type="button"
              disabled={loading || (preview.newCount === 0 && !overwriteDuplicates)}
              onClick={handleCommit}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar importación
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
