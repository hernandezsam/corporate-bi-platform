#!/usr/bin/env node
/**
 * Script de datos demostrativos CONTROLADOS para FINDEX CRM (solo desarrollo/staging).
 *
 * IMPORTANTE:
 * - NO se ejecuta automáticamente ni en producción.
 * - Requiere la variable explícita ALLOW_CRM_DEMO_SEED=true y credenciales de servicio
 *   (NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) en .env.local o entorno.
 * - Asigna todos los registros demostrativos a un usuario real existente en public.profiles.
 *
 * Uso:
 *   ALLOW_CRM_DEMO_SEED=true node scripts/seed-crm-demo.mjs
 */

import { createClient } from "@supabase/supabase-js";

if (process.env.ALLOW_CRM_DEMO_SEED !== "true") {
  console.error(
    "Abortado por seguridad: defina ALLOW_CRM_DEMO_SEED=true para cargar datos demo en entornos no productivos."
  );
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error(
    "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno."
  );
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: profiles, error: pErr } = await supabase
    .from("profiles")
    .select("id, full_name, email, role")
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(2);

  if (pErr || !profiles || profiles.length === 0) {
    throw new Error("No se encontraron usuarios activos en public.profiles.");
  }

  const owner = profiles[0];
  console.log(`Asignando registros demo a: ${owner.full_name} (${owner.email})`);

  const [{ data: stages }, { data: sources }, { data: products }] =
    await Promise.all([
      supabase.from("crm_pipeline_stages").select("id, code"),
      supabase.from("crm_lead_sources").select("id, name"),
      supabase.from("crm_products").select("id, name"),
    ]);

  const stageByCode = new Map((stages ?? []).map((s) => [s.code, s.id]));
  const firstSourceId = sources?.[0]?.id ?? null;
  const firstProduct = products?.[0] ?? null;

  // 1. Empresas demo (con RUT válidos módulo 11)
  const demoCompanies = [
    {
      legal_name: "Constructora Andes Sur SpA (DEMO)",
      trade_name: "Andes Sur",
      rut: "76.123.456-K",
      rut_normalized: "76123456K",
      industry: "Construcción e Inmobiliaria",
      city: "Santiago",
      region: "Región Metropolitana",
      commercial_status: "activo",
      source_id: firstSourceId,
      assigned_to: owner.id,
      created_by: owner.id,
      updated_by: owner.id,
      notes: "Registro demostrativo de prueba.",
    },
    {
      legal_name: "Servicios Logísticos Pacífico Ltda. (DEMO)",
      trade_name: "Logística Pacífico",
      rut: "77.654.321-3",
      rut_normalized: "776543213",
      industry: "Transporte y Logística",
      city: "Valparaíso",
      region: "Valparaíso",
      commercial_status: "prospecto",
      source_id: firstSourceId,
      assigned_to: owner.id,
      created_by: owner.id,
      updated_by: owner.id,
      notes: "Registro demostrativo de prueba.",
    },
  ];

  const { data: insertedCompanies, error: cErr } = await supabase
    .from("crm_companies")
    .upsert(demoCompanies, { onConflict: "rut_normalized" })
    .select("id, legal_name");

  if (cErr) throw cErr;

  const compA = insertedCompanies?.[0];
  const compB = insertedCompanies?.[1];

  if (compA) {
    await supabase.from("crm_contacts").insert([
      {
        company_id: compA.id,
        first_name: "Carolina",
        last_name: "Mendoza",
        job_title: "Gerenta de Finanzas",
        email: "cmendoza@demo-andessur.cl",
        phone: "+56 2 2456 7890",
        assigned_to: owner.id,
        created_by: owner.id,
        updated_by: owner.id,
      },
    ]);

    await supabase.from("crm_opportunities").insert([
      {
        title: "Implementación BI Financiero Anual (DEMO)",
        company_id: compA.id,
        product_id: firstProduct?.id ?? null,
        service_name: firstProduct?.name ?? "Consultoría BI",
        estimated_value: 450,
        currency: "UF",
        probability: 60,
        stage_id: stageByCode.get("propuesta") ?? stages?.[0]?.id,
        expected_close_date: new Date(Date.now() + 25 * 86400_000)
          .toISOString()
          .slice(0, 10),
        source_id: firstSourceId,
        assigned_to: owner.id,
        created_by: owner.id,
        updated_by: owner.id,
      },
    ]);
  }

  if (compB) {
    await supabase.from("crm_tasks").insert([
      {
        title: "Preparar propuesta tributaria preliminar (DEMO)",
        priority: "alta",
        status: "pendiente",
        due_date: new Date(Date.now() + 3 * 86400_000).toISOString(),
        company_id: compB.id,
        assigned_to: owner.id,
        created_by: owner.id,
        updated_by: owner.id,
      },
    ]);
  }

  console.log("Carga demostrativa de Findex CRM completada exitosamente.");
}

main().catch((err) => {
  console.error("Error ejecutando seed demo:", err);
  process.exit(1);
});
