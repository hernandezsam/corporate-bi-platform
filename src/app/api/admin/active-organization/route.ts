import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { INTRANET_VIEW_ORG_COOKIE } from "@/lib/intranet-org";
import { CRM_ACTIVE_ORG_COOKIE } from "@/lib/crm/auth";

const bodySchema = z.object({
  organization_id: z.union([
    z.literal("ALL"),
    z.string().uuid("Identificador de empresa inválido."),
  ]),
});

/**
 * Permite al rol ADMIN global seleccionar una empresa en la pantalla principal
 * de la intranet para previsualizar exactamente los módulos asignados a esa empresa
 * (o volver a "ALL" para la vista global).
 * Si selecciona una empresa específica, sincroniza también el contexto de Findex CRM.
 */
export async function POST(request: Request) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Solicitud inválida." },
        { status: 400 }
      );
    }

    const { organization_id } = parsed.data;
    const cookieOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 12,
    };

    if (organization_id === "ALL") {
      const response = NextResponse.json({ selectedOrgId: "ALL" });
      response.cookies.set(INTRANET_VIEW_ORG_COOKIE, "ALL", cookieOpts);
      return response;
    }

    const supabase = await createServerSupabaseClient();
    const { data: org } = await supabase
      .from("organizations")
      .select("id, name, slug, active")
      .eq("id", organization_id)
      .maybeSingle();

    if (!org) {
      return NextResponse.json(
        { error: "Empresa no encontrada." },
        { status: 404 }
      );
    }

    const response = NextResponse.json({
      selectedOrgId: org.id,
      organization: org,
    });
    response.cookies.set(INTRANET_VIEW_ORG_COOKIE, org.id, cookieOpts);
    response.cookies.set(CRM_ACTIVE_ORG_COOKIE, org.id, cookieOpts);
    return response;
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
