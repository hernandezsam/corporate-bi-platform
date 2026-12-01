-- ==============================================================================
-- MÓDULO NATIVO: CONTROL DE PROYECTOS Y PLANTA (FRP)
-- 10 tablas operativas aisladas por organization_id con RLS estricto
-- + registro inicial del módulo exclusivo para Findex + catálogo base FRP
-- ==============================================================================

-- 1. Catálogo de Insumos / Materia Prima
CREATE TABLE IF NOT EXISTS public.frp_insumos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL,
  unidad TEXT NOT NULL DEFAULT 'Kg',
  categoria TEXT NOT NULL DEFAULT 'FIBRAS'
    CHECK (categoria IN ('FIBRAS', 'RESINAS', 'PEROXIDOS', 'ACEROS', 'MADERAS', 'OTROS')),
  stock_actual NUMERIC(14, 2) NOT NULL DEFAULT 0,
  stock_minimo NUMERIC(14, 2) NOT NULL DEFAULT 0,
  activo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_insumos_org ON public.frp_insumos(organization_id);

-- 2. Portafolio de Proyectos
CREATE TABLE IF NOT EXISTS public.frp_proyectos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  cliente TEXT NOT NULL DEFAULT '',
  planta TEXT NOT NULL DEFAULT 'Planta Principal',
  tipo TEXT NOT NULL DEFAULT 'Obra' CHECK (tipo IN ('Obra', 'Planta', 'Servicio')),
  etapa TEXT NOT NULL DEFAULT 'activado'
    CHECK (etapa IN ('borrador', 'activado', 'planificado', 'en_ejecucion', 'por_cerrar', 'cerrado')),
  fecha_inicio DATE,
  fecha_fin DATE,
  avance_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (avance_pct >= 0 AND avance_pct <= 100),
  hh_presupuestadas NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (hh_presupuestadas >= 0),
  notas TEXT NOT NULL DEFAULT '',
  activo BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_frp_proyectos_org ON public.frp_proyectos(organization_id);

-- 3. Componentes / Tareas del Cronograma Gantt
CREATE TABLE IF NOT EXISTS public.frp_componentes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proyecto_id UUID NOT NULL REFERENCES public.frp_proyectos(id) ON DELETE CASCADE,
  uid_externo TEXT,
  descripcion TEXT NOT NULL,
  cantidad TEXT NOT NULL DEFAULT '',
  tipo_hito TEXT NOT NULL DEFAULT 'fabricacion'
    CHECK (tipo_hito IN ('fabricacion', 'despacho', 'ambos', 'general')),
  fecha_inicio DATE,
  fecha_fin DATE,
  porcentaje NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (porcentaje >= 0 AND porcentaje <= 100),
  estado TEXT NOT NULL DEFAULT 'Pendiente'
    CHECK (estado IN ('Pendiente', 'En Fabricación', 'Retrasado', 'Finalizado')),
  hh_estimadas NUMERIC(10, 2) NOT NULL DEFAULT 0,
  orden INT NOT NULL DEFAULT 0,
  notas TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_componentes_org_proy ON public.frp_componentes(organization_id, proyecto_id);

-- 4. Presupuesto / Cubicación de Materia Prima por Proyecto
CREATE TABLE IF NOT EXISTS public.frp_proyecto_mp (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proyecto_id UUID NOT NULL REFERENCES public.frp_proyectos(id) ON DELETE CASCADE,
  insumo_id UUID NOT NULL REFERENCES public.frp_insumos(id) ON DELETE CASCADE,
  cantidad_presupuestada NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cantidad_presupuestada >= 0),
  unidad TEXT NOT NULL DEFAULT 'Kg',
  notas TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (proyecto_id, insumo_id)
);

CREATE INDEX IF NOT EXISTS idx_frp_proyecto_mp_org_proy ON public.frp_proyecto_mp(organization_id, proyecto_id);

-- 5. Proyección Semanal de Consumo MP
CREATE TABLE IF NOT EXISTS public.frp_proyecciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proyecto_id UUID NOT NULL REFERENCES public.frp_proyectos(id) ON DELETE CASCADE,
  insumo_id UUID NOT NULL REFERENCES public.frp_insumos(id) ON DELETE CASCADE,
  semana TEXT NOT NULL,
  cantidad NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cantidad >= 0),
  nota TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (proyecto_id, insumo_id, semana)
);

CREATE INDEX IF NOT EXISTS idx_frp_proyecciones_org_proy ON public.frp_proyecciones(organization_id, proyecto_id);

-- 6. Requisiciones / Órdenes de Compra (OC)
CREATE TABLE IF NOT EXISTS public.frp_requisiciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proyecto_id UUID NOT NULL REFERENCES public.frp_proyectos(id) ON DELETE CASCADE,
  folio TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'emitida'
    CHECK (estado IN ('borrador', 'emitida', 'parcial', 'recibida', 'anulada')),
  semana TEXT NOT NULL DEFAULT '',
  fecha_emision DATE NOT NULL DEFAULT CURRENT_DATE,
  fecha_esperada DATE,
  proveedor TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, folio)
);

CREATE INDEX IF NOT EXISTS idx_frp_requisiciones_org_proy ON public.frp_requisiciones(organization_id, proyecto_id);

-- 7. Ítems Multi-Línea de Requisición
CREATE TABLE IF NOT EXISTS public.frp_requisicion_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requisicion_id UUID NOT NULL REFERENCES public.frp_requisiciones(id) ON DELETE CASCADE,
  insumo_id UUID REFERENCES public.frp_insumos(id) ON DELETE SET NULL,
  descripcion TEXT NOT NULL,
  cantidad NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cantidad >= 0),
  cantidad_recibida NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cantidad_recibida >= 0),
  unidad TEXT NOT NULL DEFAULT 'Kg',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_req_items_req ON public.frp_requisicion_items(requisicion_id);
CREATE INDEX IF NOT EXISTS idx_frp_req_items_org ON public.frp_requisicion_items(organization_id);

-- 8. Movimientos de Logística, Stock y Despachos
CREATE TABLE IF NOT EXISTS public.frp_movimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proyecto_id UUID REFERENCES public.frp_proyectos(id) ON DELETE SET NULL,
  insumo_id UUID REFERENCES public.frp_insumos(id) ON DELETE SET NULL,
  tipo TEXT NOT NULL
    CHECK (tipo IN ('ingreso_mp', 'consumo_mp', 'despacho', 'ajuste_stock')),
  estado TEXT NOT NULL DEFAULT 'completado'
    CHECK (estado IN ('pendiente', 'en_transito', 'completado')),
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  documento_ref TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL,
  cantidad NUMERIC(14, 2) NOT NULL DEFAULT 0,
  unidad TEXT NOT NULL DEFAULT 'Kg',
  destino TEXT NOT NULL DEFAULT '',
  responsable TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_movimientos_org_fecha ON public.frp_movimientos(organization_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_frp_movimientos_proy ON public.frp_movimientos(proyecto_id);

-- 9. Trabajadores para Control de HH Diarias
CREATE TABLE IF NOT EXISTS public.frp_trabajadores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  rut TEXT NOT NULL DEFAULT '',
  cargo TEXT NOT NULL DEFAULT 'Operador FRP',
  planta TEXT NOT NULL DEFAULT 'Planta Principal',
  activo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_trabajadores_org ON public.frp_trabajadores(organization_id);

-- 10. Registro de HH Diarias
CREATE TABLE IF NOT EXISTS public.frp_hh_diarias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  proyecto_id UUID NOT NULL REFERENCES public.frp_proyectos(id) ON DELETE CASCADE,
  trabajador_id UUID REFERENCES public.frp_trabajadores(id) ON DELETE SET NULL,
  trabajador_nombre TEXT NOT NULL,
  horas_normales NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (horas_normales >= 0 AND horas_normales <= 24),
  horas_extras NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (horas_extras >= 0 AND horas_extras <= 24),
  actividad TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_frp_hh_org_fecha ON public.frp_hh_diarias(organization_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_frp_hh_proy ON public.frp_hh_diarias(proyecto_id);

-- ==============================================================================
-- RLS ESTRICTO MULTI-EMPRESA EN LAS 10 TABLAS frp_*
-- ==============================================================================
DO $$
DECLARE
  tbl TEXT;
  pol_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'frp_insumos',
    'frp_proyectos',
    'frp_componentes',
    'frp_proyecto_mp',
    'frp_proyecciones',
    'frp_requisiciones',
    'frp_requisicion_items',
    'frp_movimientos',
    'frp_trabajadores',
    'frp_hh_diarias'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    pol_name := tbl || '_org_isolation';
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = pol_name
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated
         USING (
           private.is_admin()
           OR organization_id = private.current_org_id()
         )
         WITH CHECK (
           private.is_admin()
           OR organization_id = private.current_org_id()
         );',
        pol_name,
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- REGISTRO DEL MÓDULO EXCLUSIVO PARA FINDEX + CATÁLOGO INICIAL DE INSUMOS FRP
-- ==============================================================================
DO $$
DECLARE
  v_findex_id UUID;
  v_cat_id UUID;
  v_mod_id UUID;
BEGIN
  SELECT id INTO v_findex_id FROM public.organizations WHERE slug = 'findex' LIMIT 1;
  IF v_findex_id IS NULL THEN
    SELECT id INTO v_findex_id FROM public.organizations ORDER BY created_at ASC LIMIT 1;
  END IF;

  SELECT id INTO v_cat_id FROM public.categories WHERE lower(name) LIKE '%operac%' OR lower(name) LIKE '%proyect%' LIMIT 1;
  IF v_cat_id IS NULL THEN
    SELECT id INTO v_cat_id FROM public.categories ORDER BY sort_order ASC LIMIT 1;
  END IF;

  IF v_findex_id IS NOT NULL THEN
    SELECT id INTO v_mod_id
    FROM public.modules
    WHERE slug = 'control-proyectos-frp'
    LIMIT 1;

    IF v_mod_id IS NULL THEN
      INSERT INTO public.modules (
        name,
        slug,
        description,
        category_id,
        category,
        module_type,
        render_mode,
        source_url,
        icon,
        config,
        sort_order,
        active,
        is_shared,
        organization_id
      ) VALUES (
        'Control de Proyectos y Planta (FRP)',
        'control-proyectos-frp',
        'Gestión integral de proyectos industriales FRP: portafolio, cronograma Gantt (con importación MS Project XML), materia prima y balance semanal, requisiciones OC, logística/stock, HH diarias y exportación Excel/PDF.',
        v_cat_id,
        'Operaciones y Proyectos',
        'APP',
        'INTERNAL_COMPONENT',
        NULL,
        'Layers',
        '{"app_key": "sg-frp", "full_bleed": true}'::jsonb,
        25,
        true,
        false,
        v_findex_id
      )
      RETURNING id INTO v_mod_id;
    END IF;

    INSERT INTO public.organization_modules (organization_id, module_id)
    VALUES (v_findex_id, v_mod_id)
    ON CONFLICT (organization_id, module_id) DO NOTHING;

    -- Sembrar catálogo estándar FRP para Findex si está vacío
    IF NOT EXISTS (SELECT 1 FROM public.frp_insumos WHERE organization_id = v_findex_id LIMIT 1) THEN
      INSERT INTO public.frp_insumos (organization_id, codigo, descripcion, unidad, categoria, stock_actual, stock_minimo) VALUES
        (v_findex_id, 'MP-01', 'Velo F Tipo C 30 Gr2', 'Kg', 'FIBRAS', 180, 50),
        (v_findex_id, 'MP-03', 'Tela 800 Biaxial', 'Kg', 'FIBRAS', 620, 200),
        (v_findex_id, 'MP-04', 'Tela 600j HS 56KG', 'Kg', 'FIBRAS', 450, 150),
        (v_findex_id, 'MP-06', 'Roving Unidireccional 300mm', 'Kg', 'FIBRAS', 310, 100),
        (v_findex_id, 'MP-07', 'Roving 2200 TEX', 'Kg', 'FIBRAS', 890, 250),
        (v_findex_id, 'MP-09', 'Resina Viniléster', 'Kg', 'RESINAS', 1200, 400),
        (v_findex_id, 'MP-10', 'Resina Isoftálica', 'Kg', 'RESINAS', 2400, 600),
        (v_findex_id, 'MP-12', 'Peróxido M-50', 'Kg', 'PEROXIDOS', 95, 30),
        (v_findex_id, 'MP-15', 'Monoestireno', 'Kg', 'RESINAS', 210, 80),
        (v_findex_id, 'MP-16', 'MAT-450 ECR', 'Kg', 'FIBRAS', 760, 200),
        (v_findex_id, 'MP-18', 'Gelcoat Isoftálico', 'Kg', 'RESINAS', 140, 50);
    END IF;
  END IF;
END $$;
