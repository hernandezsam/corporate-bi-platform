import type { FrpEstadoComponente } from "@/types/frp";

export interface ParsedMsProjectTask {
  uid_externo: string;
  descripcion: string;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  porcentaje: number;
  estado: FrpEstadoComponente;
  hh_estimadas: number;
  orden: number;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function readTag(block: string, tagName: string): string | null {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : null;
}

function parseIsoDateOnly(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/**
 * Convierte duraciones ISO-8601 de MS Project (ej. PT40H0M0S) a horas decimales.
 */
function parseIsoDurationHours(raw: string | null): number {
  if (!raw) return 0;
  const match = raw.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!match) return 0;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return Math.round((h + m / 60 + s / 3600) * 100) / 100;
}

/**
 * Parser XML puro para archivos exportados desde MS Project (Guardar como → XML).
 * Extrae las tareas hoja (ignorando la tarea raíz UID=0 y tareas resumen Summary=1),
 * deduciendo su estado a partir del % de avance y fecha de término.
 */
export function parseMsProjectXml(xmlContent: string): ParsedMsProjectTask[] {
  const tasksSectionMatch = xmlContent.match(/<Tasks>([\s\S]*?)<\/Tasks>/i);
  const scope = tasksSectionMatch ? tasksSectionMatch[1] : xmlContent;
  const taskBlocks = scope.match(/<Task>[\s\S]*?<\/Task>/gi) ?? [];

  const todayIso = new Date().toISOString().slice(0, 10);
  const results: ParsedMsProjectTask[] = [];
  let orderIndex = 10;

  for (const block of taskBlocks) {
    const uid = readTag(block, "UID") ?? "";
    const name = readTag(block, "Name") ?? "";
    const summary = readTag(block, "Summary") ?? "0";
    const isNull = readTag(block, "IsNull") ?? "0";

    if (!name || uid === "0" || summary === "1" || isNull === "1") {
      continue;
    }

    const startDate = parseIsoDateOnly(readTag(block, "Start"));
    const finishDate = parseIsoDateOnly(readTag(block, "Finish"));
    const pctRaw = Number(readTag(block, "PercentComplete") ?? "0");
    const porcentaje = Number.isFinite(pctRaw)
      ? Math.max(0, Math.min(100, pctRaw))
      : 0;
    const hhEstimadas = parseIsoDurationHours(readTag(block, "Work"));

    let estado: FrpEstadoComponente = "Pendiente";
    if (porcentaje >= 100) {
      estado = "Finalizado";
    } else if (finishDate && finishDate < todayIso) {
      estado = "Retrasado";
    } else if (porcentaje > 0) {
      estado = "En Fabricación";
    }

    results.push({
      uid_externo: uid,
      descripcion: name.slice(0, 240),
      fecha_inicio: startDate,
      fecha_fin: finishDate,
      porcentaje,
      estado,
      hh_estimadas: hhEstimadas,
      orden: orderIndex,
    });
    orderIndex += 10;
  }

  return results;
}
