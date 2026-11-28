import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  MAX_PDF_UPLOAD_BYTES,
  PDF_STORAGE_BUCKET,
  slugify,
} from "@/lib/security";
import { logAdminAction } from "@/lib/audit";

export const runtime = "nodejs";

/**
 * Sube un archivo PDF al bucket privado "corporate-documents" en Supabase Storage.
 * Validaciones de seguridad:
 * - Solo administradores autenticados + mismo origen (CSRF).
 * - Tamaño máximo 20 MB.
 * - Extensión .pdf, tipo MIME y firma binaria (magic bytes "%PDF-").
 * - Nombre de archivo saneado + UUID aleatorio (sin path traversal).
 */
export async function POST(request: Request) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const rawFile = formData.get("file");

    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        { error: "Seleccione un archivo PDF válido para subir." },
        { status: 400 }
      );
    }

    const originalName = rawFile.name || "documento.pdf";
    const lowerName = originalName.toLowerCase();

    if (!lowerName.endsWith(".pdf")) {
      return NextResponse.json(
        { error: "Solo se permiten archivos con extensión .pdf." },
        { status: 400 }
      );
    }

    if (rawFile.type && rawFile.type !== "application/pdf") {
      return NextResponse.json(
        { error: "El tipo de archivo debe ser application/pdf." },
        { status: 400 }
      );
    }

    if (rawFile.size <= 0) {
      return NextResponse.json(
        { error: "El archivo PDF está vacío." },
        { status: 400 }
      );
    }

    if (rawFile.size > MAX_PDF_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "El archivo PDF supera el límite máximo permitido de 20 MB." },
        { status: 413 }
      );
    }

    const arrayBuffer = await rawFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Verificar firma mágica binaria "%PDF-" para prevenir archivos maliciosos renombrados
    if (
      buffer.length < 5 ||
      buffer.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
      return NextResponse.json(
        {
          error:
            "El archivo no corresponde a un documento PDF válido (cabecera binaria inválida).",
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    const baseName = slugify(originalName.replace(/\.pdf$/i, "")) || "documento";
    const storagePath = `pdfs/${year}/${month}/${crypto.randomUUID()}-${baseName.slice(0, 60)}.pdf`;

    const admin = createAdminSupabaseClient();
    const { error: uploadError } = await admin.storage
      .from(PDF_STORAGE_BUCKET)
      .upload(storagePath, buffer, {
        contentType: "application/pdf",
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        {
          error:
            "No fue posible almacenar el PDF en Supabase Storage. Verifique que el bucket privado esté habilitado.",
        },
        { status: 500 }
      );
    }

    const cleanDisplayName = originalName
      .replace(/[^\w\s.\-()áéíóúñÁÉÍÓÚÑ]/g, "")
      .trim()
      .slice(0, 160) || "documento.pdf";

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "module.upload_pdf",
      targetType: "module",
      targetId: storagePath,
      metadata: {
        file_name: cleanDisplayName,
        file_size: buffer.length,
        bucket: PDF_STORAGE_BUCKET,
      },
    });

    return NextResponse.json(
      {
        storage_path: storagePath,
        file_name: cleanDisplayName,
        file_size: buffer.length,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "No fue posible procesar la subida del archivo PDF." },
      { status: 400 }
    );
  }
}
