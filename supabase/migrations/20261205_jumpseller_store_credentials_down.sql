-- Rollback: credenciales cifradas por tienda Jumpseller
DROP TABLE IF EXISTS public.jumpseller_store_credentials CASCADE;

UPDATE public.jumpseller_stores
SET credentials_source = 'env'
WHERE credentials_source = 'store_encrypted';

ALTER TABLE public.jumpseller_stores
  DROP CONSTRAINT IF EXISTS jumpseller_stores_credentials_source_check;

ALTER TABLE public.jumpseller_stores
  ADD CONSTRAINT jumpseller_stores_credentials_source_check
  CHECK (credentials_source IN ('env', 'vault'));
