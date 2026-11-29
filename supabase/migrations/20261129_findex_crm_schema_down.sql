-- ==============================================================================
-- FINDEX CRM — ROLLBACK COMPLETO DEL ESQUEMA (DOWN)
-- ==============================================================================
-- Elimina exclusivamente los objetos crm_* y el registro del módulo slug = 'crm',
-- preservando intactos profiles, reports, user_reports, modules y demás módulos.

DELETE FROM public.modules WHERE slug = 'crm';

DROP TABLE IF EXISTS public.crm_audit_logs CASCADE;
DROP TABLE IF EXISTS public.crm_attachments CASCADE;
DROP TABLE IF EXISTS public.crm_notes CASCADE;
DROP TABLE IF EXISTS public.crm_event_attendees CASCADE;
DROP TABLE IF EXISTS public.crm_events CASCADE;
DROP TABLE IF EXISTS public.crm_tasks CASCADE;
DROP TABLE IF EXISTS public.crm_activities CASCADE;
DROP TABLE IF EXISTS public.crm_stage_history CASCADE;
DROP TABLE IF EXISTS public.crm_opportunities CASCADE;
DROP TABLE IF EXISTS public.crm_leads CASCADE;
DROP TABLE IF EXISTS public.crm_contacts CASCADE;
DROP TABLE IF EXISTS public.crm_companies CASCADE;
DROP TABLE IF EXISTS public.crm_pipeline_stages CASCADE;
DROP TABLE IF EXISTS public.crm_products CASCADE;
DROP TABLE IF EXISTS public.crm_activity_types CASCADE;
DROP TABLE IF EXISTS public.crm_lead_sources CASCADE;
DROP TABLE IF EXISTS public.crm_catalog_items CASCADE;
DROP TABLE IF EXISTS public.crm_settings CASCADE;

DROP FUNCTION IF EXISTS public.crm_log_opportunity_stage_change();
DROP FUNCTION IF EXISTS private.crm_can_access_event(UUID);
DROP FUNCTION IF EXISTS private.crm_can_access_opportunity(UUID);
DROP FUNCTION IF EXISTS private.crm_can_access_company(UUID);
DROP FUNCTION IF EXISTS private.crm_can_access_record(UUID, UUID);
DROP FUNCTION IF EXISTS private.crm_visibility_scope();
DROP FUNCTION IF EXISTS private.has_crm_access();
