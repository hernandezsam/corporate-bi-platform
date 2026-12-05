-- ==============================================================================
-- ROLLBACK REVERSIBLE — JUMPSELLER FASE 2
-- ==============================================================================

DELETE FROM public.modules WHERE slug = 'jumpseller-gestion-integral';

DROP TABLE IF EXISTS public.inventory_audit_logs CASCADE;
DROP TABLE IF EXISTS public.jumpseller_sync_logs CASCADE;
DROP TABLE IF EXISTS public.inventory_balances CASCADE;
DROP TABLE IF EXISTS public.jumpseller_variants CASCADE;
DROP TABLE IF EXISTS public.jumpseller_products CASCADE;
DROP TABLE IF EXISTS public.inventory_locations CASCADE;
DROP TABLE IF EXISTS public.inventory_settings CASCADE;
DROP TABLE IF EXISTS public.jumpseller_user_roles CASCADE;
DROP TABLE IF EXISTS public.jumpseller_stores CASCADE;

DROP FUNCTION IF EXISTS public.prevent_inventory_audit_mutation();
DROP FUNCTION IF EXISTS private.jumpseller_has_role(UUID, TEXT[]);
