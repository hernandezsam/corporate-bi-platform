import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { slugify } from "@/lib/security";

export const runtime = "nodejs";

const CRM_ATTACHMENTS_BUCKET = "crm-attachments";
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const ALLOWED_MIMES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const uuidOpt = z.string().uuid().optional().nullable();

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const rawFile = formData.get("file");
    const companyId = String(formData.get("company_id") || "").trim() || null;
    const contactId = String(formData.get("contact_id") || "").trim() || null;
    const opportunityId =
      String(formData.get("opportunity_id") || "").trim() || null;
    const description = String(formData.get("description") || "")
      .trim()
      .slice(0, 300);

    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        { error: "Seleccione un archivo para adjuntar." },
        { status: 400 }
      );
    }

    if (
      !uuidOpt.safeParse(companyId).success ||
      !uuidOpt.safeParse(contactId).success ||
      !uuidOpt.safeParse(opportunityId).success
    ) {
      return NextResponse.json({ error: "Vínculo inválido." }, { status: 400 });
    }

    if (!companyId && !contactId && !opportunityId) {
      return NextResponse.json(
        { error: "El archivo debe vincularse a una empresa, contacto u oportunidad." },
        { status: 400 }
      );
    }

    if (rawFile.size <= 0 || rawFile.size > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { error: "El archivo debe pesar entre 1 byte y 15 MB." },
        { status: 413 }
      );
    }

    const mime = rawFile.type || "application/octet-stream";
    if (!ALLOWED_MIMES.has(mime)) {
      return NextResponse.json(
        {
          error:
            "Formato no permitido. Use PDF, XLSX, DOCX, CSV, PNG, JPG o WEBP.",
        },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const buffer = Buffer.from(await rawFile.arrayBuffer());
    const ext = rawFile.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
    const base = slugify(rawFile.name.replace(/\.[^.]+$/, "")) || "adjunto";
    const now = new Date();
    const storagePath = `org/${orgId}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}-${base.slice(0, 50)}.${ext}`;

    // Verificar primero RLS de inserción en crm_attachments antes de subir o limpiar si falla
    const admin = createAdminSupabaseClient();
    const { error: uploadErr } = await admin.storage
      .from(CRM_ATTACHMENTS_BUCKET)
      .upload(storagePath, buffer, {
        contentType: mime,
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: "No fue posible almacenar el archivo en Supabase Storage." },
        { status: 500 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const cleanName =
      rawFile.name.replace(/[^\w\s.\-()áéíóúñÁÉÍÓÚÑ]/g, "").trim().slice(0, 160) ||
      `archivo.${ext}`;

    const { data, error: dbErr } = await supabase
      .from("crm_attachments")
      .insert({
        organization_id: orgId,
        file_name: cleanName,
        storage_path: storagePath,
        mime_type: mime,
        file_size: buffer.length,
        description,
        company_id: companyId,
        contact_id: contactId,
        opportunity_id: opportunityId,
        uploaded_by: auth.session.userId,
      })
      .select("*")
      .single();

    if (dbErr || !data) {
      await admin.storage.from(CRM_ATTACHMENTS_BUCKET).remove([storagePath]);
      return NextResponse.json(
        { error: "Sin permisos para adjuntar archivos en este registro." },
        { status: 403 }
      );
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "attachment",
      entityId: data.id,
      action: "attachment.upload",
      metadata: { file_name: cleanName, file_size: buffer.length },
    });

    return NextResponse.json({ item: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Error procesando el archivo adjunto." },
      { status: 400 }
    );
  }
}
