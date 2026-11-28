import { NextResponse } from "next/server";
import { verifyAdminApiRequest } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAllowedHostSchema } from "@/lib/validators";
import { upsertAllowedModuleHost } from "@/services/hosts.service";
import { logAdminAction } from "@/lib/audit";

export async function GET() {
  const auth = await verifyAdminApiRequest();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("allowed_module_hosts")
    .select("*")
    .order("active", { ascending: false })
    .order("hostname", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "No fue posible obtener los dominios autorizados." },
      { status: 500 }
    );
  }

  return NextResponse.json({ hosts: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await verifyAdminApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = createAllowedHostSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dominio inválido." },
        { status: 400 }
      );
    }

    const res = await upsertAllowedModuleHost({
      hostname: parsed.data.hostname,
      hostType: parsed.data.host_type,
      actorId: auth.session.userId,
      notes: parsed.data.notes,
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 500 });
    }

    await logAdminAction({
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      action: "host.authorize",
      targetType: "module",
      targetId: res.host.id,
      metadata: {
        hostname: res.host.hostname,
        host_type: res.host.host_type,
      },
    });

    return NextResponse.json({ host: res.host }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
