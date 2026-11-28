"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import type { AllowedHostType, AllowedModuleHost } from "@/types/modules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface AllowedHostsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hosts: AllowedModuleHost[];
  onHostsChange: (next: AllowedModuleHost[]) => void;
}

export function AllowedHostsDialog({
  open,
  onOpenChange,
  hosts,
  onHostsChange,
}: AllowedHostsDialogProps) {
  const router = useRouter();
  const [hostname, setHostname] = useState("");
  const [hostType, setHostType] = useState<AllowedHostType>("HTML");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleAddHost(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/admin/allowed-hosts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostname, host_type: hostType, notes }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "No fue posible autorizar el dominio.",
        });
        return;
      }
      const next = [
        data.host as AllowedModuleHost,
        ...hosts.filter((h) => h.id !== data.host.id),
      ];
      onHostsChange(next);
      setHostname("");
      setNotes("");
      setFeedback({
        type: "success",
        text: `Dominio "${data.host.hostname}" habilitado correctamente.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Error de conexión." });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(host: AllowedModuleHost, active: boolean) {
    setBusyId(host.id);
    setFeedback(null);
    const previous = hosts;
    onHostsChange(
      hosts.map((h) => (h.id === host.id ? { ...h, active } : h))
    );
    try {
      const res = await fetch(`/api/admin/allowed-hosts/${host.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
      });
      if (!res.ok) {
        onHostsChange(previous);
        const data = await res.json();
        setFeedback({
          type: "error",
          text: data.error || "No se pudo actualizar el estado del dominio.",
        });
        return;
      }
      router.refresh();
    } catch {
      onHostsChange(previous);
      setFeedback({ type: "error", text: "Error de conexión." });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(host: AllowedModuleHost) {
    setBusyId(host.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/allowed-hosts/${host.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json();
        setFeedback({
          type: "error",
          text: data.error || "No fue posible eliminar el dominio.",
        });
        return;
      }
      onHostsChange(hosts.filter((h) => h.id !== host.id));
      setFeedback({
        type: "success",
        text: `Dominio "${host.hostname}" revocado.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Error de conexión." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-[#159F91]" />
            Dominios externos autorizados
          </DialogTitle>
          <DialogDescription>
            Habilite o revoque dominios HTTPS para módulos HTML externos y
            documentos PDF sin necesidad de redesplegar. Se aplican de inmediato
            a la política CSP y a las validaciones del servidor.
          </DialogDescription>
        </DialogHeader>

        {feedback && (
          <Alert
            variant={feedback.type === "success" ? "success" : "destructive"}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </Alert>
        )}

        <form
          onSubmit={handleAddHost}
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
        >
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="space-y-1 sm:col-span-6">
              <Label htmlFor="new-host" className="text-xs">
                Dominio (o wildcard *.) *
              </Label>
              <Input
                id="new-host"
                required
                placeholder="apps.miempresa.cl o *.miempresa.cl"
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                className="bg-white"
              />
            </div>

            <div className="space-y-1 sm:col-span-3">
              <Label className="text-xs">Uso</Label>
              <Select
                value={hostType}
                onValueChange={(v) => setHostType(v as AllowedHostType)}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="HTML">App HTML</SelectItem>
                  <SelectItem value="PDF">Documento PDF</SelectItem>
                  <SelectItem value="ALL">Ambos</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end sm:col-span-3">
              <Button
                type="submit"
                disabled={saving}
                className="w-full"
                size="sm"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Autorizar
              </Button>
            </div>
          </div>

          <Input
            placeholder="Nota opcional (ej. Dashboard contable en Render)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="bg-white text-xs"
          />
        </form>

        <div className="space-y-2">
          {hosts.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
              Aún no hay dominios autorizados en base de datos. Puedes agregar
              uno aquí o habilitarlo directamente al crear un módulo HTML.
            </p>
          ) : (
            hosts.map((host) => {
              const busy = busyId === host.id;
              return (
                <div
                  key={host.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-xs font-semibold text-[#0D1B2A]">
                        {host.hostname}
                      </code>
                      <Badge variant="outline" className="text-[10px]">
                        {host.host_type}
                      </Badge>
                    </div>
                    {host.notes && (
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {host.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="flex items-center gap-1.5">
                      <Switch
                        checked={host.active}
                        disabled={busy}
                        onCheckedChange={(val) => handleToggleActive(host, val)}
                      />
                      <span className="text-[11px] text-slate-500">
                        {host.active ? "Activo" : "Revocado"}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-red-500 hover:bg-red-50 hover:text-red-600"
                      disabled={busy}
                      onClick={() => handleDelete(host)}
                      title="Eliminar dominio"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
