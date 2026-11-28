-- ==============================================================================
-- DOMINIOS EXTERNOS AUTORIZADOS PARA MÓDULOS (DOWN) — Rollback Limpio
-- ==============================================================================

DROP TRIGGER IF EXISTS trg_allowed_module_hosts_updated_at ON public.allowed_module_hosts;
DROP TABLE IF EXISTS public.allowed_module_hosts;
