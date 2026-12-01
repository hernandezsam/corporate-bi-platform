-- ==============================================================================
-- GENERALIZACIÓN MULTI-INDUSTRIA DEL MÓDULO DE PROYECTOS Y OPERACIONES
-- ==============================================================================

-- 1. Columna libre "rubro" en frp_insumos para soportar cualquier industria
--    (Materiales, Insumos, Equipos, Repuestos, Servicios, Consumibles, Fibras, Resinas, etc.)
ALTER TABLE public.frp_insumos
  ADD COLUMN IF NOT EXISTS rubro TEXT NOT NULL DEFAULT 'Materiales';

UPDATE public.frp_insumos
SET rubro = CASE categoria
  WHEN 'FIBRAS' THEN 'Fibras'
  WHEN 'RESINAS' THEN 'Resinas'
  WHEN 'PEROXIDOS' THEN 'Peróxidos'
  WHEN 'ACEROS' THEN 'Aceros'
  WHEN 'MADERAS' THEN 'Maderas'
  ELSE 'Otros'
END
WHERE rubro = 'Materiales';

-- 2. Actualizar nombre y descripción del módulo registrado para que sea universal
UPDATE public.modules
SET
  name = 'Gestión de Proyectos y Operaciones',
  description = 'Plataforma integral multi-industria para gestión de proyectos: portafolio y ficha 360°, cronograma Gantt (con importación MS Project XML), materiales/insumos y balance semanal, requisiciones OC, logística y stock, grilla de HH diarias (en horas o %) y exportación Excel/PDF.',
  updated_at = now()
WHERE config->>'app_key' = 'sg-frp';
