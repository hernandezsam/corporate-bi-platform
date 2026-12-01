-- ==============================================================================
-- PATRÓN DE JORNADA SEMANAL HH POR DÍA DE LA SEMANA (PERSISTENTE POR EMPRESA)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.frp_hh_patron (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  lunes NUMERIC(4, 2) NOT NULL DEFAULT 9 CHECK (lunes >= 0 AND lunes <= 24),
  martes NUMERIC(4, 2) NOT NULL DEFAULT 9 CHECK (martes >= 0 AND martes <= 24),
  miercoles NUMERIC(4, 2) NOT NULL DEFAULT 9 CHECK (miercoles >= 0 AND miercoles <= 24),
  jueves NUMERIC(4, 2) NOT NULL DEFAULT 9 CHECK (jueves >= 0 AND jueves <= 24),
  viernes NUMERIC(4, 2) NOT NULL DEFAULT 8 CHECK (viernes >= 0 AND viernes <= 24),
  sabado NUMERIC(4, 2) NOT NULL DEFAULT 0 CHECK (sabado >= 0 AND sabado <= 24),
  domingo NUMERIC(4, 2) NOT NULL DEFAULT 0 CHECK (domingo >= 0 AND domingo <= 24),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_hh_patron_org ON public.frp_hh_patron(organization_id);

ALTER TABLE public.frp_hh_patron ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'frp_hh_patron'
      AND policyname = 'frp_hh_patron_org_isolation'
  ) THEN
    CREATE POLICY frp_hh_patron_org_isolation
      ON public.frp_hh_patron
      FOR ALL
      TO authenticated
      USING (private.is_admin() OR organization_id = private.current_org_id())
      WITH CHECK (private.is_admin() OR organization_id = private.current_org_id());
  END IF;
END $$;
