-- ==============================================================================
-- PASO FINAL SQL MULTI-EMPRESA: CONSTRAINTS POR ORGANIZACIÓN + SEED AUTOMÁTICO
-- ==============================================================================
-- Ejecutar una sola vez en Supabase Dashboard → SQL Editor → Run
-- (necesario para permitir múltiples empresas con sus propios catálogos,
-- etapas Kanban, RUTs independientes y rol ORG_ADMIN).

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('ADMIN', 'ORG_ADMIN', 'USER'));

ALTER TABLE public.crm_settings DROP CONSTRAINT IF EXISTS crm_settings_pkey;
ALTER TABLE public.crm_settings ADD CONSTRAINT crm_settings_pkey PRIMARY KEY (organization_id, key);

ALTER TABLE public.crm_catalog_items DROP CONSTRAINT IF EXISTS crm_catalog_items_type_code_unique;
ALTER TABLE public.crm_catalog_items ADD CONSTRAINT crm_catalog_items_org_type_code_unique UNIQUE (organization_id, catalog_type, code);

ALTER TABLE public.crm_lead_sources DROP CONSTRAINT IF EXISTS crm_lead_sources_name_key;
ALTER TABLE public.crm_lead_sources ADD CONSTRAINT crm_lead_sources_org_name_unique UNIQUE (organization_id, name);

ALTER TABLE public.crm_activity_types DROP CONSTRAINT IF EXISTS crm_activity_types_code_key;
ALTER TABLE public.crm_activity_types DROP CONSTRAINT IF EXISTS crm_activity_types_name_key;
ALTER TABLE public.crm_activity_types ADD CONSTRAINT crm_activity_types_org_code_unique UNIQUE (organization_id, code);
ALTER TABLE public.crm_activity_types ADD CONSTRAINT crm_activity_types_org_name_unique UNIQUE (organization_id, name);

ALTER TABLE public.crm_products DROP CONSTRAINT IF EXISTS crm_products_name_key;
ALTER TABLE public.crm_products ADD CONSTRAINT crm_products_org_name_unique UNIQUE (organization_id, name);

ALTER TABLE public.crm_pipeline_stages DROP CONSTRAINT IF EXISTS crm_pipeline_stages_name_key;
ALTER TABLE public.crm_pipeline_stages DROP CONSTRAINT IF EXISTS crm_pipeline_stages_code_key;
ALTER TABLE public.crm_pipeline_stages ADD CONSTRAINT crm_pipeline_stages_org_name_unique UNIQUE (organization_id, name);
ALTER TABLE public.crm_pipeline_stages ADD CONSTRAINT crm_pipeline_stages_org_code_unique UNIQUE (organization_id, code);

DROP INDEX IF EXISTS public.idx_crm_companies_rut_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_companies_org_rut_unique
  ON public.crm_companies(organization_id, rut_normalized)
  WHERE rut_normalized IS NOT NULL AND archived_at IS NULL;

CREATE OR REPLACE FUNCTION private.seed_crm_defaults_for_org(p_org_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.crm_settings (organization_id, key, value, description)
  VALUES
    (p_org_id, 'visibility_scope', 'own', 'Alcance de visibilidad para usuarios estándar: own (propios/asignados) o all (equipo completo de la empresa).'),
    (p_org_id, 'default_currency', 'CLP', 'Moneda predeterminada para nuevas oportunidades.'),
    (p_org_id, 'uf_reference_clp', '38500', 'Valor referencial UF en CLP para consolidado de pipeline.'),
    (p_org_id, 'usd_reference_clp', '960', 'Valor referencial USD en CLP para consolidado de pipeline.'),
    (p_org_id, 'timezone', 'America/Santiago', 'Zona horaria oficial del CRM.')
  ON CONFLICT (organization_id, key) DO NOTHING;

  INSERT INTO public.crm_pipeline_stages (organization_id, name, code, default_probability, color, is_won, is_lost, sort_order)
  VALUES
    (p_org_id, 'Prospecto', 'prospecto', 10, '#64748B', false, false, 1),
    (p_org_id, 'Contactado', 'contactado', 20, '#0EA5E9', false, false, 2),
    (p_org_id, 'Calificado', 'calificado', 35, '#159F91', false, false, 3),
    (p_org_id, 'Propuesta enviada', 'propuesta', 55, '#D99A55', false, false, 4),
    (p_org_id, 'Negociación', 'negociacion', 75, '#B97A35', false, false, 5),
    (p_org_id, 'Cerrada ganada', 'ganada', 100, '#16A34A', true, false, 6),
    (p_org_id, 'Cerrada perdida', 'perdida', 0, '#DC2626', false, true, 7)
  ON CONFLICT (organization_id, code) DO NOTHING;

  INSERT INTO public.crm_lead_sources (organization_id, name, description, sort_order)
  VALUES
    (p_org_id, 'Sitio web', 'Consultas recibidas mediante formulario web', 1),
    (p_org_id, 'Referido', 'Recomendación de cliente o aliado', 2),
    (p_org_id, 'LinkedIn', 'Prospección o contacto desde LinkedIn', 3),
    (p_org_id, 'Llamada directa', 'Contacto telefónico entrante o saliente', 4),
    (p_org_id, 'Correo directo', 'Solicitud directa por correo electrónico', 5),
    (p_org_id, 'Evento / Seminario', 'Contactos generados en eventos corporativos', 6),
    (p_org_id, 'Otro', 'Otros canales de captación', 7)
  ON CONFLICT (organization_id, name) DO NOTHING;

  INSERT INTO public.crm_activity_types (organization_id, code, name, icon, color, sort_order)
  VALUES
    (p_org_id, 'llamada', 'Llamada', 'Phone', '#159F91', 1),
    (p_org_id, 'correo', 'Correo electrónico', 'Mail', '#0EA5E9', 2),
    (p_org_id, 'reunion', 'Reunión presencial', 'Users', '#0D1B2A', 3),
    (p_org_id, 'videoconferencia', 'Videoconferencia', 'Video', '#7C3AED', 4),
    (p_org_id, 'visita', 'Visita comercial', 'MapPin', '#D99A55', 5),
    (p_org_id, 'propuesta', 'Envío de propuesta', 'FileText', '#0F766E', 6),
    (p_org_id, 'seguimiento', 'Seguimiento', 'RefreshCw', '#2563EB', 7),
    (p_org_id, 'nota', 'Nota interna', 'StickyNote', '#64748B', 8)
  ON CONFLICT (organization_id, code) DO NOTHING;

  INSERT INTO public.crm_products (organization_id, name, description, default_price, currency, sort_order)
  VALUES
    (p_org_id, 'Servicio Principal', 'Servicio o producto base configurable en Configuración del CRM', 0, 'CLP', 1)
  ON CONFLICT (organization_id, name) DO NOTHING;

  INSERT INTO public.crm_catalog_items (organization_id, catalog_type, code, label, color, sort_order)
  VALUES
    (p_org_id, 'industry', 'construccion', 'Construcción e Inmobiliaria', '#0D1B2A', 1),
    (p_org_id, 'industry', 'servicios_prof', 'Servicios Profesionales', '#159F91', 2),
    (p_org_id, 'industry', 'comercio_retail', 'Comercio y Retail', '#D99A55', 3),
    (p_org_id, 'industry', 'tecnologia', 'Tecnología y Software', '#0EA5E9', 4),
    (p_org_id, 'industry', 'logistica', 'Transporte y Logística', '#475569', 5),
    (p_org_id, 'industry', 'salud', 'Salud y Clínicas', '#16A34A', 6),
    (p_org_id, 'industry', 'agroindustria', 'Agroindustria y Alimentos', '#65A30D', 7),
    (p_org_id, 'industry', 'otro', 'Otra industria', '#64748B', 8),
    (p_org_id, 'company_status', 'prospecto', 'Prospecto', '#0EA5E9', 1),
    (p_org_id, 'company_status', 'activo', 'Cliente activo', '#16A34A', 2),
    (p_org_id, 'company_status', 'en_negociacion', 'En negociación', '#D99A55', 3),
    (p_org_id, 'company_status', 'inactivo', 'Inactivo', '#64748B', 4),
    (p_org_id, 'lead_status', 'nuevo', 'Nuevo', '#0EA5E9', 1),
    (p_org_id, 'lead_status', 'contactado', 'Contactado', '#159F91', 2),
    (p_org_id, 'lead_status', 'calificado', 'Calificado', '#D99A55', 3),
    (p_org_id, 'lead_status', 'convertido', 'Convertido', '#16A34A', 4),
    (p_org_id, 'lead_status', 'descartado', 'Descartado', '#DC2626', 5),
    (p_org_id, 'loss_reason', 'precio', 'Precio / Presupuesto', '#DC2626', 1),
    (p_org_id, 'loss_reason', 'competidor', 'Eligió a competidor', '#D99A55', 2),
    (p_org_id, 'loss_reason', 'postergado', 'Proyecto postergado', '#64748B', 3),
    (p_org_id, 'loss_reason', 'sin_respuesta', 'Sin respuesta del cliente', '#94A3B8', 4),
    (p_org_id, 'loss_reason', 'alcance', 'Fuera de alcance', '#475569', 5),
    (p_org_id, 'priority', 'baja', 'Baja', '#64748B', 1),
    (p_org_id, 'priority', 'media', 'Media', '#0EA5E9', 2),
    (p_org_id, 'priority', 'alta', 'Alta', '#D99A55', 3),
    (p_org_id, 'priority', 'urgente', 'Urgente', '#DC2626', 4)
  ON CONFLICT (organization_id, catalog_type, code) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION private.seed_crm_defaults_for_org(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.organizations_seed_crm_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.seed_crm_defaults_for_org(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.organizations_seed_crm_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_organizations_seed_crm ON public.organizations;
CREATE TRIGGER trg_organizations_seed_crm
  AFTER INSERT ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_seed_crm_trigger();
