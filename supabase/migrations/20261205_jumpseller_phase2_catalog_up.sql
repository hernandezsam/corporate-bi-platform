-- ==============================================================================
-- MÓDULO CORPORATIVO: JUMPSELLER – GESTIÓN INTEGRAL DE TIENDA ONLINE (FASE 2)
-- Tablas base: configuración de tienda, roles granulares, catálogo productos/variantes,
-- ubicaciones, saldos iniciales de inventario, logs de sincronización y auditoría.
-- Aislamiento multi-empresa por organization_id + RLS estricto + módulo nativo.
-- ==============================================================================

-- 1. Tiendas Jumpseller (configuración y estado de conexión)
CREATE TABLE IF NOT EXISTS public.jumpseller_stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_code TEXT NOT NULL DEFAULT 'primary',
  store_name TEXT NOT NULL DEFAULT 'Tienda Jumpseller',
  store_url TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'CLP',
  sync_mode TEXT NOT NULL DEFAULT 'read_only'
    CHECK (sync_mode IN ('read_only', 'intranet_authoritative')),
  multi_location_enabled BOOLEAN NOT NULL DEFAULT false,
  credentials_source TEXT NOT NULL DEFAULT 'env'
    CHECK (credentials_source IN ('env', 'vault')),
  last_products_sync_at TIMESTAMPTZ,
  last_orders_sync_at TIMESTAMPTZ,
  last_connection_check_at TIMESTAMPTZ,
  last_connection_status TEXT NOT NULL DEFAULT 'untested'
    CHECK (last_connection_status IN ('untested', 'connected', 'error')),
  last_connection_message TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, store_code)
);

CREATE INDEX IF NOT EXISTS idx_jumpseller_stores_org ON public.jumpseller_stores(organization_id);

-- 2. Roles granulares del módulo JUMPSELLER (reutiliza public.profiles)
CREATE TABLE IF NOT EXISTS public.jumpseller_user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL
    CHECK (role IN ('admin', 'inventory_manager', 'purchasing', 'sales_ops', 'management')),
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_jumpseller_user_roles_org ON public.jumpseller_user_roles(organization_id);
CREATE INDEX IF NOT EXISTS idx_jumpseller_user_roles_user ON public.jumpseller_user_roles(user_id);

-- 3. Configuración corporativa de inventario y alertas
CREATE TABLE IF NOT EXISTS public.inventory_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  expiration_alert_days INT[] NOT NULL DEFAULT ARRAY[90, 60, 30, 15, 7],
  default_min_stock NUMERIC(14, 4) NOT NULL DEFAULT 5 CHECK (default_min_stock >= 0),
  allow_negative_stock BOOLEAN NOT NULL DEFAULT false,
  fefo_strict BOOLEAN NOT NULL DEFAULT true,
  stock_diff_alert_threshold NUMERIC(14, 4) NOT NULL DEFAULT 1 CHECK (stock_diff_alert_threshold >= 0),
  notify_email BOOLEAN NOT NULL DEFAULT false,
  notify_whatsapp BOOLEAN NOT NULL DEFAULT false,
  notification_recipients TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Ubicaciones / Bodegas de inventario
CREATE TABLE IF NOT EXISTS public.inventory_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  jumpseller_location_id BIGINT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, code)
);

CREATE INDEX IF NOT EXISTS idx_inventory_locations_org ON public.inventory_locations(organization_id);
CREATE INDEX IF NOT EXISTS idx_inventory_locations_store ON public.inventory_locations(store_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_locations_js_id
  ON public.inventory_locations(store_id, jumpseller_location_id)
  WHERE jumpseller_location_id IS NOT NULL;

-- 5. Productos sincronizados desde Jumpseller
CREATE TABLE IF NOT EXISTS public.jumpseller_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  jumpseller_product_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  permalink TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL DEFAULT '',
  category_name TEXT NOT NULL DEFAULT 'Sin categoría',
  categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  brand TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  images_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  compare_at_price NUMERIC(14, 2),
  cost NUMERIC(14, 2),
  status TEXT NOT NULL DEFAULT 'available',
  stock_unlimited BOOLEAN NOT NULL DEFAULT false,
  published_stock NUMERIC(14, 4) NOT NULL DEFAULT 0,
  has_variants BOOLEAN NOT NULL DEFAULT false,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, jumpseller_product_id)
);

CREATE INDEX IF NOT EXISTS idx_jumpseller_products_org ON public.jumpseller_products(organization_id);
CREATE INDEX IF NOT EXISTS idx_jumpseller_products_store ON public.jumpseller_products(store_id);
CREATE INDEX IF NOT EXISTS idx_jumpseller_products_sku ON public.jumpseller_products(organization_id, sku);
CREATE INDEX IF NOT EXISTS idx_jumpseller_products_cat ON public.jumpseller_products(organization_id, category_name);
CREATE INDEX IF NOT EXISTS idx_jumpseller_products_status ON public.jumpseller_products(organization_id, status);

-- 6. Variantes y SKU (unidad real de control de inventario)
CREATE TABLE IF NOT EXISTS public.jumpseller_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.jumpseller_products(id) ON DELETE CASCADE,
  jumpseller_variant_id BIGINT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  sku TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  option_summary TEXT NOT NULL DEFAULT 'Estándar',
  options_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  compare_at_price NUMERIC(14, 2),
  cost NUMERIC(14, 2),
  published_stock NUMERIC(14, 4) NOT NULL DEFAULT 0,
  stock_unlimited BOOLEAN NOT NULL DEFAULT false,
  min_stock NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  track_lots BOOLEAN NOT NULL DEFAULT true,
  active BOOLEAN NOT NULL DEFAULT true,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jumpseller_variants_org ON public.jumpseller_variants(organization_id);
CREATE INDEX IF NOT EXISTS idx_jumpseller_variants_product ON public.jumpseller_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_jumpseller_variants_sku ON public.jumpseller_variants(organization_id, sku);
CREATE UNIQUE INDEX IF NOT EXISTS uq_jumpseller_variants_js_id
  ON public.jumpseller_variants(store_id, jumpseller_variant_id)
  WHERE jumpseller_variant_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_jumpseller_variants_default
  ON public.jumpseller_variants(product_id)
  WHERE is_default = true;

-- 7. Saldos de inventario por Variante + Ubicación
CREATE TABLE IF NOT EXISTS public.inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE CASCADE,
  physical_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  reserved_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  blocked_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (blocked_qty >= 0),
  available_qty NUMERIC(14, 4) GENERATED ALWAYS AS (
    GREATEST(0::NUMERIC, physical_qty - reserved_qty - blocked_qty)
  ) STORED,
  published_qty NUMERIC(14, 4) NOT NULL DEFAULT 0,
  last_reconciled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (variant_id, location_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_balances_org ON public.inventory_balances(organization_id);
CREATE INDEX IF NOT EXISTS idx_inventory_balances_variant ON public.inventory_balances(variant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_balances_location ON public.inventory_balances(location_id);

-- 8. Logs de sincronización Jumpseller
CREATE TABLE IF NOT EXISTS public.jumpseller_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  sync_type TEXT NOT NULL
    CHECK (sync_type IN ('connection_test', 'products', 'orders', 'reconcile', 'stock_push')),
  trigger_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (trigger_source IN ('manual', 'webhook', 'scheduled')),
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'success', 'partial', 'error')),
  items_processed INT NOT NULL DEFAULT 0,
  items_failed INT NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  triggered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_jumpseller_sync_logs_org ON public.jumpseller_sync_logs(organization_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_jumpseller_sync_logs_store ON public.jumpseller_sync_logs(store_id, started_at DESC);

-- 9. Bitácora de auditoría inmutable de inventario
CREATE TABLE IF NOT EXISTS public.inventory_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_audit_logs_org ON public.inventory_audit_logs(organization_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_inventory_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Los registros de inventory_audit_logs son inmutables.';
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_audit_immutable ON public.inventory_audit_logs;
CREATE TRIGGER trg_inventory_audit_immutable
  BEFORE UPDATE OR DELETE ON public.inventory_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_inventory_audit_mutation();

-- ==============================================================================
-- FUNCIÓN DE VALIDACIÓN DE ROLES GRANULARES EN POSTGRES (SECURITY DEFINER)
-- ==============================================================================
CREATE OR REPLACE FUNCTION private.jumpseller_has_role(
  p_org_id UUID,
  p_roles TEXT[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_profile_role TEXT;
  v_profile_org UUID;
  v_profile_active BOOLEAN;
  v_mod_role TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT role, organization_id, active
    INTO v_profile_role, v_profile_org, v_profile_active
  FROM public.profiles
  WHERE id = v_uid;

  IF NOT COALESCE(v_profile_active, FALSE) THEN
    RETURN FALSE;
  END IF;

  -- Administrador global de la intranet tiene acceso total
  IF v_profile_role = 'ADMIN' THEN
    RETURN TRUE;
  END IF;

  -- Aislamiento estricto por empresa
  IF v_profile_org IS DISTINCT FROM p_org_id THEN
    RETURN FALSE;
  END IF;

  -- Administrador de empresa equivale a rol 'admin' dentro de su organización
  IF v_profile_role = 'ORG_ADMIN' THEN
    RETURN TRUE;
  END IF;

  SELECT role INTO v_mod_role
  FROM public.jumpseller_user_roles
  WHERE organization_id = p_org_id
    AND user_id = v_uid;

  -- Si el usuario no tiene rol explícito aún, hereda solo lectura ('management')
  v_mod_role := COALESCE(v_mod_role, 'management');

  IF v_mod_role = 'admin' THEN
    RETURN TRUE;
  END IF;

  RETURN v_mod_role = ANY(p_roles);
END;
$$;

REVOKE ALL ON FUNCTION private.jumpseller_has_role(UUID, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.jumpseller_has_role(UUID, TEXT[]) TO authenticated;

-- ==============================================================================
-- RLS ESTRICTO POR EMPRESA Y ROL EN TODAS LAS TABLAS DE FASE 2
-- ==============================================================================
ALTER TABLE public.jumpseller_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jumpseller_user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jumpseller_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jumpseller_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jumpseller_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_audit_logs ENABLE ROW LEVEL SECURITY;

-- Lectura para cualquier rol autenticado de la organización
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'jumpseller_stores',
    'jumpseller_user_roles',
    'inventory_settings',
    'inventory_locations',
    'jumpseller_products',
    'jumpseller_variants',
    'inventory_balances',
    'jumpseller_sync_logs',
    'inventory_audit_logs'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_org', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''inventory_manager'',''purchasing'',''sales_ops'',''management'']));',
      tbl || '_select_org',
      tbl
    );
  END LOOP;
END $$;

-- Escritura restringida a rol 'admin' (tienda, roles, settings)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'jumpseller_stores',
    'jumpseller_user_roles',
    'inventory_settings'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_admin', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_admin', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_admin', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'']));',
      tbl || '_insert_admin',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'']))
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'']));',
      tbl || '_update_admin',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'']));',
      tbl || '_delete_admin',
      tbl
    );
  END LOOP;
END $$;

-- Escritura de catálogo, ubicaciones y saldos (admin + inventory_manager)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'inventory_locations',
    'jumpseller_products',
    'jumpseller_variants',
    'inventory_balances'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_ops', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_ops', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_ops', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''inventory_manager'']));',
      tbl || '_insert_ops',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''inventory_manager'']))
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''inventory_manager'']));',
      tbl || '_update_ops',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'']));',
      tbl || '_delete_ops',
      tbl
    );
  END LOOP;
END $$;

-- Logs de sincronización: insertar/actualizar por admin + inventory_manager + sales_ops
DROP POLICY IF EXISTS jumpseller_sync_logs_insert_ops ON public.jumpseller_sync_logs;
CREATE POLICY jumpseller_sync_logs_insert_ops ON public.jumpseller_sync_logs
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','sales_ops']));

DROP POLICY IF EXISTS jumpseller_sync_logs_update_ops ON public.jumpseller_sync_logs;
CREATE POLICY jumpseller_sync_logs_update_ops ON public.jumpseller_sync_logs
  FOR UPDATE TO authenticated
  USING (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','sales_ops']))
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','sales_ops']));

-- Auditoría: solo INSERT para usuarios autenticados de la organización (nunca UPDATE/DELETE)
DROP POLICY IF EXISTS inventory_audit_logs_insert_org ON public.inventory_audit_logs;
CREATE POLICY inventory_audit_logs_insert_org ON public.inventory_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']));

-- ==============================================================================
-- REGISTRO DEL MÓDULO NATIVO JUMPSELLER + SEED INICIAL NO DESTRUCTIVO
-- ==============================================================================
DO $$
DECLARE
  v_org_id UUID;
  v_cat_id UUID;
  v_mod_id UUID;
  v_store_id UUID;
BEGIN
  SELECT id INTO v_org_id FROM public.organizations WHERE slug = 'findex' LIMIT 1;
  IF v_org_id IS NULL THEN
    SELECT id INTO v_org_id FROM public.organizations ORDER BY created_at ASC LIMIT 1;
  END IF;

  SELECT id INTO v_cat_id FROM public.categories WHERE lower(name) LIKE '%operac%' OR lower(name) LIKE '%comerc%' LIMIT 1;
  IF v_cat_id IS NULL THEN
    SELECT id INTO v_cat_id FROM public.categories ORDER BY sort_order ASC LIMIT 1;
  END IF;

  IF v_org_id IS NOT NULL THEN
    SELECT id INTO v_mod_id
    FROM public.modules
    WHERE slug = 'jumpseller-gestion-integral'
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
        'JUMPSELLER – Gestión Integral',
        'jumpseller-gestion-integral',
        'Administración, control de inventario por variante/SKU, lotes con vencimiento FEFO, compras, pedidos, alertas y reportes conectados con Jumpseller.',
        v_cat_id,
        'Operaciones y E-Commerce',
        'APP',
        'INTERNAL_COMPONENT',
        NULL,
        'Store',
        '{"app_key": "jumpseller-erp", "full_bleed": true}'::jsonb,
        28,
        true,
        false,
        v_org_id
      )
      RETURNING id INTO v_mod_id;
    END IF;

    INSERT INTO public.organization_modules (organization_id, module_id)
    VALUES (v_org_id, v_mod_id)
    ON CONFLICT (organization_id, module_id) DO NOTHING;

    INSERT INTO public.jumpseller_stores (organization_id, store_code, store_name, sync_mode)
    VALUES (v_org_id, 'primary', 'Tienda Jumpseller', 'read_only')
    ON CONFLICT (organization_id, store_code) DO NOTHING;

    SELECT id INTO v_store_id
    FROM public.jumpseller_stores
    WHERE organization_id = v_org_id AND store_code = 'primary'
    LIMIT 1;

    IF v_store_id IS NOT NULL THEN
      INSERT INTO public.inventory_locations (organization_id, store_id, code, name, is_default)
      VALUES (v_org_id, v_store_id, 'PRINCIPAL', 'Bodega Principal', true)
      ON CONFLICT (store_id, code) DO NOTHING;
    END IF;

    INSERT INTO public.inventory_settings (organization_id)
    VALUES (v_org_id)
    ON CONFLICT (organization_id) DO NOTHING;
  END IF;
END $$;
