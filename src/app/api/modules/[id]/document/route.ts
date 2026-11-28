import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/auth";
import { getAuthorizedModuleById } from "@/services/modules.service";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  isSafeDocumentStoragePath,
  PDF_STORAGE_BUCKET,
} from "@/lib/security";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Sirve de forma segura un documento PDF privado almacenado en Supabase Storage.
 * - Verifica sesión activa + permisos por usuario (RLS + permissions.service.ts).
 * - Controla descarga explícita (?download=1) según config.allow_download.
 * - Nunca expone URLs firmadas ni rutas internas de Storage al navegador.
 */
export async function GET(request: Request, context: RouteContext) {
  const session = await getAuthenticatedProfile();
  if (!session) {
    return NextResponse.json(
      { error: "Sesión no válida o usuario inactivo." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Módulo inválido." }, { status: 400 });
  }

  const mod = await getAuthorizedModuleById(id, session.profile);
  if (!mod || mod.module_type !== "PDF") {
    return NextResponse.json(
      { error: "Documento no encontrado o acceso no autorizado." },
      { status: 404 }
    );
  }

  const storagePath = mod.config?.storage_path;
  if (!isSafeDocumentStoragePath(storagePath) || !storagePath) {
    return NextResponse.json(
      { error: "Este módulo no posee un archivo PDF almacenado." },
      { status: 404 }
    );
  }

  const { searchParams } = new URL(request.url);
  const wantsDownload = searchParams.get("download") === "1";

  if (wantsDownload && !mod.config?.allow_download) {
    return NextResponse.json(
      { error: "La descarga directa está deshabilitada para este documento." },
      { status: 403 }
    );
  }

  try {
    const admin = createAdminSupabaseClient();
    const { data: blob, error } = await admin.storage
      .from(PDF_STORAGE_BUCKET)
      .download(storagePath);

    if (error || !blob) {
      return NextResponse.json(
        { error: "No fue posible recuperar el archivo PDF." },
        { status: 404 }
      );
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const safeFilename = (
      mod.config?.file_name || `${mod.slug || "documento"}.pdf`
    )
      .replace(/[^\w.\-]/g, "_")
      .slice(0, 120);

    const disposition = wantsDownload ? "attachment" : "inline";

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(buffer.length),
        "Content-Disposition": `${disposition}; filename="${safeFilename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'self'",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Error interno al servir el documento PDF." },
      { status: 500 }
    );
  }
}
