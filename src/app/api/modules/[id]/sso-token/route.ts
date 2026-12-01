import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/auth";
import { isSameOriginRequest } from "@/lib/security";
import { getAuthorizedModuleById } from "@/services/modules.service";

export const runtime = "nodejs";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signHs256Jwt(
  payload: Record<string, string | number | null>,
  secret: string
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const signature = crypto
    .createHmac("sha256", secret)
    .update(data)
    .digest();
  return `${data}.${base64UrlEncode(signature)}`;
}

/**
 * Emite un token SSO efímero (60 s, HS256) para iniciar sesión automáticamente
 * en módulos externos compatibles (como Sistema FRP) sin exponer secretos al navegador
 * ni reutilizar el JWT de Supabase.
 */
export async function POST(request: Request, context: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Origen no autorizado." }, { status: 403 });
  }

  const session = await getAuthenticatedProfile();
  if (!session) {
    return NextResponse.json(
      { error: "Sesión no válida o usuario inactivo." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Módulo inválido." }, { status: 400 });
  }

  const mod = await getAuthorizedModuleById(id, session.profile);
  if (!mod || mod.module_type !== "HTML") {
    return NextResponse.json(
      { error: "Módulo no encontrado o acceso no autorizado." },
      { status: 404 }
    );
  }

  if (mod.config?.sso_mode !== "sg_frp") {
    return NextResponse.json(
      { error: "Este módulo no tiene SSO habilitado." },
      { status: 400 }
    );
  }

  const secret = (process.env.SG_FRP_SSO_SECRET || "").trim();
  if (secret.length < 32) {
    return NextResponse.json(
      {
        error:
          "SSO no configurado en el servidor (defina SG_FRP_SSO_SECRET con al menos 32 caracteres).",
        code: "SSO_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const token = signHs256Jwt(
    {
      iss: "findex-intranet",
      aud: "sg-frp",
      sub: session.profile.email,
      name: session.profile.full_name,
      role: session.profile.role,
      org_id: session.profile.organization_id,
      iat: now,
      exp: now + 60,
    },
    secret
  );

  return NextResponse.json(
    { token },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    }
  );
}
