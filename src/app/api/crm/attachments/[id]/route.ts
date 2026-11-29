import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const CRM_ATTACHMENTS_BUCKET = "crm-attachments";
const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  // RLS + filtro de organización garantizan aislamiento estricto por empresa
  const supabase = await createServerSupabaseClient();
  const { data: att } = await supabase
    .from("crm_attachments")
    .select("*")
    .eq("id", id)
    .eq("organization_id", auth.session.activeOrgId)
    .maybeSingle();

  if (!att) {
    return NextResponse.json(
      { error: "Archivo no encontrado o acceso no autorizado." },
      { status: 404 }
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: blob, error } = await admin.storage
    .from(CRM_ATTACHMENTS_BUCKET)
    .download(att.storage_path);

  if (error || !blob) {
    return NextResponse.json(
      { error: "No fue posible recuperar el archivo." },
      { status: 404 }
    );
  }

  const buf = Buffer.from(await blob.arrayBuffer());
  const safeName = att.file_name.replace(/[^\w.\-]/g, "_").slice(0, 120);

  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": att.mime_type || "application/octet-stream",
      "Content-Length": String(buf.length),
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const orgId = auth.session.activeOrgId;
  const supabase = await createServerSupabaseClient();
  const { data: existing } = await supabase
    .from("crm_attachments")
    .select("storage_path")
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Archivo no encontrado." }, { status: 404 });
  }

  const { error } = await supabase
    .from("crm_attachments")
    .delete()
    .eq("id", id)
    .eq("organization_id", orgId);
  if (error) {
    return NextResponse.json(
      { error: "No fue posible eliminar el adjunto." },
      { status: 500 }
    );
  }

  try {
    const admin = createAdminSupabaseClient();
    await admin.storage
      .from(CRM_ATTACHMENTS_BUCKET)
      .remove([existing.storage_path]);
  } catch {
    // Best-effort cleanup
  }

  return NextResponse.json({ ok: true });
}
