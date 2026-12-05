import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { PDF_STORAGE_BUCKET, slugify } from "@/lib/security";
import {
  hasJumpsellerRole,
  verifyJumpsellerApiRequest,
} from "@/lib/jumpseller/auth";

export const runtime = "nodejs";

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

function detectAllowedFileType(
  buffer: Buffer,
  fileName: string
): { ext: string; mime: string } | null {
  const lower = fileName.toLowerCase();
  if (
    lower.endsWith(".pdf") &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  ) {
    return { ext: "pdf", mime: "application/pdf" };
  }
  if (
    lower.endsWith(".png") &&
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: "png", mime: "image/png" };
  }
  if (
    (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (
    lower.endsWith(".webp") &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

export async function POST(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (
    !hasJumpsellerRole(auth.session.jumpsellerRole, [
      "admin",
      "purchasing",
      "inventory_manager",
    ])
  ) {
    return NextResponse.json(
      { error: "No cuentas con permisos para adjuntar documentos de compra." },
      { status: 403 }
    );
  }

  try {
    const formData = await request.formData();
    const rawFile = formData.get("file");

    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        { error: "Selecciona un archivo PDF o imagen (PNG/JPG/WEBP)." },
        { status: 400 }
      );
    }

    if (rawFile.size <= 0 || rawFile.size > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { error: "El archivo debe pesar entre 1 byte y 15 MB." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await rawFile.arrayBuffer());
    const detected = detectAllowedFileType(buffer, rawFile.name || "");
    if (!detected) {
      return NextResponse.json(
        {
          error:
            "Formato no permitido o cabecera binaria inválida. Solo PDF, PNG, JPG o WEBP.",
        },
        { status: 400 }
      );
    }

    const orgId = auth.session.organizationId;
    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    const baseName =
      slugify((rawFile.name || "documento").replace(/\.[^.]+$/, "")) ||
      "documento";
    const storagePath = `jumpseller/purchases/${orgId}/${year}/${month}/${crypto.randomUUID()}-${baseName.slice(0, 50)}.${detected.ext}`;

    const admin = createAdminSupabaseClient();
    const { error: uploadError } = await admin.storage
      .from(PDF_STORAGE_BUCKET)
      .upload(storagePath, buffer, {
        contentType: detected.mime,
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: "No se pudo subir el documento al almacenamiento privado." },
        { status: 500 }
      );
    }

    const cleanName =
      (rawFile.name || `documento.${detected.ext}`)
        .replace(/[^\w\s.\-()áéíóúñÁÉÍÓÚÑ]/g, "")
        .trim()
        .slice(0, 160) || `documento.${detected.ext}`;

    return NextResponse.json(
      {
        storage_path: storagePath,
        file_name: cleanName,
        mime_type: detected.mime,
        file_size: buffer.length,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Error al procesar el archivo adjunto." },
      { status: 400 }
    );
  }
}

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const url = new URL(request.url);
  const path = (url.searchParams.get("path") || "").trim();
  const expectedPrefix = `jumpseller/purchases/${auth.session.organizationId}/`;

  if (!path || !path.startsWith(expectedPrefix) || path.includes("..")) {
    return NextResponse.json(
      { error: "Ruta de documento inválida o no autorizada." },
      { status: 403 }
    );
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.storage
    .from(PDF_STORAGE_BUCKET)
    .createSignedUrl(path, 300);

  if (error || !data?.signedUrl) {
    return NextResponse.json(
      { error: "No se pudo generar el enlace temporal de descarga." },
      { status: 404 }
    );
  }

  return NextResponse.json({ url: data.signedUrl });
}
