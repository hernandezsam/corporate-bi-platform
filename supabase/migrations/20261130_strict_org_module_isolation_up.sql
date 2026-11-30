-- ==============================================================================
-- AISLAMIENTO ESTRICTO DE MÓDULOS POR EMPRESA (UP)
-- ==============================================================================
-- Garantiza a nivel de PostgreSQL RLS que ningún usuario (USER u ORG_ADMIN)
-- asignado a una empresa pueda ver un módulo asignado exclusivamente a otra
-- empresa en public.organization_modules (incluso si existiera un registro
-- residual en public.user_modules).

CREATE OR REPLACE FUNCTION private.can_access_module(p_module_id UUID)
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
        FROM public.modules m
        WHERE m.id = p_module_id
          AND m.active = true
      )
      AND (
        -- 1. Módulo asignado explícitamente a la empresa del usuario
        EXISTS (
          SELECT 1
          FROM public.organization_modules om
          WHERE om.module_id = p_module_id
            AND om.organization_id = private.current_org_id()
        )
        -- 2. O asignado directamente al usuario SOLO SI no pertenece exclusivamente a otra(s) empresa(s)
        OR (
          EXISTS (
            SELECT 1
            FROM public.user_modules um
            WHERE um.module_id = p_module_id
              AND um.user_id = (SELECT auth.uid())
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.organization_modules om_other
            WHERE om_other.module_id = p_module_id
              AND om_other.organization_id <> private.current_org_id()
          )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION private.can_access_module(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_access_module(UUID) TO authenticated;

ALTER POLICY modules_select_assigned_or_admin ON public.modules
  USING (private.can_access_module(id));

CREATE OR REPLACE FUNCTION private.has_crm_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.modules m
      WHERE m.slug = 'crm'
        AND m.active = true
        AND private.can_access_module(m.id)
    );
$$;
