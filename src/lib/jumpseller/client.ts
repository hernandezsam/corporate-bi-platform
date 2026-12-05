/**
 * Cliente REST oficial de Jumpseller API v1 — EXCLUSIVO DE SERVIDOR.
 * Documentación de referencia: https://jumpseller.com/support/api/
 *
 * Reglas de seguridad y estabilidad:
 * - Nunca importar desde componentes de cliente ni exponer credenciales al navegador.
 * - Autenticación vía HTTP Basic Auth con JUMPSELLER_LOGIN y JUMPSELLER_AUTHTOKEN.
 * - Control conservador de tasa (<= 5 req/seg) y reintentos con exponential backoff
 *   ante 403 (Rate Limit Exceeded), 429 o errores transitorios 5xx.
 * - Fase 2 opera estrictamente en modo SOLO LECTURA.
 */

const JUMPSELLER_API_BASE = "https://api.jumpseller.com/v1";
const MIN_REQUEST_INTERVAL_MS = 210;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;

let lastRequestAt = 0;

export interface JumpsellerApiStoreInfo {
  code?: string;
  name?: string;
  url?: string;
  currency?: string;
  country?: string;
  email?: string;
}

export interface JumpsellerApiVariantOption {
  id?: number;
  name?: string;
  value?: string;
}

export interface JumpsellerApiStockLocation {
  id: number;
  name?: string;
  stock?: number;
}

export interface JumpsellerApiVariant {
  id: number;
  sku?: string | null;
  barcode?: string | null;
  price?: number | string | null;
  compare_at_price?: number | string | null;
  cost_per_item?: number | string | null;
  stock?: number | string | null;
  stock_unlimited?: boolean;
  options?: JumpsellerApiVariantOption[];
  locations?: JumpsellerApiStockLocation[];
}

export interface JumpsellerApiProduct {
  id: number;
  name: string;
  description?: string | null;
  permalink?: string | null;
  sku?: string | null;
  barcode?: string | null;
  price?: number | string | null;
  compare_at_price?: number | string | null;
  cost_per_item?: number | string | null;
  stock?: number | string | null;
  qty?: number | string | null;
  stock_unlimited?: boolean;
  status?: string | null;
  brand?: string | null;
  categories?: { id?: number; name?: string }[];
  images?: { id?: number; url?: string; position?: number }[];
  fields?: { id?: number; label?: string; value?: string }[];
  variants?: JumpsellerApiVariant[];
  locations?: JumpsellerApiStockLocation[];
}

export interface JumpsellerApiLocation {
  id: number;
  name: string;
  address?: string | null;
  city?: string | null;
  country?: string | null;
}

export class JumpsellerApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "JUMPSELLER_API_ERROR") {
    super(message);
    this.name = "JumpsellerApiError";
    this.status = status;
    this.code = code;
  }
}

export function hasJumpsellerCredentials(): boolean {
  if (typeof window !== "undefined") return false;
  return Boolean(
    process.env.JUMPSELLER_LOGIN?.trim() &&
      process.env.JUMPSELLER_AUTHTOKEN?.trim()
  );
}

export function hasJumpsellerHooksToken(): boolean {
  if (typeof window !== "undefined") return false;
  return Boolean(process.env.JUMPSELLER_HOOKS_TOKEN?.trim());
}

function getAuthHeader(): string {
  if (typeof window !== "undefined") {
    throw new Error(
      "Error de seguridad: el cliente Jumpseller solo puede ejecutarse en el servidor."
    );
  }
  const login = process.env.JUMPSELLER_LOGIN?.trim();
  const token = process.env.JUMPSELLER_AUTHTOKEN?.trim();
  if (!login || !token) {
    throw new JumpsellerApiError(
      "No hay credenciales configuradas en el servidor (JUMPSELLER_LOGIN y JUMPSELLER_AUTHTOKEN).",
      503,
      "MISSING_CREDENTIALS"
    );
  }
  const encoded = Buffer.from(`${login}:${token}`, "utf-8").toString("base64");
  return `Basic ${encoded}`;
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function throttle() {
  const now = Date.now();
  const wait = MIN_REQUEST_INTERVAL_MS - (now - lastRequestAt);
  if (wait > 0) {
    await sleep(wait);
  }
  lastRequestAt = Date.now();
}

async function jumpsellerGet<T>(
  path: string,
  params?: Record<string, string | number>
): Promise<T> {
  const authHeader = getAuthHeader();
  const url = new URL(`${JUMPSELLER_API_BASE}${path}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }
  }

  let attempt = 0;
  while (true) {
    attempt++;
    await throttle();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Authorization: authHeader,
          Accept: "application/json",
          "User-Agent": "Findex-Intranet-JumpsellerERP/1.0",
        },
        cache: "no-store",
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (res.ok) {
        return (await res.json()) as T;
      }

      const bodyText = await res.text().catch(() => "");
      const isRateLimit =
        res.status === 429 ||
        (res.status === 403 && /rate\s*limit/i.test(bodyText));
      const isTransient = res.status >= 500 || isRateLimit;

      if (isTransient && attempt <= MAX_RETRIES) {
        const backoffMs = Math.min(8000, 600 * 2 ** (attempt - 1));
        await sleep(backoffMs);
        continue;
      }

      if (res.status === 401) {
        throw new JumpsellerApiError(
          "Credenciales de Jumpseller rechazadas (401). Verifica JUMPSELLER_LOGIN y JUMPSELLER_AUTHTOKEN.",
          401,
          "UNAUTHORIZED"
        );
      }

      throw new JumpsellerApiError(
        `Jumpseller respondió HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 180)}` : ""}`,
        res.status,
        isRateLimit ? "RATE_LIMIT" : "HTTP_ERROR"
      );
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof JumpsellerApiError) throw err;

      if (attempt <= MAX_RETRIES) {
        await sleep(600 * 2 ** (attempt - 1));
        continue;
      }

      const msg =
        err instanceof Error && err.name === "AbortError"
          ? "Tiempo de espera agotado al conectar con api.jumpseller.com."
          : err instanceof Error
            ? `Error de red al conectar con Jumpseller: ${err.message}`
            : "Error de conexión con Jumpseller.";

      throw new JumpsellerApiError(msg, 502, "NETWORK_ERROR");
    }
  }
}

/**
 * Guardia explícita de política de sincronización: bloquea cualquier escritura
 * sobre Jumpseller mientras el modo sea read_only.
 */
export function assertJumpsellerWriteAllowed(syncMode: string) {
  if (syncMode !== "intranet_authoritative") {
    throw new JumpsellerApiError(
      "La tienda está en modo Solo lectura y reconciliación. Las operaciones de escritura sobre Jumpseller están bloqueadas.",
      403,
      "READ_ONLY_MODE"
    );
  }
}

export async function fetchJumpsellerStoreInfo(): Promise<JumpsellerApiStoreInfo> {
  const raw = await jumpsellerGet<
    { store?: JumpsellerApiStoreInfo } | JumpsellerApiStoreInfo
  >("/store/info.json");
  if (raw && typeof raw === "object" && "store" in raw && raw.store) {
    return raw.store;
  }
  return raw as JumpsellerApiStoreInfo;
}

export async function fetchJumpsellerProductsCount(): Promise<number | null> {
  try {
    const raw = await jumpsellerGet<{ count?: number }>("/products/count.json");
    return typeof raw?.count === "number" ? raw.count : null;
  } catch {
    return null;
  }
}

export async function fetchJumpsellerOrdersCount(): Promise<number | null> {
  try {
    const raw = await jumpsellerGet<{ count?: number }>("/orders/count.json");
    return typeof raw?.count === "number" ? raw.count : null;
  } catch {
    return null;
  }
}

/**
 * Multi-Location Inventory depende del plan de Jumpseller.
 * Si el endpoint responde 403/404, se reporta supported: false sin fallar.
 */
export async function fetchJumpsellerLocations(): Promise<{
  supported: boolean;
  locations: JumpsellerApiLocation[];
}> {
  try {
    const raw = await jumpsellerGet<
      ({ location?: JumpsellerApiLocation } | JumpsellerApiLocation)[]
    >("/locations.json");

    if (!Array.isArray(raw)) {
      return { supported: false, locations: [] };
    }

    const locations = raw
      .map((entry) =>
        entry && typeof entry === "object" && "location" in entry && entry.location
          ? entry.location
          : (entry as JumpsellerApiLocation)
      )
      .filter((loc) => loc && typeof loc.id === "number");

    return { supported: true, locations };
  } catch (err) {
    if (
      err instanceof JumpsellerApiError &&
      (err.status === 403 || err.status === 404)
    ) {
      return { supported: false, locations: [] };
    }
    throw err;
  }
}

export async function fetchJumpsellerProductsPage(
  page: number,
  limit = 100
): Promise<JumpsellerApiProduct[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const raw = await jumpsellerGet<
    ({ product?: JumpsellerApiProduct } | JumpsellerApiProduct)[]
  >("/products.json", { page, limit: safeLimit });

  if (!Array.isArray(raw)) return [];

  return raw
    .map((entry) =>
      entry && typeof entry === "object" && "product" in entry && entry.product
        ? entry.product
        : (entry as JumpsellerApiProduct)
    )
    .filter((p) => p && typeof p.id === "number");
}

export async function fetchAllJumpsellerProducts(
  maxPages = 50
): Promise<JumpsellerApiProduct[]> {
  const all: JumpsellerApiProduct[] = [];
  const limit = 100;

  for (let page = 1; page <= maxPages; page++) {
    const batch = await fetchJumpsellerProductsPage(page, limit);
    if (batch.length === 0) break;
    all.push(...batch);
    if (batch.length < limit) break;
  }

  return all;
}
