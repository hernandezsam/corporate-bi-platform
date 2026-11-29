import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  formatChileanRut,
  isValidChileanRut,
  normalizeChileanRut,
} from "@/lib/crm/rut";

export const runtime = "nodejs";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 500;

function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, "");
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const sep =
    (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0)
      ? ";"
      : ",";

  return lines.map((line) => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

function normalizeHeader(h: string): string {
  return h
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_");
}

async function extractTableRows(
  file: File
): Promise<Array<Record<string, string>>> {
  const lower = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());

  if (lower.endsWith(".csv")) {
    const raw = parseCsvRows(buffer.toString("utf8"));
    if (raw.length < 2) return [];
    const headers = raw[0].map(normalizeHeader);
    return raw.slice(1, MAX_IMPORT_ROWS + 1).map((cols) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = (cols[idx] || "").trim();
      });
      return obj;
    });
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];

    const headers: string[] = [];
    const result: Array<Record<string, string>> = [];

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > MAX_IMPORT_ROWS + 1) return;
      const values = row.values as unknown[];
      if (rowNumber === 1) {
        for (let i = 1; i < values.length; i++) {
          headers[i] = normalizeHeader(String(values[i] ?? ""));
        }
        return;
      }
      const obj: Record<string, string> = {};
      let hasAny = false;
      for (let i = 1; i < headers.length; i++) {
        const key = headers[i];
        if (!key) continue;
        const cell = values[i];
        const text =
          cell && typeof cell === "object" && "text" in cell
            ? String((cell as { text: unknown }).text ?? "").trim()
            : String(cell ?? "").trim();
        if (text) hasAny = true;
        obj[key] = text;
      }
      if (hasAny) result.push(obj);
    });
    return result;
  }

  throw new Error("Solo se admiten archivos .csv o .xlsx.");
}

export async function POST(request: Request) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const rawFile = formData.get("file");
    const entity = String(formData.get("entity") || "companies");
    const mode = String(formData.get("mode") || "preview"); // preview | commit
    const overwriteDuplicates = formData.get("overwrite_duplicates") === "true";

    if (!["companies", "contacts"].includes(entity)) {
      return NextResponse.json({ error: "Entidad de importación inválida." }, { status: 400 });
    }
    if (!(rawFile instanceof File)) {
      return NextResponse.json({ error: "Seleccione un archivo CSV o XLSX." }, { status: 400 });
    }
    if (rawFile.size <= 0 || rawFile.size > MAX_IMPORT_BYTES) {
      return NextResponse.json({ error: "El archivo supera el límite de 5 MB." }, { status: 413 });
    }

    const rawRows = await extractTableRows(rawFile);
    if (rawRows.length === 0) {
      return NextResponse.json(
        { error: "El archivo no contiene filas válidas para importar." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();

    if (entity === "companies") {
      const { data: existingCompanies } = await supabase
        .from("crm_companies")
        .select("id, legal_name, rut_normalized")
        .eq("organization_id", orgId)
        .is("archived_at", null);

      const byRut = new Map<string, string>();
      const byName = new Map<string, string>();
      for (const c of existingCompanies ?? []) {
        if (c.rut_normalized) byRut.set(c.rut_normalized, c.id);
        byName.set(c.legal_name.toLowerCase(), c.id);
      }

      const preview = rawRows.map((r, idx) => {
        const legalName =
          r.razon_social || r.legal_name || r.empresa || r.nombre || "";
        const rawRut = r.rut || "";
        const rutNorm = normalizeChileanRut(rawRut);
        const rutError =
          rawRut && !isValidChileanRut(rawRut) ? "RUT chileno inválido" : null;
        const existingId =
          (rutNorm && byRut.get(rutNorm)) ||
          (legalName && byName.get(legalName.toLowerCase())) ||
          null;

        const status =
          !legalName || rutError
            ? "error"
            : existingId
              ? "duplicate"
              : "new";

        return {
          rowNumber: idx + 2,
          status,
          error: !legalName ? "Falta razón social" : rutError,
          existingId,
          record: {
            legal_name: legalName,
            trade_name: r.nombre_de_fantasia || r.trade_name || r.fantasia || "",
            rut: rutNorm ? formatChileanRut(rutNorm) : null,
            rut_normalized: rutNorm,
            industry: r.industria || r.industry || "",
            business_activity: r.giro || r.business_activity || "",
            email: r.correo || r.email || "",
            phone: r.telefono || r.phone || "",
            city: r.ciudad || r.city || "",
            region: r.region || "",
            country: r.pais || r.country || "Chile",
            commercial_status: r.estado || r.commercial_status || "prospecto",
          },
        };
      });

      if (mode === "preview") {
        return NextResponse.json({
          entity,
          total: preview.length,
          newCount: preview.filter((p) => p.status === "new").length,
          duplicateCount: preview.filter((p) => p.status === "duplicate").length,
          errorCount: preview.filter((p) => p.status === "error").length,
          rows: preview.slice(0, 100),
        });
      }

      let inserted = 0;
      let updated = 0;
      let skipped = 0;

      for (const item of preview) {
        if (item.status === "error") {
          skipped++;
          continue;
        }
        if (item.status === "duplicate" && item.existingId) {
          if (overwriteDuplicates) {
            const { error } = await supabase
              .from("crm_companies")
              .update({
                ...item.record,
                updated_by: auth.session.userId,
              })
              .eq("id", item.existingId)
              .eq("organization_id", orgId);
            if (!error) updated++;
          } else {
            skipped++;
          }
          continue;
        }
        const { error } = await supabase.from("crm_companies").insert({
          ...item.record,
          organization_id: orgId,
          assigned_to: auth.session.userId,
          created_by: auth.session.userId,
          updated_by: auth.session.userId,
        });
        if (!error) inserted++;
        else skipped++;
      }

      await logCrmAudit({
        organizationId: orgId,
        actorId: auth.session.userId,
        actorEmail: auth.session.profile.email,
        entityType: "company",
        action: "import.companies",
        metadata: { inserted, updated, skipped, overwriteDuplicates },
      });

      return NextResponse.json({ ok: true, inserted, updated, skipped });
    }

    // Contactos
    const [{ data: existingContacts }, { data: existingCompanies }] =
      await Promise.all([
        supabase
          .from("crm_contacts")
          .select("id, email")
          .eq("organization_id", orgId)
          .is("archived_at", null),
        supabase
          .from("crm_companies")
          .select("id, legal_name, rut_normalized")
          .eq("organization_id", orgId)
          .is("archived_at", null),
      ]);

    const emailMap = new Map<string, string>();
    for (const c of existingContacts ?? []) {
      if (c.email) emailMap.set(c.email.toLowerCase(), c.id);
    }
    const compByName = new Map<string, string>();
    const compByRut = new Map<string, string>();
    for (const co of existingCompanies ?? []) {
      compByName.set(co.legal_name.toLowerCase(), co.id);
      if (co.rut_normalized) compByRut.set(co.rut_normalized, co.id);
    }

    const preview = rawRows.map((r, idx) => {
      const firstName = r.nombre || r.first_name || "";
      const lastName = r.apellido || r.last_name || "";
      const email = (r.correo || r.email || "").toLowerCase();
      const companyLookup = r.empresa || r.razon_social || r.company || "";
      const companyRut = normalizeChileanRut(r.rut_empresa || r.rut || "");
      const companyId =
        (companyRut && compByRut.get(companyRut)) ||
        (companyLookup && compByName.get(companyLookup.toLowerCase())) ||
        null;
      const existingId = email ? emailMap.get(email) || null : null;

      const status = !firstName
        ? "error"
        : existingId
          ? "duplicate"
          : "new";

      return {
        rowNumber: idx + 2,
        status,
        error: !firstName ? "Falta nombre del contacto" : null,
        existingId,
        record: {
          company_id: companyId,
          first_name: firstName,
          last_name: lastName,
          job_title: r.cargo || r.job_title || "",
          department: r.area || r.department || "",
          email,
          phone: r.telefono || r.phone || "",
          mobile_phone: r.movil || r.celular || r.mobile_phone || "",
        },
      };
    });

    if (mode === "preview") {
      return NextResponse.json({
        entity,
        total: preview.length,
        newCount: preview.filter((p) => p.status === "new").length,
        duplicateCount: preview.filter((p) => p.status === "duplicate").length,
        errorCount: preview.filter((p) => p.status === "error").length,
        rows: preview.slice(0, 100),
      });
    }

    let inserted = 0;
    let updated = 0;
    let skipped = 0;

    for (const item of preview) {
      if (item.status === "error") {
        skipped++;
        continue;
      }
      if (item.status === "duplicate" && item.existingId) {
        if (overwriteDuplicates) {
          const { error } = await supabase
            .from("crm_contacts")
            .update({ ...item.record, updated_by: auth.session.userId })
            .eq("id", item.existingId)
            .eq("organization_id", orgId);
          if (!error) updated++;
        } else {
          skipped++;
        }
        continue;
      }
      const { error } = await supabase.from("crm_contacts").insert({
        ...item.record,
        organization_id: orgId,
        assigned_to: auth.session.userId,
        created_by: auth.session.userId,
        updated_by: auth.session.userId,
      });
      if (!error) inserted++;
      else skipped++;
    }

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "contact",
      action: "import.contacts",
      metadata: { inserted, updated, skipped, overwriteDuplicates },
    });

    return NextResponse.json({ ok: true, inserted, updated, skipped });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "No fue posible procesar el archivo.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
