-- ==============================================================================
-- MÓDULOS ÚNICOS POR EMPRESA (SALVO FINDEX CRM COMPARTIDO) — UP
-- ==============================================================================
-- 100% aditivo.
-- - Findex CRM (slug = 'crm') queda marcado como is_shared = true (multi-tenant).
-- - Todos los demás módulos pertenecen exclusivamente a UNA organización
--   (modules.organization_id NOT NULL).

ALTER TABLE public.modules
  ADD COLUMN IF NOT EXISTS is_shared BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

-- 1. Marcar Findex CRM como módulo compartido multi-tenant
UPDATE public.modules
SET is_shared = true, organization_id = NULL
WHERE slug = 'crm';

-- 2. Asignar organization_id a los módulos no compartidos existentes:
--    a) Si ya está asignado en organization_modules, toma esa empresa (priorizando la primera asignación).
--    b) Si no está asignado en organization_modules, se asigna a la empresa matriz 'Findex'.
UPDATE public.modules m
SET organization_id = COALESCE(
  (
    SELECT om.organization_id
    FROM public.organization_modules om
    WHERE om.module_id = m.id
    ORDER BY om.assigned_at ASC
    LIMIT 1
  ),
  (SELECT id FROM public.organizations WHERE slug = 'findex' LIMIT 1)
)
WHERE m.is_shared = false
  AND m.organization_id IS NULL;

-- 3. Asegurar que cada módulo único esté vinculado a su empresa dueña en organization_modules
INSERT INTO public.organization_modules (organization_id, module_id)
SELECT m.organization_id, m.id
FROM public.modules m
WHERE m.is_shared = false
  AND m.organization_id IS NOT NULL
ON CONFLICT (organization_id, module_id) DO NOTHING;

-- 4. Limpiar vínculos cruzados en organization_modules que no coincidan con la empresa dueña
DELETE FROM public.organization_modules om
USING public.modules m
WHERE om.module_id = m.id
  AND m.is_shared = false
  AND om.organization_id <> m.organization_id;

-- 5. Garantizar integridad estructural: compartido => sin dueño único; no compartido => dueño obligatorio
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.modules'::regclass
      AND conname = 'modules_shared_or_owned_check'
  ) THEN
    ALTER TABLE public.modules
      ADD CONSTRAINT modules_shared_or_owned_check CHECK (
        (is_shared = true AND organization_id IS NULL)
        OR (is_shared = false AND organization_id IS NOT NULL)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_modules_organization_id ON public.modules(organization_id);
CREATE INDEX IF NOT EXISTS idx_modules_is_shared ON public.modules(is_shared);

-- 6. Endurecer private.can_access_module() con propiedad estricta por empresa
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
          AND (
            -- Caso A: Módulo compartido multi-tenant (ej. Findex CRM)
            (
              m.is_shared = true
              AND (
                EXISTS (
                  SELECT 1
                  FROM public.organization_modules om
                  WHERE om.module_id = m.id
                    AND om.organization_id = private.current_org_id()
                )
                OR EXISTS (
                  SELECT 1
                  FROM public.user_modules um
                  WHERE um.module_id = m.id
                    AND um.user_id = (SELECT auth.uid())
                )
              )
            )
            -- Caso B: Módulo único de empresa — solo accesible por usuarios de esa misma empresa
            OR (
              m.is_shared = false
              AND m.organization_id = private.current_org_id()
              AND (
                EXISTS (
                  SELECT 1
                  FROM public.organization_modules om
                  WHERE om.module_id = m.id
                    AND om.organization_id = private.current_org_id()
                )
                OR EXISTS (
                  SELECT 1
                  FROM public.user_modules um
                  WHERE um.module_id = m.id
                    AND um.user_id = (SELECT auth.uid())
                )
              )
            )
          )
      )
    );
$$;
