import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyFrpApiRequest } from "@/lib/frp/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await verifyFrpApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") || "hh";
  const table = kind === "trabajador" ? "frp_trabajadores" : "frp_hh_diarias";

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from(table)
    .delete()
    .eq("id", id)
    .eq("organization_id", auth.session.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
