-- ==============================================================================
-- HABILITAR DOMINIOS OFICIALES DE APPSHEET (UP)
-- ==============================================================================
-- Permite incrustar aplicaciones AppSheet (https://www.appsheet.com/start/...)
-- directamente como módulos HTML en la intranet de Findex.

INSERT INTO public.allowed_module_hosts (hostname, host_type, notes, active)
VALUES
  ('www.appsheet.com', 'HTML', 'Aplicaciones Google AppSheet (URLs /start/...)', true),
  ('*.appsheet.com', 'HTML', 'Subdominios oficiales de Google AppSheet', true)
ON CONFLICT (hostname) DO UPDATE
SET
  active = true,
  host_type = CASE
    WHEN public.allowed_module_hosts.host_type = 'PDF' THEN 'ALL'
    ELSE public.allowed_module_hosts.host_type
  END;
