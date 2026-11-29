-- ==============================================================================
-- ARQUITECTURA MULTI-EMPRESA (MULTI-TENANT) — INTRANET FINDEX + FINDEX CRM (UP)
-- ==============================================================================
-- Aislamiento estricto por organization_id en Intranet y en las 18 tablas crm_*.
-- 100% retrocompatible: todos los usuarios y datos actuales pasan a 'Findex'.

-- ==============================================================================
-- 1. TABLAS DE ORGANIZACIONES Y ASIGNACIÓN DE MÓDULOS POR EMPRESA
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  rut TEXT,
  rut_normalized TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_rut_unique
  ON public.organizations(rut_normalized)
  WHERE rut_normalized IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_organizations_active ON public.organizations(active);

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.organizations (name, slug, active)
VALUES ('Findex', 'findex', true)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.organization_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  module_id UUID NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT organization_modules_unique UNIQUE (organization_id, module_id)
);

CREATE INDEX IF NOT EXISTS idx_org_modules_org_id ON public.organization_modules(organization_id);
CREATE INDEX IF NOT EXISTS idx_org_modules_module_id ON public.organization_modules(module_id);
CREATE INDEX IF NOT EXISTS idx_org_modules_assigned_by ON public.organization_modules(assigned_by);

-- ==============================================================================
-- 2. EXTENSIÓN DE public.profiles (organization_id + rol ORG_ADMIN)
-- ==============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE RESTRICT;

UPDATE public.profiles
SET organization_id = (SELECT id FROM public.organizations WHERE slug = 'findex' LIMIT 1)
WHERE organization_id IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN organization_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_organization_id ON public.profiles(organization_id);

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check CHECK (role IN ('ADMIN', 'ORG_ADMIN', 'USER'));

-- ==============================================================================
-- 3. AGREGAR organization_id A LAS 18 TABLAS crm_* Y BACKFILL A FINDEX
-- ==============================================================================

DO $$
DECLARE
  v_findex_id UUID;
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'crm_settings',
    'crm_catalog_items',
    'crm_lead_sources',
    'crm_activity_types',
    'crm_products',
    'crm_pipeline_stages',
    'crm_companies',
    'crm_contacts',
    'crm_leads',
    'crm_opportunities',
    'crm_stage_history',
    'crm_activities',
    'crm_tasks',
    'crm_events',
    'crm_event_attendees',
    'crm_notes',
    'crm_attachments',
    'crm_audit_logs'
  ];
BEGIN
  SELECT id INTO v_findex_id FROM public.organizations WHERE slug = 'findex' LIMIT 1;

  FOREACH v_tbl IN ARRAY v_tables LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE',
      v_tbl
    );
    EXECUTE format(
      'UPDATE public.%I SET organization_id = $1 WHERE organization_id IS NULL',
      v_tbl
    ) USING v_findex_id;
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN organization_id SET NOT NULL',
      v_tbl
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON public.%I(organization_id)',
      'idx_' || v_tbl || '_org_id',
      v_tbl
    );
  END LOOP;
END $$;

-- ==============================================================================
-- 4. UNICIDAD POR EMPRESA (NO GLOBAL) EN CATÁLOGOS Y EMPRESAS CRM
-- ==============================================================================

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

-- ==============================================================================
-- 5. SEED AUTOMÁTICO DE CATÁLOGOS CRM AL CREAR UNA NUEVA EMPRESA
-- ==============================================================================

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

-- Actualizar trigger de historial de etapas para propagar organization_id
CREATE OR REPLACE FUNCTION public.crm_log_opportunity_stage_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.crm_stage_history (organization_id, opportunity_id, from_stage_id, to_stage_id, changed_by, note)
    VALUES (NEW.organization_id, NEW.id, NULL, NEW.stage_id, COALESCE(NEW.updated_by, NEW.created_by, (SELECT auth.uid())), 'Oportunidad creada');
  ELSIF TG_OP = 'UPDATE' AND NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
    INSERT INTO public.crm_stage_history (organization_id, opportunity_id, from_stage_id, to_stage_id, changed_by, note)
    VALUES (NEW.organization_id, NEW.id, OLD.stage_id, NEW.stage_id, COALESCE(NEW.updated_by, (SELECT auth.uid())), '');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_log_opportunity_stage_change() FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 6. FUNCIONES DE SEGURIDAD MULTI-TENANT EN ESQUEMA private
-- ==============================================================================

CREATE OR REPLACE FUNCTION private.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    INNER JOIN public.organizations o ON o.id = p.organization_id
    WHERE p.id = (SELECT auth.uid())
      AND p.active = true
      AND (p.role = 'ADMIN' OR o.active = true)
  );
$$;

CREATE OR REPLACE FUNCTION private.current_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.organization_id
  FROM public.profiles p
  INNER JOIN public.organizations o ON o.id = p.organization_id
  WHERE p.id = (SELECT auth.uid())
    AND p.active = true
    AND (p.role = 'ADMIN' OR o.active = true)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_org_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    INNER JOIN public.organizations o ON o.id = p.organization_id
    WHERE p.id = (SELECT auth.uid())
      AND p.active = true
      AND (
        p.role = 'ADMIN'
        OR (p.role = 'ORG_ADMIN' AND o.active = true)
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.has_crm_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_admin()
    OR (
      private.is_active_user()
      AND (
        EXISTS (
          SELECT 1
          FROM public.user_modules um
          INNER JOIN public.modules m ON m.id = um.module_id
          WHERE um.user_id = (SELECT auth.uid())
            AND m.slug = 'crm'
            AND m.active = true
        )
        OR EXISTS (
          SELECT 1
          FROM public.organization_modules om
          INNER JOIN public.modules m ON m.id = om.module_id
          WHERE om.organization_id = private.current_org_id()
            AND m.slug = 'crm'
            AND m.active = true
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION private.crm_visibility_scope()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT s.value
      FROM public.crm_settings s
      WHERE s.organization_id = private.current_org_id()
        AND s.key = 'visibility_scope'
      LIMIT 1
    ),
    'own'
  );
$$;

CREATE OR REPLACE FUNCTION private.crm_can_access_org_record(
  p_org_id UUID,
  p_assigned_to UUID,
  p_created_by UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_admin()
    OR (
      private.has_crm_access()
      AND p_org_id = private.current_org_id()
      AND (
        private.is_org_admin()
        OR private.crm_visibility_scope() = 'all'
        OR p_assigned_to = (SELECT auth.uid())
        OR p_created_by = (SELECT auth.uid())
      )
    );
$$;

CREATE OR REPLACE FUNCTION private.crm_can_access_company(p_company_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_admin()
    OR (
      private.has_crm_access()
      AND EXISTS (
        SELECT 1
        FROM public.crm_companies c
        WHERE c.id = p_company_id
          AND c.organization_id = private.current_org_id()
          AND (
            private.is_org_admin()
            OR private.crm_visibility_scope() = 'all'
            OR c.assigned_to = (SELECT auth.uid())
            OR c.created_by = (SELECT auth.uid())
          )
      )
    );
$$;

CREATE OR REPLACE FUNCTION private.crm_can_access_opportunity(p_opportunity_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_admin()
    OR (
      private.has_crm_access()
      AND EXISTS (
        SELECT 1
        FROM public.crm_opportunities o
        WHERE o.id = p_opportunity_id
          AND o.organization_id = private.current_org_id()
          AND (
            private.is_org_admin()
            OR private.crm_visibility_scope() = 'all'
            OR o.assigned_to = (SELECT auth.uid())
            OR o.created_by = (SELECT auth.uid())
            OR (o.company_id IS NOT NULL AND private.crm_can_access_company(o.company_id))
          )
      )
    );
$$;

CREATE OR REPLACE FUNCTION private.crm_can_access_event(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_admin()
    OR (
      private.has_crm_access()
      AND EXISTS (
        SELECT 1
        FROM public.crm_events e
        WHERE e.id = p_event_id
          AND e.organization_id = private.current_org_id()
          AND (
            (NOT e.is_private AND (private.is_org_admin() OR private.crm_visibility_scope() = 'all'))
            OR e.assigned_to = (SELECT auth.uid())
            OR e.created_by = (SELECT auth.uid())
            OR EXISTS (
              SELECT 1
              FROM public.crm_event_attendees ea
              WHERE ea.event_id = e.id
                AND ea.user_id = (SELECT auth.uid())
            )
          )
      )
    );
$$;

REVOKE ALL ON FUNCTION private.current_org_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_org_id() TO authenticated;

REVOKE ALL ON FUNCTION private.is_org_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_org_admin() TO authenticated;

REVOKE ALL ON FUNCTION private.crm_can_access_org_record(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.crm_can_access_org_record(UUID, UUID, UUID) TO authenticated;

-- ==============================================================================
-- 7. POLÍTICAS RLS MULTI-TENANT
-- ==============================================================================

-- 7.1 organizations y organization_modules
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_modules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS organizations_select_own_or_admin ON public.organizations;
CREATE POLICY organizations_select_own_or_admin ON public.organizations
  FOR SELECT TO authenticated
  USING (private.is_admin() OR id = (SELECT private.current_org_id()));

DROP POLICY IF EXISTS organizations_write_admin ON public.organizations;
CREATE POLICY organizations_write_admin ON public.organizations
  FOR ALL TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS organization_modules_select_own_or_admin ON public.organization_modules;
CREATE POLICY organization_modules_select_own_or_admin ON public.organization_modules
  FOR SELECT TO authenticated
  USING (private.is_admin() OR organization_id = (SELECT private.current_org_id()));

DROP POLICY IF EXISTS organization_modules_write_admin ON public.organization_modules;
CREATE POLICY organization_modules_write_admin ON public.organization_modules
  FOR ALL TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

-- 7.2 public.modules: acceso por user_modules O por organization_modules
ALTER POLICY modules_select_assigned_or_admin ON public.modules
  USING (
    private.is_admin()
    OR (
      private.is_active_user()
      AND active = true
      AND (
        EXISTS (
          SELECT 1 FROM public.user_modules um
          WHERE um.module_id = modules.id
            AND um.user_id = (SELECT auth.uid())
        )
        OR EXISTS (
          SELECT 1 FROM public.organization_modules om
          WHERE om.module_id = modules.id
            AND om.organization_id = (SELECT private.current_org_id())
        )
      )
    )
  );

-- 7.3 Catálogos y configuración CRM (lectura propia org; escritura ADMIN u ORG_ADMIN propia org)
ALTER POLICY crm_settings_select ON public.crm_settings
  USING (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_settings_write_admin ON public.crm_settings
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())))
  WITH CHECK (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_catalog_items_select ON public.crm_catalog_items
  USING (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_catalog_items_write_admin ON public.crm_catalog_items
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())))
  WITH CHECK (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_lead_sources_select ON public.crm_lead_sources
  USING (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_lead_sources_write_admin ON public.crm_lead_sources
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())))
  WITH CHECK (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_activity_types_select ON public.crm_activity_types
  USING (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_activity_types_write_admin ON public.crm_activity_types
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())))
  WITH CHECK (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_products_select ON public.crm_products
  USING (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_products_write_admin ON public.crm_products
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())))
  WITH CHECK (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_pipeline_stages_select ON public.crm_pipeline_stages
  USING (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_pipeline_stages_write_admin ON public.crm_pipeline_stages
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())))
  WITH CHECK (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

-- 7.4 Entidades comerciales CRM (aislamiento estricto por organization_id)
ALTER POLICY crm_companies_select ON public.crm_companies
  USING (private.crm_can_access_org_record(organization_id, assigned_to, created_by));
ALTER POLICY crm_companies_insert ON public.crm_companies
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_companies_update ON public.crm_companies
  USING (private.crm_can_access_org_record(organization_id, assigned_to, created_by))
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_companies_delete_admin ON public.crm_companies
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_contacts_select ON public.crm_contacts
  USING (
    private.crm_can_access_org_record(organization_id, assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  );
ALTER POLICY crm_contacts_insert ON public.crm_contacts
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_contacts_update ON public.crm_contacts
  USING (
    private.crm_can_access_org_record(organization_id, assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  )
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_contacts_delete_admin ON public.crm_contacts
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_leads_select ON public.crm_leads
  USING (private.crm_can_access_org_record(organization_id, assigned_to, created_by));
ALTER POLICY crm_leads_insert ON public.crm_leads
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_leads_update ON public.crm_leads
  USING (private.crm_can_access_org_record(organization_id, assigned_to, created_by))
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_leads_delete_admin ON public.crm_leads
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_opportunities_select ON public.crm_opportunities
  USING (
    private.crm_can_access_org_record(organization_id, assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  );
ALTER POLICY crm_opportunities_insert ON public.crm_opportunities
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_opportunities_update ON public.crm_opportunities
  USING (
    private.crm_can_access_org_record(organization_id, assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  )
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_opportunities_delete_admin ON public.crm_opportunities
  USING (private.is_admin() OR (private.is_org_admin() AND private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));

ALTER POLICY crm_stage_history_select ON public.crm_stage_history
  USING (
    private.is_admin()
    OR (
      organization_id = (SELECT private.current_org_id())
      AND private.crm_can_access_opportunity(opportunity_id)
    )
  );

ALTER POLICY crm_activities_select ON public.crm_activities
  USING (
    private.crm_can_access_org_record(organization_id, assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
    OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
  );
ALTER POLICY crm_activities_insert ON public.crm_activities
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_activities_update ON public.crm_activities
  USING (private.crm_can_access_org_record(organization_id, assigned_to, created_by))
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_activities_delete ON public.crm_activities
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (private.is_org_admin() OR created_by = (SELECT auth.uid()))
    )
  );

ALTER POLICY crm_tasks_select ON public.crm_tasks
  USING (
    private.crm_can_access_org_record(organization_id, assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
    OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
  );
ALTER POLICY crm_tasks_insert ON public.crm_tasks
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_tasks_update ON public.crm_tasks
  USING (private.crm_can_access_org_record(organization_id, assigned_to, created_by))
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_tasks_delete ON public.crm_tasks
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (private.is_org_admin() OR created_by = (SELECT auth.uid()) OR assigned_to = (SELECT auth.uid()))
    )
  );

ALTER POLICY crm_events_select ON public.crm_events
  USING (private.crm_can_access_event(id));
ALTER POLICY crm_events_insert ON public.crm_events
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_events_update ON public.crm_events
  USING (private.crm_can_access_event(id))
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_events_delete ON public.crm_events
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (private.is_org_admin() OR created_by = (SELECT auth.uid()) OR assigned_to = (SELECT auth.uid()))
    )
  );

ALTER POLICY crm_event_attendees_select ON public.crm_event_attendees
  USING (private.crm_can_access_event(event_id));
ALTER POLICY crm_event_attendees_insert ON public.crm_event_attendees
  WITH CHECK (
    (private.is_admin() OR organization_id = (SELECT private.current_org_id()))
    AND private.crm_can_access_event(event_id)
  );
ALTER POLICY crm_event_attendees_update ON public.crm_event_attendees
  USING (private.crm_can_access_event(event_id) OR user_id = (SELECT auth.uid()))
  WITH CHECK (
    (private.is_admin() OR organization_id = (SELECT private.current_org_id()))
    AND (private.crm_can_access_event(event_id) OR user_id = (SELECT auth.uid()))
  );
ALTER POLICY crm_event_attendees_delete ON public.crm_event_attendees
  USING (private.crm_can_access_event(event_id));

ALTER POLICY crm_notes_select ON public.crm_notes
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (
        private.is_org_admin()
        OR created_by = (SELECT auth.uid())
        OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
        OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
        OR private.crm_visibility_scope() = 'all'
      )
    )
  );
ALTER POLICY crm_notes_insert ON public.crm_notes
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_notes_update ON public.crm_notes
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (private.is_org_admin() OR created_by = (SELECT auth.uid()))
    )
  )
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_notes_delete ON public.crm_notes
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (private.is_org_admin() OR created_by = (SELECT auth.uid()))
    )
  );

ALTER POLICY crm_attachments_select ON public.crm_attachments
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (
        private.is_org_admin()
        OR uploaded_by = (SELECT auth.uid())
        OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
        OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
        OR private.crm_visibility_scope() = 'all'
      )
    )
  );
ALTER POLICY crm_attachments_insert ON public.crm_attachments
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
ALTER POLICY crm_attachments_delete ON public.crm_attachments
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND organization_id = (SELECT private.current_org_id())
      AND (private.is_org_admin() OR uploaded_by = (SELECT auth.uid()))
    )
  );

ALTER POLICY crm_audit_logs_select_admin ON public.crm_audit_logs
  USING (
    private.is_admin()
    OR (private.is_org_admin() AND organization_id = (SELECT private.current_org_id()))
  );
ALTER POLICY crm_audit_logs_insert_crm ON public.crm_audit_logs
  WITH CHECK (private.is_admin() OR (private.has_crm_access() AND organization_id = (SELECT private.current_org_id())));
