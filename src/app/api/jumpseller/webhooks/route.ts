import { NextResponse } from "next/server";
import { handleJumpsellerWebhook } from "@/lib/jumpseller/webhooks";

/**
 * Endpoint receptor de Webhooks Jumpseller (sin cookie de sesión; protegido por HMAC SHA-256).
 * URL de configuración en Jumpseller:
 *   https://<tu-dominio>/api/jumpseller/webhooks?store_id=<uuid_tienda>
 */
export async function POST(request: Request) {
  try {
    const rawArrayBuf = await request.arrayBuffer();
    const rawBody = Buffer.from(rawArrayBuf);
    const url = new URL(request.url);

    const result = await handleJumpsellerWebhook({
      rawBody,
      storeIdParam: url.searchParams.get("store_id"),
      storeCodeHeader: request.headers.get("jumpseller-store-code"),
      eventHeader: request.headers.get("jumpseller-event"),
      deliveryIdHeader: request.headers.get("jumpseller-delivery-id"),
      hmacHeader: request.headers.get("jumpseller-hmac-sha256"),
    });

    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch {
    return NextResponse.json(
      { error: "Error interno al procesar webhook Jumpseller." },
      { status: 500 }
    );
  }
}
