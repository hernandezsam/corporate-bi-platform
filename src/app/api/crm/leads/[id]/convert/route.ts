import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCrmApiRequest, logCrmAudit } from "@/lib/crm/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { crmLeadConvertSchema } from "@/lib/crm/validators";
import { formatChileanRut, normalizeChileanRut } from "@/lib/crm/rut";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Convierte un prospecto en Empresa + Contacto + Oportunidad (opcional),
 * evitando duplicar empresas (por RUT o razón social exacta) y contactos (por correo).
 * Conserva trazabilidad bidireccional completa.
 */
export async function POST(request: Request, context: RouteContext) {
  const auth = await verifyCrmApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "ID de prospecto inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = crmLeadConvertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos de conversión inválidos." },
        { status: 400 }
      );
    }

    const orgId = auth.session.activeOrgId;
    const supabase = await createServerSupabaseClient();
    const { data: lead } = await supabase
      .from("crm_leads")
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();

    if (!lead) {
      return NextResponse.json({ error: "Prospecto no encontrado." }, { status: 404 });
    }

    if (lead.status === "convertido" && lead.converted_company_id) {
      return NextResponse.json(
        { error: "Este prospecto ya fue convertido anteriormente." },
        { status: 409 }
      );
    }

    const ownerId = lead.assigned_to || auth.session.userId;
    const rutNorm = normalizeChileanRut(lead.rut);
    const companyLegalName = (lead.company_name || lead.lead_name).trim();

    // 1. Resolver o crear Empresa sin duplicar (dentro de la misma organización)
    let companyId = parsed.data.existing_company_id || null;
    let companyReused = false;

    if (!companyId && rutNorm) {
      const { data: byRut } = await supabase
        .from("crm_companies")
        .select("id")
        .eq("organization_id", orgId)
        .eq("rut_normalized", rutNorm)
        .is("archived_at", null)
        .maybeSingle();
      if (byRut) {
        companyId = byRut.id;
        companyReused = true;
      }
    }

    if (!companyId) {
      const { data: byName } = await supabase
        .from("crm_companies")
        .select("id")
        .eq("organization_id", orgId)
        .ilike("legal_name", companyLegalName)
        .is("archived_at", null)
        .maybeSingle();
      if (byName) {
        companyId = byName.id;
        companyReused = true;
      }
    }

    if (!companyId) {
      const { data: createdComp, error: compErr } = await supabase
        .from("crm_companies")
        .insert({
          organization_id: orgId,
          legal_name: companyLegalName,
          rut: rutNorm ? formatChileanRut(rutNorm) : null,
          rut_normalized: rutNorm,
          phone: lead.phone || "",
          email: lead.email || "",
          commercial_status: parsed.data.create_opportunity
            ? "en_negociacion"
            : "prospecto",
          source_id: lead.source_id,
          assigned_to: ownerId,
          notes: lead.notes || "",
          created_by: auth.session.userId,
          updated_by: auth.session.userId,
        })
        .select("id")
        .single();

      if (compErr || !createdComp) {
        return NextResponse.json(
          { error: "No fue posible crear la empresa durante la conversión." },
          { status: 500 }
        );
      }
      companyId = createdComp.id;
    }

    // 2. Resolver o crear Contacto sin duplicar (por email dentro de la misma organización)
    let contactId = parsed.data.existing_contact_id || null;
    let contactReused = false;
    const contactRaw = (lead.contact_name || lead.lead_name).trim();
    const parts = contactRaw.split(/\s+/);
    const firstName = parts[0] || contactRaw;
    const lastName = parts.slice(1).join(" ");

    if (!contactId && lead.email) {
      const { data: byEmail } = await supabase
        .from("crm_contacts")
        .select("id")
        .eq("organization_id", orgId)
        .ilike("email", lead.email.trim())
        .is("archived_at", null)
        .maybeSingle();
      if (byEmail) {
        contactId = byEmail.id;
        contactReused = true;
      }
    }

    if (!contactId && (contactRaw || lead.email)) {
      const { data: createdContact } = await supabase
        .from("crm_contacts")
        .insert({
          organization_id: orgId,
          company_id: companyId,
          first_name: firstName,
          last_name: lastName,
          email: lead.email || "",
          phone: lead.phone || "",
          assigned_to: ownerId,
          created_by: auth.session.userId,
          updated_by: auth.session.userId,
        })
        .select("id")
        .single();
      contactId = createdContact?.id ?? null;
    }

    // 3. Crear Oportunidad si corresponde
    let opportunityId: string | null = null;
    if (parsed.data.create_opportunity) {
      let stageId = parsed.data.stage_id;
      let defaultProb = 15;

      if (!stageId) {
        const { data: firstStage } = await supabase
          .from("crm_pipeline_stages")
          .select("id, default_probability")
          .eq("organization_id", orgId)
          .eq("active", true)
          .eq("is_won", false)
          .eq("is_lost", false)
          .order("sort_order", { ascending: true })
          .limit(1)
          .maybeSingle();
        stageId = firstStage?.id ?? null;
        defaultProb = firstStage?.default_probability ?? 15;
      } else {
        const { data: chosenStage } = await supabase
          .from("crm_pipeline_stages")
          .select("default_probability")
          .eq("organization_id", orgId)
          .eq("id", stageId)
          .maybeSingle();
        defaultProb = chosenStage?.default_probability ?? 15;
      }

      if (stageId) {
        const { data: createdOpp } = await supabase
          .from("crm_opportunities")
          .insert({
            organization_id: orgId,
            title:
              parsed.data.opportunity_title?.trim() ||
              `${lead.service_interest || "Oportunidad"} - ${companyLegalName}`,
            company_id: companyId,
            contact_id: contactId,
            service_name: lead.service_interest || "",
            estimated_value: parsed.data.estimated_value ?? 0,
            currency: parsed.data.currency ?? "CLP",
            probability: defaultProb,
            stage_id: stageId,
            expected_close_date: parsed.data.expected_close_date || null,
            source_id: lead.source_id,
            origin_lead_id: lead.id,
            assigned_to: ownerId,
            notes: lead.notes || "",
            created_by: auth.session.userId,
            updated_by: auth.session.userId,
          })
          .select("id")
          .single();
        opportunityId = createdOpp?.id ?? null;
      }
    }

    // 4. Actualizar trazabilidad en el prospecto original
    const { data: updatedLead } = await supabase
      .from("crm_leads")
      .update({
        status: "convertido",
        converted_company_id: companyId,
        converted_contact_id: contactId,
        converted_opportunity_id: opportunityId,
        converted_at: new Date().toISOString(),
        converted_by: auth.session.userId,
        updated_by: auth.session.userId,
      })
      .eq("id", id)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    await logCrmAudit({
      organizationId: orgId,
      actorId: auth.session.userId,
      actorEmail: auth.session.profile.email,
      entityType: "lead",
      entityId: id,
      action: "lead.convert",
      metadata: {
        companyId,
        companyReused,
        contactId,
        contactReused,
        opportunityId,
      },
    });

    return NextResponse.json({
      lead: updatedLead,
      company_id: companyId,
      company_reused: companyReused,
      contact_id: contactId,
      contact_reused: contactReused,
      opportunity_id: opportunityId,
    });
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
}
