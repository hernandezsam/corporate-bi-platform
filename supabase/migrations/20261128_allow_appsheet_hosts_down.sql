-- ==============================================================================
-- HABILITAR DOMINIOS OFICIALES DE APPSHEET (DOWN)
-- ==============================================================================

DELETE FROM public.allowed_module_hosts
WHERE hostname IN ('www.appsheet.com', '*.appsheet.com');
