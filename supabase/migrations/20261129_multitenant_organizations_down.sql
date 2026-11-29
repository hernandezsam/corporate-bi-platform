-- ==============================================================================
-- ROLLBACK ARQUITECTURA MULTI-EMPRESA (DOWN)
-- ==============================================================================
-- Advertencia: ejecutar solo si existen datos únicamente en la organización base
-- 'Findex' o si se desea volver explícitamente a modo mono-empresa.

DROP TRIGGER IF EXISTS trg_organizations_seed_crm ON public.organizations;
DROP FUNCTION IF EXISTS public.organizations_seed_crm_trigger();
DROP FUNCTION IF EXISTS private.seed_crm_defaults_for_org(UUID);
DROP FUNCTION IF EXISTS private.crm_can_access_org_record(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS private.is_org_admin();
DROP FUNCTION IF EXISTS private.current_org_id();

DROP TABLE IF EXISTS public.organization_modules;
-- Nota: eliminar organization_id de profiles y crm_* requiere primero restaurar
-- las políticas y constraints mono-empresa desde 20261129_findex_crm_schema_up.sql.
