-- ==============================================================================
-- FINDEX CRM — ESQUEMA RELACIONAL POSTGRESQL + RLS (UP)
-- ==============================================================================
-- 100% aditivo y reversible con 20261129_findex_crm_schema_down.sql.
-- Reutiliza public.profiles, private.is_admin(), private.is_active_user() y
-- public.set_updated_at() sin modificar autenticación ni informes existentes.

-- ==============================================================================
-- 1. TABLAS DE CONFIGURACIÓN Y CATÁLOGOS
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.crm_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_catalog_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_type TEXT NOT NULL CHECK (
    catalog_type IN ('industry', 'company_status', 'lead_status', 'loss_reason', 'priority')
  ),
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#64748B',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT crm_catalog_items_type_code_unique UNIQUE (catalog_type, code)
);

CREATE TABLE IF NOT EXISTS public.crm_lead_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_activity_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  icon TEXT NOT NULL DEFAULT 'Activity',
  color TEXT NOT NULL DEFAULT '#159F91',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  default_price NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (default_price >= 0),
  currency TEXT NOT NULL DEFAULT 'CLP' CHECK (currency IN ('CLP', 'UF', 'USD')),
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_pipeline_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  default_probability INTEGER NOT NULL DEFAULT 10 CHECK (default_probability BETWEEN 0 AND 100),
  color TEXT NOT NULL DEFAULT '#0D1B2A',
  is_won BOOLEAN NOT NULL DEFAULT false,
  is_lost BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT crm_pipeline_stages_not_both_won_lost CHECK (NOT (is_won AND is_lost))
);

-- ==============================================================================
-- 2. TABLAS NÚCLEO DEL CICLO COMERCIAL
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.crm_companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  trade_name TEXT NOT NULL DEFAULT '',
  rut TEXT,
  rut_normalized TEXT,
  business_activity TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  commune TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'Chile',
  website TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  commercial_status TEXT NOT NULL DEFAULT 'prospecto',
  source_id UUID REFERENCES public.crm_lead_sources(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  mobile_phone TEXT NOT NULL DEFAULT '',
  birth_date DATE,
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'inactivo')),
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  rut TEXT,
  rut_normalized TEXT,
  contact_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  source_id UUID REFERENCES public.crm_lead_sources(id) ON DELETE SET NULL,
  service_interest TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'nuevo',
  interest_level TEXT NOT NULL DEFAULT 'medio' CHECK (interest_level IN ('bajo', 'medio', 'alto')),
  priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('baja', 'media', 'alta', 'urgente')),
  next_action TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  converted_company_id UUID REFERENCES public.crm_companies(id) ON DELETE SET NULL,
  converted_contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
  converted_opportunity_id UUID,
  converted_at TIMESTAMPTZ,
  converted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.crm_products(id) ON DELETE SET NULL,
  service_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  estimated_value NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (estimated_value >= 0),
  currency TEXT NOT NULL DEFAULT 'CLP' CHECK (currency IN ('CLP', 'UF', 'USD')),
  probability INTEGER NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  weighted_value NUMERIC(15,2) GENERATED ALWAYS AS (ROUND(estimated_value * probability / 100.0, 2)) STORED,
  stage_id UUID NOT NULL REFERENCES public.crm_pipeline_stages(id) ON DELETE RESTRICT,
  opened_at DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_close_date DATE,
  source_id UUID REFERENCES public.crm_lead_sources(id) ON DELETE SET NULL,
  origin_lead_id UUID REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  competitor TEXT NOT NULL DEFAULT '',
  loss_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  won_at TIMESTAMPTZ,
  lost_at TIMESTAMPTZ,
  closed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- FK diferida desde crm_leads hacia crm_opportunities
ALTER TABLE public.crm_leads
  ADD CONSTRAINT crm_leads_converted_opportunity_fk
  FOREIGN KEY (converted_opportunity_id) REFERENCES public.crm_opportunities(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.crm_stage_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.crm_opportunities(id) ON DELETE CASCADE,
  from_stage_id UUID REFERENCES public.crm_pipeline_stages(id) ON DELETE SET NULL,
  to_stage_id UUID NOT NULL REFERENCES public.crm_pipeline_stages(id) ON DELETE RESTRICT,
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 3. PRODUCTIVIDAD, CALENDARIO, NOTAS, ADJUNTOS Y AUDITORÍA
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.crm_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_type_id UUID REFERENCES public.crm_activity_types(id) ON DELETE SET NULL,
  activity_type_code TEXT NOT NULL DEFAULT 'nota',
  subject TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  activity_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  outcome TEXT NOT NULL DEFAULT '',
  next_action TEXT NOT NULL DEFAULT '',
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
  opportunity_id UUID REFERENCES public.crm_opportunities(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('baja', 'media', 'alta', 'urgente')),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_progreso', 'completada', 'cancelada')),
  start_date DATE,
  due_date TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
  opportunity_id UUID REFERENCES public.crm_opportunities(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'reunion' CHECK (
    event_type IN ('reunion', 'llamada', 'visita', 'videoconferencia', 'presentacion', 'seguimiento', 'tarea', 'otro')
  ),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  all_day BOOLEAN NOT NULL DEFAULT false,
  location TEXT NOT NULL DEFAULT '',
  modality TEXT NOT NULL DEFAULT 'online' CHECK (modality IN ('presencial', 'online', 'telefonica')),
  status TEXT NOT NULL DEFAULT 'programado' CHECK (status IN ('programado', 'confirmado', 'completado', 'cancelado')),
  reminder_minutes INTEGER NOT NULL DEFAULT 30 CHECK (reminder_minutes >= 0),
  is_private BOOLEAN NOT NULL DEFAULT false,
  external_provider TEXT,
  external_event_id TEXT,
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
  opportunity_id UUID REFERENCES public.crm_opportunities(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT crm_events_end_after_start CHECK (end_at >= start_at)
);

CREATE TABLE IF NOT EXISTS public.crm_event_attendees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.crm_events(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_email TEXT,
  external_name TEXT,
  response_status TEXT NOT NULL DEFAULT 'pendiente' CHECK (
    response_status IN ('pendiente', 'aceptado', 'rechazado', 'tentativo')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT crm_event_attendees_target_check CHECK (user_id IS NOT NULL OR external_email IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.crm_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content TEXT NOT NULL,
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  opportunity_id UUID REFERENCES public.crm_opportunities(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size >= 0),
  description TEXT NOT NULL DEFAULT '',
  company_id UUID REFERENCES public.crm_companies(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  opportunity_id UUID REFERENCES public.crm_opportunities(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 4. ÍNDICES (TODAS LAS CLAVES FORÁNEAS Y COLUMNAS RLS/FILTRO)
-- ==============================================================================

-- Índice único parcial para evitar empresas duplicadas por RUT (activas/no archivadas)
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_companies_rut_unique
  ON public.crm_companies(rut_normalized)
  WHERE rut_normalized IS NOT NULL AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_companies_assigned_to ON public.crm_companies(assigned_to);
CREATE INDEX IF NOT EXISTS idx_crm_companies_created_by ON public.crm_companies(created_by);
CREATE INDEX IF NOT EXISTS idx_crm_companies_source_id ON public.crm_companies(source_id);
CREATE INDEX IF NOT EXISTS idx_crm_companies_status_active ON public.crm_companies(commercial_status, active) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_companies_industry ON public.crm_companies(industry);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_company_id ON public.crm_contacts(company_id);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_assigned_to ON public.crm_contacts(assigned_to);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_created_by ON public.crm_contacts(created_by);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_email ON public.crm_contacts(lower(email));

CREATE INDEX IF NOT EXISTS idx_crm_leads_assigned_to ON public.crm_leads(assigned_to);
CREATE INDEX IF NOT EXISTS idx_crm_leads_created_by ON public.crm_leads(created_by);
CREATE INDEX IF NOT EXISTS idx_crm_leads_source_id ON public.crm_leads(source_id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_status ON public.crm_leads(status);
CREATE INDEX IF NOT EXISTS idx_crm_leads_converted_company ON public.crm_leads(converted_company_id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_converted_contact ON public.crm_leads(converted_contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_converted_opp ON public.crm_leads(converted_opportunity_id);

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_company_id ON public.crm_opportunities(company_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_contact_id ON public.crm_opportunities(contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_product_id ON public.crm_opportunities(product_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_stage_id ON public.crm_opportunities(stage_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_source_id ON public.crm_opportunities(source_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_origin_lead ON public.crm_opportunities(origin_lead_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_assigned_to ON public.crm_opportunities(assigned_to);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_created_by ON public.crm_opportunities(created_by);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_expected_close ON public.crm_opportunities(expected_close_date);

CREATE INDEX IF NOT EXISTS idx_crm_stage_history_opp_id ON public.crm_stage_history(opportunity_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_stage_history_from_stage ON public.crm_stage_history(from_stage_id);
CREATE INDEX IF NOT EXISTS idx_crm_stage_history_to_stage ON public.crm_stage_history(to_stage_id);
CREATE INDEX IF NOT EXISTS idx_crm_stage_history_changed_by ON public.crm_stage_history(changed_by);

CREATE INDEX IF NOT EXISTS idx_crm_activities_company_id ON public.crm_activities(company_id, activity_date DESC);
CREATE INDEX IF NOT EXISTS idx_crm_activities_contact_id ON public.crm_activities(contact_id, activity_date DESC);
CREATE INDEX IF NOT EXISTS idx_crm_activities_opp_id ON public.crm_activities(opportunity_id, activity_date DESC);
CREATE INDEX IF NOT EXISTS idx_crm_activities_lead_id ON public.crm_activities(lead_id);
CREATE INDEX IF NOT EXISTS idx_crm_activities_type_id ON public.crm_activities(activity_type_id);
CREATE INDEX IF NOT EXISTS idx_crm_activities_assigned_to ON public.crm_activities(assigned_to, activity_date DESC);
CREATE INDEX IF NOT EXISTS idx_crm_activities_created_by ON public.crm_activities(created_by);

CREATE INDEX IF NOT EXISTS idx_crm_tasks_assigned_status_due ON public.crm_tasks(assigned_to, status, due_date);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_created_by ON public.crm_tasks(created_by);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_company_id ON public.crm_tasks(company_id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_contact_id ON public.crm_tasks(contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_opp_id ON public.crm_tasks(opportunity_id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_lead_id ON public.crm_tasks(lead_id);

CREATE INDEX IF NOT EXISTS idx_crm_events_start_end ON public.crm_events(start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_crm_events_assigned_to ON public.crm_events(assigned_to, start_at);
CREATE INDEX IF NOT EXISTS idx_crm_events_created_by ON public.crm_events(created_by);
CREATE INDEX IF NOT EXISTS idx_crm_events_company_id ON public.crm_events(company_id);
CREATE INDEX IF NOT EXISTS idx_crm_events_contact_id ON public.crm_events(contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_events_opp_id ON public.crm_events(opportunity_id);

CREATE INDEX IF NOT EXISTS idx_crm_event_attendees_event_id ON public.crm_event_attendees(event_id);
CREATE INDEX IF NOT EXISTS idx_crm_event_attendees_user_id ON public.crm_event_attendees(user_id);

CREATE INDEX IF NOT EXISTS idx_crm_notes_company_id ON public.crm_notes(company_id);
CREATE INDEX IF NOT EXISTS idx_crm_notes_contact_id ON public.crm_notes(contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_notes_opp_id ON public.crm_notes(opportunity_id);
CREATE INDEX IF NOT EXISTS idx_crm_notes_lead_id ON public.crm_notes(lead_id);
CREATE INDEX IF NOT EXISTS idx_crm_notes_created_by ON public.crm_notes(created_by);

CREATE INDEX IF NOT EXISTS idx_crm_attachments_company_id ON public.crm_attachments(company_id);
CREATE INDEX IF NOT EXISTS idx_crm_attachments_contact_id ON public.crm_attachments(contact_id);
CREATE INDEX IF NOT EXISTS idx_crm_attachments_opp_id ON public.crm_attachments(opportunity_id);
CREATE INDEX IF NOT EXISTS idx_crm_attachments_uploaded_by ON public.crm_attachments(uploaded_by);

CREATE INDEX IF NOT EXISTS idx_crm_audit_logs_created_at ON public.crm_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_audit_logs_actor_id ON public.crm_audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_crm_audit_logs_entity ON public.crm_audit_logs(entity_type, entity_id);

-- ==============================================================================
-- 5. FUNCIONES DE SEGURIDAD EN ESQUEMA PRIVADO Y TRIGGERS
-- ==============================================================================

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
      AND EXISTS (
        SELECT 1
        FROM public.user_modules um
        INNER JOIN public.modules m ON m.id = um.module_id
        WHERE um.user_id = (SELECT auth.uid())
          AND m.slug = 'crm'
          AND m.active = true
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
    (SELECT value FROM public.crm_settings WHERE key = 'visibility_scope' LIMIT 1),
    'own'
  );
$$;

CREATE OR REPLACE FUNCTION private.crm_can_access_record(p_assigned_to UUID, p_created_by UUID)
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
      AND (
        private.crm_visibility_scope() = 'all'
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
      AND (
        private.crm_visibility_scope() = 'all'
        OR EXISTS (
          SELECT 1
          FROM public.crm_companies c
          WHERE c.id = p_company_id
            AND (c.assigned_to = (SELECT auth.uid()) OR c.created_by = (SELECT auth.uid()))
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
      AND (
        private.crm_visibility_scope() = 'all'
        OR EXISTS (
          SELECT 1
          FROM public.crm_opportunities o
          WHERE o.id = p_opportunity_id
            AND (
              o.assigned_to = (SELECT auth.uid())
              OR o.created_by = (SELECT auth.uid())
              OR (o.company_id IS NOT NULL AND private.crm_can_access_company(o.company_id))
            )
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
          AND (
            (NOT e.is_private AND private.crm_visibility_scope() = 'all')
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

REVOKE ALL ON FUNCTION private.has_crm_access() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_crm_access() TO authenticated;

REVOKE ALL ON FUNCTION private.crm_visibility_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.crm_visibility_scope() TO authenticated;

REVOKE ALL ON FUNCTION private.crm_can_access_record(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.crm_can_access_record(UUID, UUID) TO authenticated;

REVOKE ALL ON FUNCTION private.crm_can_access_company(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.crm_can_access_company(UUID) TO authenticated;

REVOKE ALL ON FUNCTION private.crm_can_access_opportunity(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.crm_can_access_opportunity(UUID) TO authenticated;

REVOKE ALL ON FUNCTION private.crm_can_access_event(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.crm_can_access_event(UUID) TO authenticated;

-- Trigger de auditoría automática de cambios de etapa en crm_opportunities
CREATE OR REPLACE FUNCTION public.crm_log_opportunity_stage_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.crm_stage_history (opportunity_id, from_stage_id, to_stage_id, changed_by, note)
    VALUES (NEW.id, NULL, NEW.stage_id, COALESCE(NEW.updated_by, NEW.created_by, (SELECT auth.uid())), 'Oportunidad creada');
  ELSIF TG_OP = 'UPDATE' AND NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
    INSERT INTO public.crm_stage_history (opportunity_id, from_stage_id, to_stage_id, changed_by, note)
    VALUES (NEW.id, OLD.stage_id, NEW.stage_id, COALESCE(NEW.updated_by, (SELECT auth.uid())), '');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_log_opportunity_stage_change() FROM PUBLIC, anon, authenticated;

-- Triggers updated_at
CREATE TRIGGER trg_crm_catalog_items_updated_at BEFORE UPDATE ON public.crm_catalog_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_lead_sources_updated_at BEFORE UPDATE ON public.crm_lead_sources FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_activity_types_updated_at BEFORE UPDATE ON public.crm_activity_types FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_products_updated_at BEFORE UPDATE ON public.crm_products FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_pipeline_stages_updated_at BEFORE UPDATE ON public.crm_pipeline_stages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_companies_updated_at BEFORE UPDATE ON public.crm_companies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_contacts_updated_at BEFORE UPDATE ON public.crm_contacts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_leads_updated_at BEFORE UPDATE ON public.crm_leads FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_opportunities_updated_at BEFORE UPDATE ON public.crm_opportunities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_activities_updated_at BEFORE UPDATE ON public.crm_activities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_tasks_updated_at BEFORE UPDATE ON public.crm_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_events_updated_at BEFORE UPDATE ON public.crm_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_crm_notes_updated_at BEFORE UPDATE ON public.crm_notes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_crm_opportunities_stage_history
  AFTER INSERT OR UPDATE OF stage_id ON public.crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_opportunity_stage_change();

-- ==============================================================================
-- 6. ROW LEVEL SECURITY (RLS) EN LAS 18 TABLAS CRM
-- ==============================================================================

ALTER TABLE public.crm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_lead_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activity_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_pipeline_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_stage_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_event_attendees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_audit_logs ENABLE ROW LEVEL SECURITY;

-- Catálogos y configuración (lectura usuarios con CRM, escritura solo ADMIN)
CREATE POLICY "crm_settings_select" ON public.crm_settings FOR SELECT TO authenticated USING (private.has_crm_access());
CREATE POLICY "crm_settings_write_admin" ON public.crm_settings FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

CREATE POLICY "crm_catalog_items_select" ON public.crm_catalog_items FOR SELECT TO authenticated USING (private.has_crm_access());
CREATE POLICY "crm_catalog_items_write_admin" ON public.crm_catalog_items FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

CREATE POLICY "crm_lead_sources_select" ON public.crm_lead_sources FOR SELECT TO authenticated USING (private.has_crm_access());
CREATE POLICY "crm_lead_sources_write_admin" ON public.crm_lead_sources FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

CREATE POLICY "crm_activity_types_select" ON public.crm_activity_types FOR SELECT TO authenticated USING (private.has_crm_access());
CREATE POLICY "crm_activity_types_write_admin" ON public.crm_activity_types FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

CREATE POLICY "crm_products_select" ON public.crm_products FOR SELECT TO authenticated USING (private.has_crm_access());
CREATE POLICY "crm_products_write_admin" ON public.crm_products FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

CREATE POLICY "crm_pipeline_stages_select" ON public.crm_pipeline_stages FOR SELECT TO authenticated USING (private.has_crm_access());
CREATE POLICY "crm_pipeline_stages_write_admin" ON public.crm_pipeline_stages FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

-- crm_companies
CREATE POLICY "crm_companies_select" ON public.crm_companies FOR SELECT TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by));
CREATE POLICY "crm_companies_insert" ON public.crm_companies FOR INSERT TO authenticated
  WITH CHECK (private.has_crm_access() AND (private.is_admin() OR created_by = (SELECT auth.uid())));
CREATE POLICY "crm_companies_update" ON public.crm_companies FOR UPDATE TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by))
  WITH CHECK (private.has_crm_access());
CREATE POLICY "crm_companies_delete_admin" ON public.crm_companies FOR DELETE TO authenticated
  USING (private.is_admin());

-- crm_contacts
CREATE POLICY "crm_contacts_select" ON public.crm_contacts FOR SELECT TO authenticated
  USING (
    private.crm_can_access_record(assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  );
CREATE POLICY "crm_contacts_insert" ON public.crm_contacts FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR created_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
  );
CREATE POLICY "crm_contacts_update" ON public.crm_contacts FOR UPDATE TO authenticated
  USING (
    private.crm_can_access_record(assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  )
  WITH CHECK (
    private.has_crm_access()
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
  );
CREATE POLICY "crm_contacts_delete_admin" ON public.crm_contacts FOR DELETE TO authenticated
  USING (private.is_admin());

-- crm_leads
CREATE POLICY "crm_leads_select" ON public.crm_leads FOR SELECT TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by));
CREATE POLICY "crm_leads_insert" ON public.crm_leads FOR INSERT TO authenticated
  WITH CHECK (private.has_crm_access() AND (private.is_admin() OR created_by = (SELECT auth.uid())));
CREATE POLICY "crm_leads_update" ON public.crm_leads FOR UPDATE TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by))
  WITH CHECK (private.has_crm_access());
CREATE POLICY "crm_leads_delete_admin" ON public.crm_leads FOR DELETE TO authenticated
  USING (private.is_admin());

-- crm_opportunities
CREATE POLICY "crm_opportunities_select" ON public.crm_opportunities FOR SELECT TO authenticated
  USING (
    private.crm_can_access_record(assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  );
CREATE POLICY "crm_opportunities_insert" ON public.crm_opportunities FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR created_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
  );
CREATE POLICY "crm_opportunities_update" ON public.crm_opportunities FOR UPDATE TO authenticated
  USING (
    private.crm_can_access_record(assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
  )
  WITH CHECK (
    private.has_crm_access()
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
  );
CREATE POLICY "crm_opportunities_delete_admin" ON public.crm_opportunities FOR DELETE TO authenticated
  USING (private.is_admin());

-- crm_stage_history (solo lectura de oportunidades accesibles; inserción vía trigger SECURITY DEFINER)
CREATE POLICY "crm_stage_history_select" ON public.crm_stage_history FOR SELECT TO authenticated
  USING (private.crm_can_access_opportunity(opportunity_id));

-- crm_activities
CREATE POLICY "crm_activities_select" ON public.crm_activities FOR SELECT TO authenticated
  USING (
    private.crm_can_access_record(assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
    OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_activities_insert" ON public.crm_activities FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR created_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
    AND (opportunity_id IS NULL OR private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_activities_update" ON public.crm_activities FOR UPDATE TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by))
  WITH CHECK (private.has_crm_access());
CREATE POLICY "crm_activities_delete" ON public.crm_activities FOR DELETE TO authenticated
  USING (private.is_admin() OR (private.has_crm_access() AND created_by = (SELECT auth.uid())));

-- crm_tasks
CREATE POLICY "crm_tasks_select" ON public.crm_tasks FOR SELECT TO authenticated
  USING (
    private.crm_can_access_record(assigned_to, created_by)
    OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
    OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_tasks_insert" ON public.crm_tasks FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR created_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
    AND (opportunity_id IS NULL OR private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_tasks_update" ON public.crm_tasks FOR UPDATE TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by))
  WITH CHECK (private.has_crm_access());
CREATE POLICY "crm_tasks_delete" ON public.crm_tasks FOR DELETE TO authenticated
  USING (private.is_admin() OR (private.has_crm_access() AND created_by = (SELECT auth.uid())));

-- crm_events y crm_event_attendees
CREATE POLICY "crm_events_select" ON public.crm_events FOR SELECT TO authenticated
  USING (private.crm_can_access_event(id));
CREATE POLICY "crm_events_insert" ON public.crm_events FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR created_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
    AND (opportunity_id IS NULL OR private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_events_update" ON public.crm_events FOR UPDATE TO authenticated
  USING (private.crm_can_access_record(assigned_to, created_by))
  WITH CHECK (private.has_crm_access());
CREATE POLICY "crm_events_delete" ON public.crm_events FOR DELETE TO authenticated
  USING (private.is_admin() OR (private.has_crm_access() AND created_by = (SELECT auth.uid())));

CREATE POLICY "crm_event_attendees_select" ON public.crm_event_attendees FOR SELECT TO authenticated
  USING (private.crm_can_access_event(event_id));
CREATE POLICY "crm_event_attendees_insert" ON public.crm_event_attendees FOR INSERT TO authenticated
  WITH CHECK (private.crm_can_access_event(event_id));
CREATE POLICY "crm_event_attendees_update" ON public.crm_event_attendees FOR UPDATE TO authenticated
  USING (private.crm_can_access_event(event_id))
  WITH CHECK (private.crm_can_access_event(event_id));
CREATE POLICY "crm_event_attendees_delete" ON public.crm_event_attendees FOR DELETE TO authenticated
  USING (private.crm_can_access_event(event_id));

-- crm_notes
CREATE POLICY "crm_notes_select" ON public.crm_notes FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND (
        created_by = (SELECT auth.uid())
        OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
        OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
      )
    )
  );
CREATE POLICY "crm_notes_insert" ON public.crm_notes FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR created_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
    AND (opportunity_id IS NULL OR private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_notes_update" ON public.crm_notes FOR UPDATE TO authenticated
  USING (private.is_admin() OR (private.has_crm_access() AND created_by = (SELECT auth.uid())))
  WITH CHECK (private.has_crm_access());
CREATE POLICY "crm_notes_delete" ON public.crm_notes FOR DELETE TO authenticated
  USING (private.is_admin() OR (private.has_crm_access() AND created_by = (SELECT auth.uid())));

-- crm_attachments
CREATE POLICY "crm_attachments_select" ON public.crm_attachments FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (
      private.has_crm_access()
      AND (
        uploaded_by = (SELECT auth.uid())
        OR (company_id IS NOT NULL AND private.crm_can_access_company(company_id))
        OR (opportunity_id IS NOT NULL AND private.crm_can_access_opportunity(opportunity_id))
      )
    )
  );
CREATE POLICY "crm_attachments_insert" ON public.crm_attachments FOR INSERT TO authenticated
  WITH CHECK (
    private.has_crm_access()
    AND (private.is_admin() OR uploaded_by = (SELECT auth.uid()))
    AND (company_id IS NULL OR private.crm_can_access_company(company_id))
    AND (opportunity_id IS NULL OR private.crm_can_access_opportunity(opportunity_id))
  );
CREATE POLICY "crm_attachments_delete" ON public.crm_attachments FOR DELETE TO authenticated
  USING (private.is_admin() OR (private.has_crm_access() AND uploaded_by = (SELECT auth.uid())));

-- crm_audit_logs (solo lectura ADMIN; escritura vía servidor service_role o insert propio autenticado con CRM)
CREATE POLICY "crm_audit_logs_select_admin" ON public.crm_audit_logs FOR SELECT TO authenticated
  USING (private.is_admin());
CREATE POLICY "crm_audit_logs_insert_crm" ON public.crm_audit_logs FOR INSERT TO authenticated
  WITH CHECK (private.has_crm_access() AND actor_id = (SELECT auth.uid()));

-- ==============================================================================
-- 7. CATÁLOGOS INICIALES DE CONFIGURACIÓN (SIN DATOS COMERCIALES FICTICIOS)
-- ==============================================================================

INSERT INTO public.crm_settings (key, value, description) VALUES
  ('visibility_scope', 'own', 'Alcance de visibilidad para usuarios rol USER: own (mis registros) o all (todos los registros del equipo).'),
  ('default_currency', 'CLP', 'Moneda por defecto al crear nuevas oportunidades (CLP, UF, USD).'),
  ('timezone', 'America/Santiago', 'Zona horaria oficial del calendario y reportes del CRM.'),
  ('uf_reference_clp', '38500', 'Valor referencial UF en CLP para comparativas multi-moneda en analítica.'),
  ('usd_reference_clp', '960', 'Valor referencial USD en CLP para comparativas multi-moneda en analítica.')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.crm_pipeline_stages (code, name, default_probability, color, is_won, is_lost, sort_order) VALUES
  ('calificacion', 'Calificación', 15, '#64748B', false, false, 1),
  ('analisis', 'Análisis de necesidades', 30, '#0284C7', false, false, 2),
  ('reunion', 'Reunión comercial', 45, '#159F91', false, false, 3),
  ('propuesta', 'Propuesta enviada', 65, '#D99A55', false, false, 4),
  ('negociacion', 'Negociación', 85, '#B97A35', false, false, 5),
  ('ganada', 'Ganada', 100, '#16A34A', true, false, 6),
  ('perdida', 'Perdida', 0, '#DC2626', false, true, 7)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.crm_lead_sources (name, description, sort_order) VALUES
  ('Sitio Web Findex', 'Formulario de contacto o solicitud de demo en el sitio corporativo', 1),
  ('Referido', 'Recomendación de cliente actual o socio estratégico', 2),
  ('LinkedIn', 'Contacto comercial o campaña en LinkedIn', 3),
  ('Evento / Networking', 'Seminarios, ferias empresariales y reuniones gremiales', 4),
  ('Prospección Directa', 'Búsqueda saliente del equipo comercial', 5),
  ('Partner ERP', 'Derivación desde consultores o integradores de ERP', 6),
  ('Otro', 'Otros canales de captación', 7)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.crm_activity_types (code, name, icon, color, sort_order) VALUES
  ('llamada', 'Llamada', 'Phone', '#0284C7', 1),
  ('correo', 'Correo', 'Mail', '#6366F1', 2),
  ('reunion', 'Reunión', 'Users', '#159F91', 3),
  ('visita', 'Visita', 'Building2', '#D99A55', 4),
  ('videoconferencia', 'Videoconferencia', 'Video', '#0F7E73', 5),
  ('nota', 'Nota', 'FileText', '#64748B', 6),
  ('seguimiento', 'Seguimiento', 'Clock', '#B97A35', 7),
  ('otro', 'Otro', 'Activity', '#0D1B2A', 8)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.crm_products (name, description, default_price, currency, sort_order) VALUES
  ('Implementación BI Financiero', 'Modelamiento de datos ERP y tableros ejecutivos de EERR y Balance', 0, 'UF', 1),
  ('Control Presupuestario y Flujo de Caja', 'Tableros de presupuesto, tesorería y proyección bancaria semanal', 0, 'UF', 2),
  ('Control de Gestión y Proyectos', 'Rentabilidad por centro de costo, proyectos y distribución de HH', 0, 'UF', 3),
  ('Suscripción Plataforma Findex', 'Servicio mensual de mantención, intranet privada y actualización', 0, 'UF', 4),
  ('Consultoría Financiera a Medida', 'Asesoría especializada en control de gestión y automatización', 0, 'UF', 5)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.crm_catalog_items (catalog_type, code, label, color, sort_order) VALUES
  -- Industrias
  ('industry', 'servicios', 'Servicios Profesionales', '#0D1B2A', 1),
  ('industry', 'construccion', 'Construcción e Inmobiliaria', '#B97A35', 2),
  ('industry', 'ingenieria', 'Ingeniería y Minería', '#159F91', 3),
  ('industry', 'comercio', 'Comercio y Retail', '#0284C7', 4),
  ('industry', 'manufactura', 'Industria y Manufactura', '#475569', 5),
  ('industry', 'tecnologia', 'Tecnología y Software', '#6366F1', 6),
  ('industry', 'logistica', 'Transporte y Logística', '#0F7E73', 7),
  ('industry', 'salud', 'Salud y Clínicas', '#16A34A', 8),
  ('industry', 'agroindustria', 'Agroindustria y Alimentos', '#CA8A04', 9),
  ('industry', 'otra', 'Otra industria', '#64748B', 10),
  -- Estados comerciales de empresa
  ('company_status', 'prospecto', 'Prospecto', '#64748B', 1),
  ('company_status', 'en_negociacion', 'En negociación', '#D99A55', 2),
  ('company_status', 'activo', 'Cliente activo', '#159F91', 3),
  ('company_status', 'inactivo', 'Inactivo', '#94A3B8', 4),
  ('company_status', 'ex_cliente', 'Ex-cliente', '#DC2626', 5),
  -- Estados de prospecto
  ('lead_status', 'nuevo', 'Nuevo', '#0284C7', 1),
  ('lead_status', 'contactado', 'Contactado', '#6366F1', 2),
  ('lead_status', 'calificado', 'Calificado', '#159F91', 3),
  ('lead_status', 'no_calificado', 'No calificado', '#94A3B8', 4),
  ('lead_status', 'convertido', 'Convertido', '#16A34A', 5),
  -- Motivos de pérdida
  ('loss_reason', 'precio', 'Precio / Presupuesto', '#DC2626', 1),
  ('loss_reason', 'postergado', 'Proyecto postergado', '#D99A55', 2),
  ('loss_reason', 'competidor', 'Seleccionó competidor', '#B91C1C', 3),
  ('loss_reason', 'alcance', 'Alcance técnico no compatible', '#64748B', 4),
  ('loss_reason', 'sin_respuesta', 'Sin respuesta del cliente', '#94A3B8', 5),
  ('loss_reason', 'otro', 'Otro motivo', '#475569', 6),
  -- Prioridades
  ('priority', 'baja', 'Baja', '#64748B', 1),
  ('priority', 'media', 'Media', '#0284C7', 2),
  ('priority', 'alta', 'Alta', '#D99A55', 3),
  ('priority', 'urgente', 'Urgente', '#DC2626', 4)
ON CONFLICT (catalog_type, code) DO NOTHING;

-- ==============================================================================
-- 8. REGISTRO DEL MÓDULO "FINDEX CRM" EN EL MOTOR UNIVERSAL DE MÓDULOS
-- ==============================================================================

INSERT INTO public.categories (name, description, icon, sort_order, active)
VALUES (
  'Gestión Comercial',
  'Aplicaciones y herramientas de gestión comercial, CRM y seguimiento de clientes.',
  'Briefcase',
  0,
  true
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.modules (
  name,
  slug,
  description,
  category_id,
  category,
  module_type,
  render_mode,
  source_url,
  icon,
  config,
  sort_order,
  active
)
SELECT
  'Findex CRM',
  'crm',
  'Plataforma integral de gestión comercial: empresas, ficha 360°, contactos, prospectos, pipeline Kanban, calendario, actividades, tareas y reportes ejecutivos.',
  (SELECT id FROM public.categories WHERE name = 'Gestión Comercial' LIMIT 1),
  'Gestión Comercial',
  'APP',
  'INTERNAL_COMPONENT',
  NULL,
  'BriefcaseBusiness',
  '{"app_key": "findex-crm", "full_bleed": true}'::jsonb,
  0,
  true
ON CONFLICT (slug) DO NOTHING;

-- Asignar Findex CRM a los administradores activos existentes
INSERT INTO public.user_modules (user_id, module_id, assigned_by, is_favorite)
SELECT
  p.id,
  m.id,
  p.id,
  true
FROM public.profiles p
CROSS JOIN public.modules m
WHERE p.role = 'ADMIN'
  AND p.active = true
  AND m.slug = 'crm'
ON CONFLICT (user_id, module_id) DO NOTHING;
