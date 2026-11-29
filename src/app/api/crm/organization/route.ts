import { NextResponse } from "next/server";
import { z } from "zod";
import { CRM_ACTIVE_ORG_COOKIE, verifyCrmApiRequest } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const bodySchema = z.object({
  organization_id: z.string().uuid("Identificador de empresa inválido."),
});

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request, { requireAdmin: true });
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

    const supabase = await createServerSupabaseClient();
    const { data: org } = await supabase
      .from("organizations")
      .select("id, name, slug, rut, active")
      .eq("id", parsed.data.organization_id)
      .maybeSingle();

    if (!org) {
      return NextResponse.json(
        { error: "Empresa no encontrada." },
        { status: 404 }
      );
    }

    const response = NextResponse.json({ activeOrganization: org });
    response.cookies.set(CRM_ACTIVE_ORG_COOKIE, org.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
