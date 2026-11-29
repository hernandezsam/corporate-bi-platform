/**
 * Utilidades de validación, normalización y formato de RUT chileno (Módulo 11).
 */

export function normalizeChileanRut(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9kK]/g, "").toUpperCase();
  if (cleaned.length < 2 || cleaned.length > 10) return null;
  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);
  if (!/^\d+$/.test(body)) return null;
  const num = Number.parseInt(body, 10);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `${num}-${dv}`;
}

export function computeRutCheckDigit(bodyDigits: string): string {
  let sum = 0;
  let factor = 2;
  for (let i = bodyDigits.length - 1; i >= 0; i--) {
    sum += Number.parseInt(bodyDigits[i], 10) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const mod = 11 - (sum % 11);
  if (mod === 11) return "0";
  if (mod === 10) return "K";
  return String(mod);
}

export function isValidChileanRut(raw: string | null | undefined): boolean {
  const normalized = normalizeChileanRut(raw);
  if (!normalized) return false;
  const [body, dv] = normalized.split("-");
  if (!body || !dv || body.length < 6 || body.length > 9) return false;
  return computeRutCheckDigit(body) === dv;
}

export function formatChileanRut(raw: string | null | undefined): string {
  const normalized = normalizeChileanRut(raw);
  if (!normalized) return raw?.trim() || "";
  const [body, dv] = normalized.split("-");
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${formattedBody}-${dv}`;
}
