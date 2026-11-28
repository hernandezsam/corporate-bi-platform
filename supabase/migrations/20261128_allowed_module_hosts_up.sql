-- ==============================================================================
-- DOMINIOS EXTERNOS AUTORIZADOS PARA MÓDULOS (UP) — Aditivo y Reversible
-- ==============================================================================
-- Permite a los administradores autorizar o revocar dominios HTTPS para módulos
-- HTML y PDF directamente desde /admin/modulos, sin redesplegar Render.

CREATE TABLE IF NOT EXISTS public.allowed_module_hosts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hostname TEXT NOT NULL UNIQUE CHECK (
    hostname ~ '^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$'
  ),
  host_type TEXT NOT NULL DEFAULT 'HTML' CHECK (host_type IN ('HTML', 'PDF', 'ALL')),
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_allowed_module_hosts_active_type
  ON public.allowed_module_hosts(active, host_type);
CREATE INDEX IF NOT EXISTS idx_allowed_module_hosts_created_by
  ON public.allowed_module_hosts(created_by);

CREATE TRIGGER trg_allowed_module_hosts_updated_at
  BEFORE UPDATE ON public.allowed_module_hosts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.allowed_module_hosts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "allowed_module_hosts_select_active_or_admin"
  ON public.allowed_module_hosts
  FOR SELECT
  TO authenticated
  USING (
    private.is_admin()
    OR (private.is_active_user() AND active = true)
  );

CREATE POLICY "allowed_module_hosts_insert_admin_only"
  ON public.allowed_module_hosts
  FOR INSERT
  TO authenticated
  WITH CHECK (private.is_admin());

CREATE POLICY "allowed_module_hosts_update_admin_only"
  ON public.allowed_module_hosts
  FOR UPDATE
  TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

CREATE POLICY "allowed_module_hosts_delete_admin_only"
  ON public.allowed_module_hosts
  FOR DELETE
  TO authenticated
  USING (private.is_admin());
