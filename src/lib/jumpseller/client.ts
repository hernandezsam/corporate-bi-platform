import crypto from "crypto";
import type { JumpsellerResolvedCredentials } from "./credentials";

/**
 * Cliente REST oficial de Jumpseller API v1 — EXCLUSIVO DE SERVIDOR.
 * Documentación de referencia: https://jumpseller.com/support/api/
 *
 * Soporta múltiples empresas/tiendas en paralelo recibiendo credenciales
 * resueltas por tienda (cifradas en BD o fallback a variables de entorno),
 * con limitador de tasa independiente por tienda y reintentos con exponential backoff.
 */

const JUMPSELLER_API_BASE = "https://api.jumpseller.com/v1";
const MIN_REQUEST_INTERVAL_MS = 210;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;

const lastRequestByStore = new Map<string, number>();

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

export interface JumpsellerApiOrderProduct {
  id?: number;
  variant_id?: number | null;
  name?: string;
  sku?: string | null;
  qty?: number | string;
  quantity?: number | string;
  price?: number | string;
}

export interface JumpsellerApiOrder {
  id: number;
  created_at?: string;
  completed_at?: string | null;
  status?: string;
  status_enum?: string;
  fulfillment_status?: string | null;
  shipping_required?: boolean;
  shipping_method_name?: string | null;
  shipping_price?: number | string | null;
  subtotal?: number | string | null;
  total?: number | string | null;
  currency?: string | null;
  customer?: {
    id?: number;
    fullname?: string | null;
    name?: string | null;
    surname?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
  shipping_address?: {
    name?: string | null;
    surname?: string | null;
    address?: string | null;
    city?: string | null;
    region?: string | null;
    country?: string | null;
    postal?: string | null;
    phone?: string | null;
  } | null;
  products?: JumpsellerApiOrderProduct[];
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

function buildAuthHeader(creds: JumpsellerResolvedCredentials): string {
  if (typeof window !== "undefined") {
    throw new Error(
      "Error de seguridad: el cliente Jumpseller solo puede ejecutarse en el servidor."
    );
  }
  if (!creds.login?.trim() || !creds.authtoken?.trim()) {
    throw new JumpsellerApiError(
      "Faltan credenciales válidas de conexión para esta tienda Jumpseller.",
      503,
      "MISSING_CREDENTIALS"
    );
  }
  const encoded = Buffer.from(
    `${creds.login.trim()}:${creds.authtoken.trim()}`,
    "utf-8"
  ).toString("base64");
  return `Basic ${encoded}`;
}

function getBucketKey(creds: JumpsellerResolvedCredentials): string {
  return crypto
    .createHash("sha256")
    .update(creds.login.trim().toLowerCase())
    .digest("hex")
    .slice(0, 16);
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function throttle(bucketKey: string) {
  const now = Date.now();
  const prev = lastRequestByStore.get(bucketKey) ?? 0;
  const wait = MIN_REQUEST_INTERVAL_MS - (now - prev);
  if (wait > 0) {
    await sleep(wait);
  }
  lastRequestByStore.set(bucketKey, Date.now());
}

async function jumpsellerGet<T>(
  creds: JumpsellerResolvedCredentials,
  path: string,
  params?: Record<string, string | number>
): Promise<T> {
  const authHeader = buildAuthHeader(creds);
  const bucketKey = getBucketKey(creds);
  const url = new URL(`${JUMPSELLER_API_BASE}${path}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }
  }

  let attempt = 0;
  while (true) {
    attempt++;
    await throttle(bucketKey);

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
          "Credenciales de Jumpseller rechazadas (401). Verifica el API Login y Auth Token de esta tienda.",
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

export async function fetchJumpsellerStoreInfo(
  creds: JumpsellerResolvedCredentials
): Promise<JumpsellerApiStoreInfo> {
  const raw = await jumpsellerGet<
    { store?: JumpsellerApiStoreInfo } | JumpsellerApiStoreInfo
  >(creds, "/store/info.json");
  if (raw && typeof raw === "object" && "store" in raw && raw.store) {
    return raw.store;
  }
  return raw as JumpsellerApiStoreInfo;
}

export async function fetchJumpsellerProductsCount(
  creds: JumpsellerResolvedCredentials
): Promise<number | null> {
  try {
    const raw = await jumpsellerGet<{ count?: number }>(
      creds,
      "/products/count.json"
    );
    return typeof raw?.count === "number" ? raw.count : null;
  } catch {
    return null;
  }
}

export async function fetchJumpsellerOrdersCount(
  creds: JumpsellerResolvedCredentials
): Promise<number | null> {
  try {
    const raw = await jumpsellerGet<{ count?: number }>(
      creds,
      "/orders/count.json"
    );
    return typeof raw?.count === "number" ? raw.count : null;
  } catch {
    return null;
  }
}

/**
 * Multi-Location Inventory depende del plan de Jumpseller.
 * Si el endpoint responde 403/404, se reporta supported: false sin fallar.
 */
export async function fetchJumpsellerLocations(
  creds: JumpsellerResolvedCredentials
): Promise<{
  supported: boolean;
  locations: JumpsellerApiLocation[];
}> {
  try {
    const raw = await jumpsellerGet<
      ({ location?: JumpsellerApiLocation } | JumpsellerApiLocation)[]
    >(creds, "/locations.json");

    if (!Array.isArray(raw)) {
      return { supported: false, locations: [] };
    }

    const locations = raw
      .map((entry) =>
        entry &&
        typeof entry === "object" &&
        "location" in entry &&
        entry.location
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
  creds: JumpsellerResolvedCredentials,
  page: number,
  limit = 100
): Promise<JumpsellerApiProduct[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const raw = await jumpsellerGet<
    ({ product?: JumpsellerApiProduct } | JumpsellerApiProduct)[]
  >(creds, "/products.json", { page, limit: safeLimit });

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
  creds: JumpsellerResolvedCredentials,
  maxPages = 50
): Promise<JumpsellerApiProduct[]> {
  const all: JumpsellerApiProduct[] = [];
  const limit = 100;

  for (let page = 1; page <= maxPages; page++) {
    const batch = await fetchJumpsellerProductsPage(creds, page, limit);
    if (batch.length === 0) break;
    all.push(...batch);
    if (batch.length < limit) break;
  }

  return all;
}

export async function fetchJumpsellerOrdersPage(
  creds: JumpsellerResolvedCredentials,
  page: number,
  limit = 100
): Promise<JumpsellerApiOrder[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const raw = await jumpsellerGet<
    ({ order?: JumpsellerApiOrder } | JumpsellerApiOrder)[]
  >(creds, "/orders.json", { page, limit: safeLimit });

  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) =>
      entry && typeof entry === "object" && "order" in entry && entry.order
        ? entry.order
        : (entry as JumpsellerApiOrder)
    )
    .filter((o) => o && typeof o.id === "number");
}

export async function fetchJumpsellerOrdersAfter(
  creds: JumpsellerResolvedCredentials,
  afterId: number,
  page = 1,
  limit = 100
): Promise<JumpsellerApiOrder[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const raw = await jumpsellerGet<
    ({ order?: JumpsellerApiOrder } | JumpsellerApiOrder)[]
  >(creds, `/orders/after/${afterId}.json`, { page, limit: safeLimit });

  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) =>
      entry && typeof entry === "object" && "order" in entry && entry.order
        ? entry.order
        : (entry as JumpsellerApiOrder)
    )
    .filter((o) => o && typeof o.id === "number");
}

export async function fetchAllJumpsellerOrders(
  creds: JumpsellerResolvedCredentials,
  options?: { afterId?: number | null; maxPages?: number }
): Promise<JumpsellerApiOrder[]> {
  const all: JumpsellerApiOrder[] = [];
  const limit = 100;
  const maxPages = options?.maxPages ?? 25;

  for (let page = 1; page <= maxPages; page++) {
    const batch = options?.afterId
      ? await fetchJumpsellerOrdersAfter(creds, options.afterId, page, limit)
      : await fetchJumpsellerOrdersPage(creds, page, limit);
    if (batch.length === 0) break;
    all.push(...batch);
    if (batch.length < limit) break;
  }

  return all;
}

export async function fetchJumpsellerOrderById(
  creds: JumpsellerResolvedCredentials,
  orderId: number
): Promise<JumpsellerApiOrder> {
  const raw = await jumpsellerGet<
    { order?: JumpsellerApiOrder } | JumpsellerApiOrder
  >(creds, `/orders/${orderId}.json`);
  if (raw && typeof raw === "object" && "order" in raw && raw.order) {
    return raw.order;
  }
  return raw as JumpsellerApiOrder;
}

// ==============================================================================
// FASE 6: ESCRITURA CONTROLADA DE STOCK HACIA JUMPSELLER (SOLO BAJO CONFIRMACIÓN)
// ==============================================================================

async function jumpsellerPut<T>(
  creds: JumpsellerResolvedCredentials,
  path: string,
  payload: Record<string, unknown>
): Promise<T> {
  const authHeader = buildAuthHeader(creds);
  const bucketKey = getBucketKey(creds);
  const url = `${JUMPSELLER_API_BASE}${path}`;

  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
    await throttle(bucketKey);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": "Findex-Intranet-JumpsellerERP/1.0",
        },
        body: JSON.stringify(payload),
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

      throw new JumpsellerApiError(
        `Jumpseller rechazó la actualización HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 180)}` : ""}`,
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
      throw new JumpsellerApiError(
        err instanceof Error
          ? `Error de red al actualizar stock en Jumpseller: ${err.message}`
          : "Error de red al actualizar stock en Jumpseller.",
        502,
        "NETWORK_ERROR"
      );
    }
  }

  throw new JumpsellerApiError(
    "No fue posible actualizar el stock en Jumpseller tras reintentos.",
    502,
    "RETRY_EXHAUSTED"
  );
}

export async function updateJumpsellerProductStock(
  creds: JumpsellerResolvedCredentials,
  jumpsellerProductId: number,
  stock: number
): Promise<void> {
  const safeStock = Math.max(0, Math.round(stock));
  await jumpsellerPut(creds, `/products/${jumpsellerProductId}.json`, {
    product: { stock: safeStock },
  });
}

export async function updateJumpsellerVariantStock(
  creds: JumpsellerResolvedCredentials,
  jumpsellerProductId: number,
  jumpsellerVariantId: number,
  stock: number
): Promise<void> {
  const safeStock = Math.max(0, Math.round(stock));
  await jumpsellerPut(
    creds,
    `/products/${jumpsellerProductId}/variants/${jumpsellerVariantId}.json`,
    {
      variant: { stock: safeStock },
    }
  );
}
