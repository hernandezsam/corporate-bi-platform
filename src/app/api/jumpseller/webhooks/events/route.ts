import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { verifyJumpsellerApiRequest } from "@/lib/jumpseller/auth";
import type { JumpsellerWebhookEventItem } from "@/types/jumpseller";

export async function GET(request: Request) {
  const auth = await verifyJumpsellerApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("jumpseller_webhook_events")
    .select(
      "id, delivery_id, event_name, resource_id, hmac_verified, status, error_message, received_at, processed_at"
    )
    .eq("organization_id", auth.session.organizationId)
    .order("received_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    events: (data ?? []) as JumpsellerWebhookEventItem[],
  });
}
