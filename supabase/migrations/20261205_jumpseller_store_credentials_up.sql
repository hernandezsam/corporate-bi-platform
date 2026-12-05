-- ==============================================================================
-- CREDENCIALES CIFRADAS POR EMPRESA / TIENDA JUMPSELLER (MULTI-TENANT)
-- Tabla aislada sin políticas de lectura cliente: acceso exclusivo de servidor
-- (service role) con cifrado AES-256-GCM a nivel de aplicación.
-- ==============================================================================

ALTER TABLE public.jumpseller_stores
  DROP CONSTRAINT IF EXISTS jumpseller_stores_credentials_source_check;

ALTER TABLE public.jumpseller_stores
  ADD CONSTRAINT jumpseller_stores_credentials_source_check
  CHECK (credentials_source IN ('env', 'vault', 'store_encrypted'));

CREATE TABLE IF NOT EXISTS public.jumpseller_store_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL UNIQUE REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  login_encrypted TEXT NOT NULL,
  authtoken_encrypted TEXT NOT NULL,
  hooks_token_encrypted TEXT,
  login_hint TEXT NOT NULL DEFAULT '',
  has_hooks_token BOOLEAN NOT NULL DEFAULT false,
  key_version INT NOT NULL DEFAULT 1,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jumpseller_store_creds_org
  ON public.jumpseller_store_credentials(organization_id);

-- RLS habilitado sin políticas para anon/authenticated => DENEGACIÓN TOTAL desde cliente.
-- Solo accesible mediante service_role en Route Handlers validados por empresa y rol admin.
ALTER TABLE public.jumpseller_store_credentials ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.jumpseller_store_credentials FROM PUBLIC;
REVOKE ALL ON public.jumpseller_store_credentials FROM anon;
REVOKE ALL ON public.jumpseller_store_credentials FROM authenticated;
