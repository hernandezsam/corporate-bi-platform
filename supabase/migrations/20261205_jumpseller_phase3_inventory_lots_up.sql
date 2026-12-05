-- ==============================================================================
-- MÓDULO CORPORATIVO: JUMPSELLER – FASE 3: INVENTARIO, LOTES FEFO, KARDEX Y ALERTAS
-- - Tablas: inventory_lots, inventory_movements (inmutable), inventory_adjustments,
--   inventory_alerts
-- - Funciones RPC atómicas con SELECT ... FOR UPDATE para control de concurrencia
-- - Motor FEFO (First Expired, First Out) con bloqueo automático de lotes vencidos
-- - Recálculo automático de estados de lotes y generación idempotente de alertas
-- ==============================================================================

-- 1. Lotes y fechas de vencimiento (independiente de Jumpseller)
CREATE TABLE IF NOT EXISTS public.inventory_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE CASCADE,
  lot_code TEXT NOT NULL,
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  manufactured_date DATE,
  expiration_date DATE,
  received_qty NUMERIC(14, 4) NOT NULL CHECK (received_qty >= 0),
  available_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  reserved_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  blocked_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (blocked_qty >= 0),
  unit_cost NUMERIC(14, 2),
  supplier_name TEXT NOT NULL DEFAULT '',
  purchase_document_ref TEXT NOT NULL DEFAULT '',
  manual_status TEXT CHECK (manual_status IS NULL OR manual_status IN ('blocked', 'quarantine')),
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'expiring_soon', 'expired', 'depleted', 'blocked', 'quarantine')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_lots_org ON public.inventory_lots(organization_id);
CREATE INDEX IF NOT EXISTS idx_inventory_lots_variant_loc_exp
  ON public.inventory_lots(variant_id, location_id, expiration_date ASC NULLS LAST, received_date ASC);
CREATE INDEX IF NOT EXISTS idx_inventory_lots_org_exp
  ON public.inventory_lots(organization_id, expiration_date ASC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_inventory_lots_org_status
  ON public.inventory_lots(organization_id, status);

-- 2. Libro mayor / Kardex inmutable de movimientos de inventario
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE CASCADE,
  lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN (
      'inbound',
      'outbound',
      'adjustment_pos',
      'adjustment_neg',
      'shrinkage',
      'damage',
      'return_in',
      'transfer_in',
      'transfer_out',
      'physical_count',
      'order_fulfillment',
      'order_restock',
      'lot_block',
      'lot_unblock'
    )
  ),
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  signed_delta NUMERIC(14, 4) NOT NULL,
  previous_stock NUMERIC(14, 4) NOT NULL,
  new_stock NUMERIC(14, 4) NOT NULL,
  unit_cost NUMERIC(14, 2),
  reason TEXT NOT NULL DEFAULT '',
  reference_type TEXT NOT NULL DEFAULT 'manual',
  reference_id TEXT NOT NULL DEFAULT '',
  reference_document TEXT NOT NULL DEFAULT '',
  supplier_name TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_org_date
  ON public.inventory_movements(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_variant_date
  ON public.inventory_movements(variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_lot
  ON public.inventory_movements(lot_id)
  WHERE lot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_movements_type
  ON public.inventory_movements(organization_id, movement_type);

CREATE OR REPLACE FUNCTION public.prevent_inventory_movement_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Los movimientos de inventory_movements son inmutables. Registre un movimiento compensatorio.';
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_movements_immutable ON public.inventory_movements;
CREATE TRIGGER trg_inventory_movements_immutable
  BEFORE UPDATE OR DELETE ON public.inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_inventory_movement_mutation();

-- 3. Ajustes y conteos físicos (sistema vs conteo físico)
CREATE TABLE IF NOT EXISTS public.inventory_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE CASCADE,
  lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
  adjustment_type TEXT NOT NULL
    CHECK (adjustment_type IN ('physical_count', 'adjustment_pos', 'adjustment_neg', 'shrinkage', 'damage')),
  system_qty NUMERIC(14, 4) NOT NULL,
  counted_qty NUMERIC(14, 4) NOT NULL,
  difference_qty NUMERIC(14, 4) NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  reference_document TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  movement_id UUID REFERENCES public.inventory_movements(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_org_date
  ON public.inventory_adjustments(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_variant
  ON public.inventory_adjustments(variant_id);

-- 4. Centro de alertas operacionales
CREATE TABLE IF NOT EXISTS public.inventory_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL CHECK (
    alert_type IN (
      'low_stock',
      'out_of_stock',
      'lot_expiring',
      'lot_expired',
      'stock_diff',
      'pending_order',
      'pending_receipt',
      'sync_error',
      'irregular_movement'
    )
  ),
  severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
  variant_id UUID REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID REFERENCES public.inventory_locations(id) ON DELETE SET NULL,
  lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
  reference_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_alerts_org_status
  ON public.inventory_alerts(organization_id, status, severity, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_alerts_active_dedupe
  ON public.inventory_alerts(organization_id, dedupe_key)
  WHERE status IN ('open', 'acknowledged');

-- ==============================================================================
-- RLS ESTRICTO POR EMPRESA Y ROL EN TABLAS DE FASE 3
-- ==============================================================================
ALTER TABLE public.inventory_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_alerts ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'inventory_lots',
    'inventory_movements',
    'inventory_adjustments',
    'inventory_alerts'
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

-- Lotes: insertar y actualizar por admin, inventory_manager, purchasing (recepciones)
DROP POLICY IF EXISTS inventory_lots_insert_ops ON public.inventory_lots;
CREATE POLICY inventory_lots_insert_ops ON public.inventory_lots
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing']));

DROP POLICY IF EXISTS inventory_lots_update_ops ON public.inventory_lots;
CREATE POLICY inventory_lots_update_ops ON public.inventory_lots
  FOR UPDATE TO authenticated
  USING (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','sales_ops','purchasing']))
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','sales_ops','purchasing']));

-- Movimientos: solo INSERT (UPDATE y DELETE bloqueados por trigger y sin políticas)
DROP POLICY IF EXISTS inventory_movements_insert_ops ON public.inventory_movements;
CREATE POLICY inventory_movements_insert_ops ON public.inventory_movements
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']));

-- Ajustes: solo INSERT por admin e inventory_manager
DROP POLICY IF EXISTS inventory_adjustments_insert_ops ON public.inventory_adjustments;
CREATE POLICY inventory_adjustments_insert_ops ON public.inventory_adjustments
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager']));

-- Alertas: insertar/actualizar por roles operativos
DROP POLICY IF EXISTS inventory_alerts_insert_ops ON public.inventory_alerts;
CREATE POLICY inventory_alerts_insert_ops ON public.inventory_alerts
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']));

DROP POLICY IF EXISTS inventory_alerts_update_ops ON public.inventory_alerts;
CREATE POLICY inventory_alerts_update_ops ON public.inventory_alerts
  FOR UPDATE TO authenticated
  USING (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']))
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']));

-- ==============================================================================
-- HELPER: CÁLCULO DE ESTADO DE LOTE
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.compute_inventory_lot_status(
  p_available NUMERIC,
  p_reserved NUMERIC,
  p_blocked NUMERIC,
  p_expiration_date DATE,
  p_manual_status TEXT,
  p_max_alert_days INT DEFAULT 90
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(p_available, 0) + COALESCE(p_reserved, 0) + COALESCE(p_blocked, 0) <= 0 THEN
    RETURN 'depleted';
  END IF;

  IF p_expiration_date IS NOT NULL AND p_expiration_date < CURRENT_DATE THEN
    RETURN 'expired';
  END IF;

  IF p_manual_status IN ('blocked', 'quarantine') THEN
    RETURN p_manual_status;
  END IF;

  IF p_expiration_date IS NOT NULL AND p_expiration_date <= (CURRENT_DATE + GREATEST(1, COALESCE(p_max_alert_days, 90))) THEN
    RETURN 'expiring_soon';
  END IF;

  RETURN 'available';
END;
$$;

-- ==============================================================================
-- RPC 1: RECÁLCULO DE ESTADOS DE LOTES VENCIDOS/PRÓXIMOS Y ALERTAS IDEMPOTENTES
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_refresh_lots_and_alerts(
  p_org_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_alert_days INT[];
  v_max_alert_day INT := 90;
  v_diff_threshold NUMERIC := 1;
  v_lot RECORD;
  v_bal RECORD;
  v_new_status TEXT;
  v_days_left INT;
  v_sev TEXT;
  v_expired_blocked INT := 0;
  v_active_keys TEXT[] := ARRAY[]::TEXT[];
  v_key TEXT;
BEGIN
  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','inventory_manager','purchasing','sales_ops','management']) THEN
    RAISE EXCEPTION 'No autorizado para esta organización.';
  END IF;

  SELECT
    COALESCE(expiration_alert_days, ARRAY[90,60,30,15,7]),
    COALESCE(stock_diff_alert_threshold, 1)
  INTO v_alert_days, v_diff_threshold
  FROM public.inventory_settings
  WHERE organization_id = p_org_id;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day FROM unnest(v_alert_days) AS d;

  -- 1. Recalcular lotes y bloquear automáticamente stock disponible de lotes vencidos
  FOR v_lot IN
    SELECT l.*, v.sku AS variant_sku, v.option_summary, p.name AS product_name
    FROM public.inventory_lots l
    JOIN public.jumpseller_variants v ON v.id = l.variant_id
    JOIN public.jumpseller_products p ON p.id = v.product_id
    WHERE l.organization_id = p_org_id
    FOR UPDATE OF l
  LOOP
    -- Si el lote venció y todavía tenía unidades en available_qty, moverlas a blocked_qty
    IF v_lot.expiration_date IS NOT NULL
       AND v_lot.expiration_date < CURRENT_DATE
       AND v_lot.available_qty > 0
    THEN
      UPDATE public.inventory_lots
      SET blocked_qty = blocked_qty + available_qty,
          available_qty = 0,
          status = 'expired',
          updated_at = now()
      WHERE id = v_lot.id;

      UPDATE public.inventory_balances
      SET blocked_qty = blocked_qty + v_lot.available_qty,
          updated_at = now()
      WHERE variant_id = v_lot.variant_id
        AND location_id = v_lot.location_id;

      v_expired_blocked := v_expired_blocked + 1;
      v_lot.blocked_qty := v_lot.blocked_qty + v_lot.available_qty;
      v_lot.available_qty := 0;
    END IF;

    v_new_status := public.compute_inventory_lot_status(
      v_lot.available_qty,
      v_lot.reserved_qty,
      v_lot.blocked_qty,
      v_lot.expiration_date,
      v_lot.manual_status,
      v_max_alert_day
    );

    IF v_new_status IS DISTINCT FROM v_lot.status THEN
      UPDATE public.inventory_lots
      SET status = v_new_status, updated_at = now()
      WHERE id = v_lot.id;
    END IF;

    -- Alertas de vencimiento / vencido
    IF v_new_status = 'expired' AND (v_lot.available_qty + v_lot.blocked_qty + v_lot.reserved_qty) > 0 THEN
      v_key := 'lot_expired:' || v_lot.id::TEXT;
      v_active_keys := array_append(v_active_keys, v_key);

      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, variant_id, location_id, lot_id,
        title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'lot_expired', 'critical', v_lot.variant_id, v_lot.location_id, v_lot.id,
        'Lote vencido: ' || v_lot.lot_code,
        v_lot.product_name || ' (' || COALESCE(NULLIF(v_lot.variant_sku, ''), v_lot.option_summary) || ') venció el ' || v_lot.expiration_date::TEXT || ' con ' || (v_lot.blocked_qty + v_lot.available_qty)::NUMERIC(14,2) || ' uds bloqueadas.',
        v_key, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET
        severity = EXCLUDED.severity,
        message = EXCLUDED.message,
        updated_at = now();

    ELSIF v_new_status = 'expiring_soon' AND v_lot.expiration_date IS NOT NULL AND v_lot.available_qty > 0 THEN
      v_days_left := (v_lot.expiration_date - CURRENT_DATE);
      v_sev := CASE WHEN v_days_left <= 15 THEN 'critical' ELSE 'warning' END;
      v_key := 'lot_expiring:' || v_lot.id::TEXT;
      v_active_keys := array_append(v_active_keys, v_key);

      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, variant_id, location_id, lot_id,
        title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'lot_expiring', v_sev, v_lot.variant_id, v_lot.location_id, v_lot.id,
        'Lote próximo a vencer (' || v_days_left || ' días): ' || v_lot.lot_code,
        v_lot.product_name || ' (' || COALESCE(NULLIF(v_lot.variant_sku, ''), v_lot.option_summary) || ') vence el ' || v_lot.expiration_date::TEXT || ' · ' || v_lot.available_qty::NUMERIC(14,2) || ' uds disponibles.',
        v_key, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET
        severity = EXCLUDED.severity,
        title = EXCLUDED.title,
        message = EXCLUDED.message,
        updated_at = now();
    END IF;
  END LOOP;

  -- 2. Alertas de stock bajo, agotado y diferencia físico vs Jumpseller
  FOR v_bal IN
    SELECT
      v.id AS variant_id,
      v.sku,
      v.option_summary,
      v.min_stock,
      p.name AS product_name,
      COALESCE(SUM(b.physical_qty), 0) AS physical_qty,
      COALESCE(SUM(b.available_qty), 0) AS available_qty,
      COALESCE(SUM(b.published_qty), v.published_stock) AS published_qty
    FROM public.jumpseller_variants v
    JOIN public.jumpseller_products p ON p.id = v.product_id
    LEFT JOIN public.inventory_balances b ON b.variant_id = v.id
    WHERE v.organization_id = p_org_id AND v.active = true
    GROUP BY v.id, v.sku, v.option_summary, v.min_stock, v.published_stock, p.name
  LOOP
    IF v_bal.available_qty <= 0 AND v_bal.published_qty <= 0 THEN
      v_key := 'out_of_stock:' || v_bal.variant_id::TEXT;
      v_active_keys := array_append(v_active_keys, v_key);
      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, variant_id, title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'out_of_stock', 'critical', v_bal.variant_id,
        'Sin stock: ' || v_bal.product_name,
        'Variante ' || COALESCE(NULLIF(v_bal.sku, ''), v_bal.option_summary) || ' sin stock disponible ni publicado.',
        v_key, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET updated_at = now();
    ELSIF v_bal.min_stock > 0 AND (CASE WHEN v_bal.physical_qty > 0 THEN v_bal.available_qty ELSE v_bal.published_qty END) <= v_bal.min_stock THEN
      v_key := 'low_stock:' || v_bal.variant_id::TEXT;
      v_active_keys := array_append(v_active_keys, v_key);
      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, variant_id, title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'low_stock', 'warning', v_bal.variant_id,
        'Stock bajo mínimo: ' || v_bal.product_name,
        'Variante ' || COALESCE(NULLIF(v_bal.sku, ''), v_bal.option_summary) || ' bajo el mínimo configurado (' || v_bal.min_stock::NUMERIC(14,2) || ' uds).',
        v_key, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET message = EXCLUDED.message, updated_at = now();
    END IF;

    IF ABS(v_bal.available_qty - v_bal.published_qty) >= v_diff_threshold THEN
      v_key := 'stock_diff:' || v_bal.variant_id::TEXT;
      v_active_keys := array_append(v_active_keys, v_key);
      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, variant_id, title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'stock_diff', 'warning', v_bal.variant_id,
        'Diferencia Físico vs Jumpseller: ' || v_bal.product_name,
        'Variante ' || COALESCE(NULLIF(v_bal.sku, ''), v_bal.option_summary) || ': Disponible intranet ' || v_bal.available_qty::NUMERIC(14,2) || ' vs Publicado Jumpseller ' || v_bal.published_qty::NUMERIC(14,2) || '.',
        v_key, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET message = EXCLUDED.message, updated_at = now();
    END IF;
  END LOOP;

  -- Resolver automáticamente alertas de inventario/lotes cuya condición ya desapareció
  UPDATE public.inventory_alerts
  SET status = 'resolved', resolved_at = now(), updated_at = now()
  WHERE organization_id = p_org_id
    AND alert_type IN ('low_stock', 'out_of_stock', 'lot_expiring', 'lot_expired', 'stock_diff')
    AND status IN ('open', 'acknowledged')
    AND NOT (dedupe_key = ANY(v_active_keys));

  RETURN jsonb_build_object(
    'ok', true,
    'expired_lots_auto_blocked', v_expired_blocked,
    'active_alerts', COALESCE(array_length(v_active_keys, 1), 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_refresh_lots_and_alerts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_refresh_lots_and_alerts(UUID) TO authenticated;

-- ==============================================================================
-- RPC 2: OPERACIÓN ATÓMICA DE INVENTARIO + FEFO + KARDEX INMUTABLE
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_record_inventory_operation(
  p_org_id UUID,
  p_operation TEXT,
  p_variant_id UUID,
  p_location_id UUID,
  p_quantity NUMERIC,
  p_reason TEXT DEFAULT '',
  p_reference_document TEXT DEFAULT '',
  p_supplier_name TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_unit_cost NUMERIC DEFAULT NULL,
  p_lot_id UUID DEFAULT NULL,
  p_lot_code TEXT DEFAULT NULL,
  p_manufactured_date DATE DEFAULT NULL,
  p_expiration_date DATE DEFAULT NULL,
  p_target_location_id UUID DEFAULT NULL,
  p_counted_qty NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_bal public.inventory_balances%ROWTYPE;
  v_dst_bal public.inventory_balances%ROWTYPE;
  v_var public.jumpseller_variants%ROWTYPE;
  v_lot public.inventory_lots%ROWTYPE;
  v_max_alert_day INT := 90;
  v_prev_stock NUMERIC;
  v_new_stock NUMERIC;
  v_remaining NUMERIC;
  v_take NUMERIC;
  v_created_lot_id UUID;
  v_mov_id UUID;
  v_mov_ids UUID[] := ARRAY[]::UUID[];
  v_diff NUMERIC;
  v_lot_code_resolved TEXT;
  v_lock_first UUID;
  v_lock_second UUID;
  v_from_blocked NUMERIC;
  v_from_avail NUMERIC;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','inventory_manager']) THEN
    RAISE EXCEPTION 'Solo Administrador o Encargado de inventario pueden ejecutar operaciones de stock.';
  END IF;

  IF p_operation NOT IN (
    'inbound', 'outbound', 'adjustment_pos', 'adjustment_neg',
    'shrinkage', 'damage', 'return_in', 'transfer', 'physical_count'
  ) THEN
    RAISE EXCEPTION 'Tipo de operación no soportado: %', p_operation;
  END IF;

  SELECT * INTO v_var
  FROM public.jumpseller_variants
  WHERE id = p_variant_id AND organization_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Variante no encontrada en la empresa activa.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_locations
    WHERE id = p_location_id AND organization_id = p_org_id AND active = true
  ) THEN
    RAISE EXCEPTION 'Ubicación de inventario inválida.';
  END IF;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day
  FROM public.inventory_settings, unnest(expiration_alert_days) AS d
  WHERE organization_id = p_org_id;

  -- Asegurar fila de saldo en origen
  INSERT INTO public.inventory_balances (organization_id, variant_id, location_id, published_qty)
  VALUES (p_org_id, p_variant_id, p_location_id, v_var.published_stock)
  ON CONFLICT (variant_id, location_id) DO NOTHING;

  -- Si es transferencia, asegurar destino y bloquear en orden determinístico para evitar deadlocks
  IF p_operation = 'transfer' THEN
    IF p_target_location_id IS NULL OR p_target_location_id = p_location_id THEN
      RAISE EXCEPTION 'Selecciona una ubicación de destino distinta al origen.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.inventory_locations
      WHERE id = p_target_location_id AND organization_id = p_org_id AND active = true
    ) THEN
      RAISE EXCEPTION 'Ubicación de destino inválida.';
    END IF;

    INSERT INTO public.inventory_balances (organization_id, variant_id, location_id, published_qty)
    VALUES (p_org_id, p_variant_id, p_target_location_id, 0)
    ON CONFLICT (variant_id, location_id) DO NOTHING;

    IF p_location_id < p_target_location_id THEN
      v_lock_first := p_location_id;
      v_lock_second := p_target_location_id;
    ELSE
      v_lock_first := p_target_location_id;
      v_lock_second := p_location_id;
    END IF;

    PERFORM 1 FROM public.inventory_balances WHERE variant_id = p_variant_id AND location_id = v_lock_first FOR UPDATE;
    PERFORM 1 FROM public.inventory_balances WHERE variant_id = p_variant_id AND location_id = v_lock_second FOR UPDATE;
  END IF;

  SELECT * INTO v_bal
  FROM public.inventory_balances
  WHERE variant_id = p_variant_id AND location_id = p_location_id
  FOR UPDATE;

  -- ==========================================================================
  -- CASO A: CONTEO FÍSICO (compara sistema vs conteo físico)
  -- ==========================================================================
  IF p_operation = 'physical_count' THEN
    IF p_counted_qty IS NULL OR p_counted_qty < 0 THEN
      RAISE EXCEPTION 'Indica una cantidad contada mayor o igual a 0.';
    END IF;

    v_prev_stock := v_bal.physical_qty;
    v_diff := p_counted_qty - v_prev_stock;

    IF v_diff = 0 THEN
      INSERT INTO public.inventory_adjustments (
        organization_id, variant_id, location_id, lot_id, adjustment_type,
        system_qty, counted_qty, difference_qty, reason, reference_document, notes, created_by
      ) VALUES (
        p_org_id, p_variant_id, p_location_id, p_lot_id, 'physical_count',
        v_prev_stock, p_counted_qty, 0, COALESCE(NULLIF(p_reason, ''), 'Conteo físico sin diferencia'),
        COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
      );

      RETURN jsonb_build_object('ok', true, 'difference', 0, 'new_stock', v_prev_stock, 'movement_ids', '[]'::jsonb);
    END IF;

    IF p_counted_qty < (v_bal.reserved_qty + v_bal.blocked_qty) THEN
      RAISE EXCEPTION 'El conteo físico (%) no puede ser inferior a las unidades reservadas + bloqueadas (%).',
        p_counted_qty, (v_bal.reserved_qty + v_bal.blocked_qty);
    END IF;

    UPDATE public.inventory_balances
    SET physical_qty = p_counted_qty, updated_at = now()
    WHERE id = v_bal.id;

    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id, movement_type,
      quantity, signed_delta, previous_stock, new_stock, unit_cost,
      reason, reference_type, reference_document, notes, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, p_lot_id, 'physical_count',
      ABS(v_diff), v_diff, v_prev_stock, p_counted_qty, COALESCE(p_unit_cost, v_var.cost),
      COALESCE(NULLIF(p_reason, ''), 'Ajuste por inventario físico'),
      'physical_count', COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
    )
    RETURNING id INTO v_mov_id;

    INSERT INTO public.inventory_adjustments (
      organization_id, variant_id, location_id, lot_id, adjustment_type,
      system_qty, counted_qty, difference_qty, reason, reference_document, notes, movement_id, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, p_lot_id, 'physical_count',
      v_prev_stock, p_counted_qty, v_diff, COALESCE(NULLIF(p_reason, ''), 'Conteo físico'),
      COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_mov_id, v_uid
    );

    INSERT INTO public.inventory_audit_logs (
      organization_id, actor_id, action, entity_type, entity_id, before_data, after_data
    ) VALUES (
      p_org_id, v_uid, 'physical_count', 'inventory_balance', v_bal.id::TEXT,
      jsonb_build_object('physical_qty', v_prev_stock),
      jsonb_build_object('physical_qty', p_counted_qty, 'difference', v_diff)
    );

    RETURN jsonb_build_object('ok', true, 'difference', v_diff, 'new_stock', p_counted_qty, 'movement_ids', jsonb_build_array(v_mov_id));
  END IF;

  -- Validar cantidad positiva para el resto de operaciones
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'La cantidad debe ser mayor a 0.';
  END IF;

  -- ==========================================================================
  -- CASO B: INGRESOS / DEVOLUCIONES / AJUSTES POSITIVOS
  -- ==========================================================================
  IF p_operation IN ('inbound', 'return_in', 'adjustment_pos') THEN
    v_prev_stock := v_bal.physical_qty;
    v_new_stock := v_prev_stock + p_quantity;
    v_created_lot_id := p_lot_id;

    IF p_lot_id IS NOT NULL THEN
      SELECT * INTO v_lot
      FROM public.inventory_lots
      WHERE id = p_lot_id AND organization_id = p_org_id AND variant_id = p_variant_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'El lote indicado no existe para esta variante.';
      END IF;

      UPDATE public.inventory_lots
      SET received_qty = received_qty + p_quantity,
          available_qty = available_qty + p_quantity,
          status = public.compute_inventory_lot_status(
            available_qty + p_quantity, reserved_qty, blocked_qty, expiration_date, manual_status, v_max_alert_day
          ),
          updated_at = now()
      WHERE id = v_lot.id;
    ELSIF v_var.track_lots OR COALESCE(TRIM(p_lot_code), '') <> '' OR p_expiration_date IS NOT NULL THEN
      v_lot_code_resolved := COALESCE(
        NULLIF(TRIM(p_lot_code), ''),
        'LOTE-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-' || substr(gen_random_uuid()::TEXT, 1, 4)
      );

      IF p_expiration_date IS NOT NULL AND p_expiration_date < CURRENT_DATE THEN
        -- Si se ingresa un lote ya vencido, entra automáticamente bloqueado (nunca vendible)
        INSERT INTO public.inventory_lots (
          organization_id, variant_id, location_id, lot_code, received_date,
          manufactured_date, expiration_date, received_qty, available_qty, blocked_qty,
          unit_cost, supplier_name, purchase_document_ref, status, created_by, notes
        ) VALUES (
          p_org_id, p_variant_id, p_location_id, v_lot_code_resolved, CURRENT_DATE,
          p_manufactured_date, p_expiration_date, p_quantity, 0, p_quantity,
          COALESCE(p_unit_cost, v_var.cost), COALESCE(p_supplier_name, ''),
          COALESCE(p_reference_document, ''), 'expired', v_uid, COALESCE(p_notes, '')
        )
        RETURNING id INTO v_created_lot_id;

        UPDATE public.inventory_balances
        SET physical_qty = v_new_stock,
            blocked_qty = blocked_qty + p_quantity,
            updated_at = now()
        WHERE id = v_bal.id;
      ELSE
        INSERT INTO public.inventory_lots (
          organization_id, variant_id, location_id, lot_code, received_date,
          manufactured_date, expiration_date, received_qty, available_qty, blocked_qty,
          unit_cost, supplier_name, purchase_document_ref, status, created_by, notes
        ) VALUES (
          p_org_id, p_variant_id, p_location_id, v_lot_code_resolved, CURRENT_DATE,
          p_manufactured_date, p_expiration_date, p_quantity, p_quantity, 0,
          COALESCE(p_unit_cost, v_var.cost), COALESCE(p_supplier_name, ''),
          COALESCE(p_reference_document, ''),
          public.compute_inventory_lot_status(p_quantity, 0, 0, p_expiration_date, NULL, v_max_alert_day),
          v_uid, COALESCE(p_notes, '')
        )
        RETURNING id INTO v_created_lot_id;

        UPDATE public.inventory_balances
        SET physical_qty = v_new_stock, updated_at = now()
        WHERE id = v_bal.id;
      END IF;
    ELSE
      UPDATE public.inventory_balances
      SET physical_qty = v_new_stock, updated_at = now()
      WHERE id = v_bal.id;
    END IF;

    -- Si reutilizó un lote existente, actualizar también saldo físico
    IF p_lot_id IS NOT NULL THEN
      UPDATE public.inventory_balances
      SET physical_qty = v_new_stock, updated_at = now()
      WHERE id = v_bal.id;
    END IF;

    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id, movement_type,
      quantity, signed_delta, previous_stock, new_stock, unit_cost,
      reason, reference_type, reference_document, supplier_name, notes, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, v_created_lot_id, p_operation,
      p_quantity, p_quantity, v_prev_stock, v_new_stock, COALESCE(p_unit_cost, v_var.cost),
      COALESCE(NULLIF(p_reason, ''), p_operation), p_operation,
      COALESCE(p_reference_document, ''), COALESCE(p_supplier_name, ''), COALESCE(p_notes, ''), v_uid
    )
    RETURNING id INTO v_mov_id;

    IF p_operation = 'adjustment_pos' THEN
      INSERT INTO public.inventory_adjustments (
        organization_id, variant_id, location_id, lot_id, adjustment_type,
        system_qty, counted_qty, difference_qty, reason, reference_document, notes, movement_id, created_by
      ) VALUES (
        p_org_id, p_variant_id, p_location_id, v_created_lot_id, 'adjustment_pos',
        v_prev_stock, v_new_stock, p_quantity, COALESCE(NULLIF(p_reason, ''), 'Ajuste positivo'),
        COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_mov_id, v_uid
      );
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'lot_id', v_created_lot_id,
      'previous_stock', v_prev_stock,
      'new_stock', v_new_stock,
      'movement_ids', jsonb_build_array(v_mov_id)
    );
  END IF;

  -- ==========================================================================
  -- CASO C: SALIDAS, AJUSTES NEGATIVOS, MERMAS, DAÑADOS Y TRANSFERENCIAS (FEFO)
  -- ==========================================================================
  v_prev_stock := v_bal.physical_qty;

  -- Para mermas/dañados sobre un lote específico vencido/bloqueado, permitir baja desde blocked_qty
  IF p_operation IN ('shrinkage', 'damage') AND p_lot_id IS NOT NULL THEN
    SELECT * INTO v_lot
    FROM public.inventory_lots
    WHERE id = p_lot_id AND organization_id = p_org_id AND variant_id = p_variant_id AND location_id = p_location_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Lote no encontrado en la ubicación seleccionada.';
    END IF;

    IF (v_lot.available_qty + v_lot.blocked_qty) < p_quantity THEN
      RAISE EXCEPTION 'El lote % solo tiene % unidades disponibles/bloqueadas para dar de baja.',
        v_lot.lot_code, (v_lot.available_qty + v_lot.blocked_qty);
    END IF;

    v_from_blocked := LEAST(v_lot.blocked_qty, p_quantity);
    v_from_avail := p_quantity - v_from_blocked;

    UPDATE public.inventory_lots
    SET blocked_qty = blocked_qty - v_from_blocked,
        available_qty = available_qty - v_from_avail,
        status = public.compute_inventory_lot_status(
          available_qty - v_from_avail, reserved_qty, blocked_qty - v_from_blocked, expiration_date, manual_status, v_max_alert_day
        ),
        updated_at = now()
    WHERE id = v_lot.id;

    v_new_stock := v_prev_stock - p_quantity;
    UPDATE public.inventory_balances
    SET physical_qty = v_new_stock,
        blocked_qty = GREATEST(0, blocked_qty - v_from_blocked),
        updated_at = now()
    WHERE id = v_bal.id;

    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id, movement_type,
      quantity, signed_delta, previous_stock, new_stock, unit_cost,
      reason, reference_type, reference_document, notes, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, v_lot.id, p_operation,
      p_quantity, -p_quantity, v_prev_stock, v_new_stock, COALESCE(p_unit_cost, v_lot.unit_cost, v_var.cost),
      COALESCE(NULLIF(p_reason, ''), p_operation), p_operation,
      COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
    )
    RETURNING id INTO v_mov_id;

    INSERT INTO public.inventory_adjustments (
      organization_id, variant_id, location_id, lot_id, adjustment_type,
      system_qty, counted_qty, difference_qty, reason, reference_document, notes, movement_id, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, v_lot.id, p_operation,
      v_prev_stock, v_new_stock, -p_quantity, COALESCE(NULLIF(p_reason, ''), p_operation),
      COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_mov_id, v_uid
    );

    RETURN jsonb_build_object(
      'ok', true,
      'previous_stock', v_prev_stock,
      'new_stock', v_new_stock,
      'movement_ids', jsonb_build_array(v_mov_id)
    );
  END IF;

  -- Para salidas/despachos/transferencias/ajustes normales: validar stock disponible (bloquea sobreventa concurrente)
  IF v_bal.available_qty < p_quantity THEN
    RAISE EXCEPTION 'Stock disponible insuficiente (% disponibles, % solicitados).', v_bal.available_qty, p_quantity;
  END IF;

  IF p_lot_id IS NOT NULL THEN
    -- Lote específico indicado
    SELECT * INTO v_lot
    FROM public.inventory_lots
    WHERE id = p_lot_id AND organization_id = p_org_id AND variant_id = p_variant_id AND location_id = p_location_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El lote seleccionado no existe en esta ubicación.';
    END IF;

    IF v_lot.status IN ('expired', 'blocked', 'quarantine')
       OR (v_lot.expiration_date IS NOT NULL AND v_lot.expiration_date < CURRENT_DATE)
    THEN
      RAISE EXCEPTION 'No se permite despachar o transferir el lote % porque está vencido, bloqueado o en cuarentena.', v_lot.lot_code;
    END IF;

    IF v_lot.available_qty < p_quantity THEN
      RAISE EXCEPTION 'El lote % solo dispone de % unidades.', v_lot.lot_code, v_lot.available_qty;
    END IF;

    UPDATE public.inventory_lots
    SET available_qty = available_qty - p_quantity,
        status = public.compute_inventory_lot_status(
          available_qty - p_quantity, reserved_qty, blocked_qty, expiration_date, manual_status, v_max_alert_day
        ),
        updated_at = now()
    WHERE id = v_lot.id;

    v_new_stock := v_prev_stock - p_quantity;
    UPDATE public.inventory_balances
    SET physical_qty = v_new_stock, updated_at = now()
    WHERE id = v_bal.id;

    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id, movement_type,
      quantity, signed_delta, previous_stock, new_stock, unit_cost,
      reason, reference_type, reference_document, notes, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, v_lot.id,
      CASE WHEN p_operation = 'transfer' THEN 'transfer_out' ELSE p_operation END,
      p_quantity, -p_quantity, v_prev_stock, v_new_stock, COALESCE(p_unit_cost, v_lot.unit_cost, v_var.cost),
      COALESCE(NULLIF(p_reason, ''), p_operation), p_operation,
      COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
    )
    RETURNING id INTO v_mov_id;
    v_mov_ids := array_append(v_mov_ids, v_mov_id);

    IF p_operation = 'transfer' THEN
      SELECT * INTO v_dst_bal
      FROM public.inventory_balances
      WHERE variant_id = p_variant_id AND location_id = p_target_location_id
      FOR UPDATE;

      INSERT INTO public.inventory_lots (
        organization_id, variant_id, location_id, lot_code, received_date,
        manufactured_date, expiration_date, received_qty, available_qty,
        unit_cost, supplier_name, purchase_document_ref, status, created_by, notes
      ) VALUES (
        p_org_id, p_variant_id, p_target_location_id, v_lot.lot_code, v_lot.received_date,
        v_lot.manufactured_date, v_lot.expiration_date, p_quantity, p_quantity,
        v_lot.unit_cost, v_lot.supplier_name, v_lot.purchase_document_ref,
        public.compute_inventory_lot_status(p_quantity, 0, 0, v_lot.expiration_date, NULL, v_max_alert_day),
        v_uid, 'Transferido desde ubicación origen'
      )
      RETURNING id INTO v_created_lot_id;

      UPDATE public.inventory_balances
      SET physical_qty = physical_qty + p_quantity, updated_at = now()
      WHERE id = v_dst_bal.id;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id, movement_type,
        quantity, signed_delta, previous_stock, new_stock, unit_cost,
        reason, reference_type, reference_document, notes, created_by
      ) VALUES (
        p_org_id, p_variant_id, p_target_location_id, v_created_lot_id, 'transfer_in',
        p_quantity, p_quantity, v_dst_bal.physical_qty, v_dst_bal.physical_qty + p_quantity,
        COALESCE(p_unit_cost, v_lot.unit_cost, v_var.cost),
        COALESCE(NULLIF(p_reason, ''), 'Transferencia entre ubicaciones'), 'transfer',
        COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
      )
      RETURNING id INTO v_mov_id;
      v_mov_ids := array_append(v_mov_ids, v_mov_id);
    END IF;
  ELSE
    -- Asignación automática FEFO (First Expired, First Out) sobre lotes aptos disponibles
    v_remaining := p_quantity;
    v_new_stock := v_prev_stock;

    FOR v_lot IN
      SELECT *
      FROM public.inventory_lots
      WHERE organization_id = p_org_id
        AND variant_id = p_variant_id
        AND location_id = p_location_id
        AND available_qty > 0
        AND status IN ('available', 'expiring_soon')
        AND (expiration_date IS NULL OR expiration_date >= CURRENT_DATE)
      ORDER BY expiration_date ASC NULLS LAST, received_date ASC, created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_take := LEAST(v_lot.available_qty, v_remaining);

      UPDATE public.inventory_lots
      SET available_qty = available_qty - v_take,
          status = public.compute_inventory_lot_status(
            available_qty - v_take, reserved_qty, blocked_qty, expiration_date, manual_status, v_max_alert_day
          ),
          updated_at = now()
      WHERE id = v_lot.id;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id, movement_type,
        quantity, signed_delta, previous_stock, new_stock, unit_cost,
        reason, reference_type, reference_document, notes, created_by
      ) VALUES (
        p_org_id, p_variant_id, p_location_id, v_lot.id,
        CASE WHEN p_operation = 'transfer' THEN 'transfer_out' ELSE p_operation END,
        v_take, -v_take, v_new_stock, v_new_stock - v_take,
        COALESCE(p_unit_cost, v_lot.unit_cost, v_var.cost),
        COALESCE(NULLIF(p_reason, ''), p_operation || ' (FEFO)'), p_operation,
        COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
      )
      RETURNING id INTO v_mov_id;
      v_mov_ids := array_append(v_mov_ids, v_mov_id);

      IF p_operation = 'transfer' THEN
        SELECT * INTO v_dst_bal
        FROM public.inventory_balances
        WHERE variant_id = p_variant_id AND location_id = p_target_location_id
        FOR UPDATE;

        INSERT INTO public.inventory_lots (
          organization_id, variant_id, location_id, lot_code, received_date,
          manufactured_date, expiration_date, received_qty, available_qty,
          unit_cost, supplier_name, purchase_document_ref, status, created_by, notes
        ) VALUES (
          p_org_id, p_variant_id, p_target_location_id, v_lot.lot_code, v_lot.received_date,
          v_lot.manufactured_date, v_lot.expiration_date, v_take, v_take,
          v_lot.unit_cost, v_lot.supplier_name, v_lot.purchase_document_ref,
          public.compute_inventory_lot_status(v_take, 0, 0, v_lot.expiration_date, NULL, v_max_alert_day),
          v_uid, 'Transferencia FEFO'
        )
        RETURNING id INTO v_created_lot_id;

        UPDATE public.inventory_balances
        SET physical_qty = physical_qty + v_take, updated_at = now()
        WHERE id = v_dst_bal.id;

        INSERT INTO public.inventory_movements (
          organization_id, variant_id, location_id, lot_id, movement_type,
          quantity, signed_delta, previous_stock, new_stock, unit_cost,
          reason, reference_type, reference_document, notes, created_by
        ) VALUES (
          p_org_id, p_variant_id, p_target_location_id, v_created_lot_id, 'transfer_in',
          v_take, v_take, v_dst_bal.physical_qty, v_dst_bal.physical_qty + v_take,
          COALESCE(p_unit_cost, v_lot.unit_cost, v_var.cost),
          COALESCE(NULLIF(p_reason, ''), 'Transferencia entre ubicaciones (FEFO)'), 'transfer',
          COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
        )
        RETURNING id INTO v_mov_id;
        v_mov_ids := array_append(v_mov_ids, v_mov_id);
      END IF;

      v_new_stock := v_new_stock - v_take;
      v_remaining := v_remaining - v_take;
    END LOOP;

    -- Si la variante no tenía lotes cargados (stock sin lote), descontar remanente directo
    IF v_remaining > 0 THEN
      IF v_var.track_lots AND EXISTS (
        SELECT 1 FROM public.inventory_lots
        WHERE organization_id = p_org_id AND variant_id = p_variant_id AND location_id = p_location_id
      ) THEN
        RAISE EXCEPTION 'Stock insuficiente en lotes vigentes (faltan % uds). Verifica si existen lotes vencidos o en cuarentena.', v_remaining;
      END IF;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id, movement_type,
        quantity, signed_delta, previous_stock, new_stock, unit_cost,
        reason, reference_type, reference_document, notes, created_by
      ) VALUES (
        p_org_id, p_variant_id, p_location_id, NULL,
        CASE WHEN p_operation = 'transfer' THEN 'transfer_out' ELSE p_operation END,
        v_remaining, -v_remaining, v_new_stock, v_new_stock - v_remaining,
        COALESCE(p_unit_cost, v_var.cost),
        COALESCE(NULLIF(p_reason, ''), p_operation), p_operation,
        COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
      )
      RETURNING id INTO v_mov_id;
      v_mov_ids := array_append(v_mov_ids, v_mov_id);

      IF p_operation = 'transfer' THEN
        SELECT * INTO v_dst_bal
        FROM public.inventory_balances
        WHERE variant_id = p_variant_id AND location_id = p_target_location_id
        FOR UPDATE;

        UPDATE public.inventory_balances
        SET physical_qty = physical_qty + v_remaining, updated_at = now()
        WHERE id = v_dst_bal.id;

        INSERT INTO public.inventory_movements (
          organization_id, variant_id, location_id, lot_id, movement_type,
          quantity, signed_delta, previous_stock, new_stock, unit_cost,
          reason, reference_type, reference_document, notes, created_by
        ) VALUES (
          p_org_id, p_variant_id, p_target_location_id, NULL, 'transfer_in',
          v_remaining, v_remaining, v_dst_bal.physical_qty, v_dst_bal.physical_qty + v_remaining,
          COALESCE(p_unit_cost, v_var.cost),
          COALESCE(NULLIF(p_reason, ''), 'Transferencia entre ubicaciones'), 'transfer',
          COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
        )
        RETURNING id INTO v_mov_id;
        v_mov_ids := array_append(v_mov_ids, v_mov_id);
      END IF;

      v_new_stock := v_new_stock - v_remaining;
    END IF;

    UPDATE public.inventory_balances
    SET physical_qty = v_new_stock, updated_at = now()
    WHERE id = v_bal.id;
  END IF;

  IF p_operation IN ('adjustment_neg', 'shrinkage', 'damage') THEN
    INSERT INTO public.inventory_adjustments (
      organization_id, variant_id, location_id, lot_id, adjustment_type,
      system_qty, counted_qty, difference_qty, reason, reference_document, notes, movement_id, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, p_lot_id, p_operation,
      v_prev_stock, v_new_stock, -p_quantity, COALESCE(NULLIF(p_reason, ''), p_operation),
      COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_mov_ids[1], v_uid
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'previous_stock', v_prev_stock,
    'new_stock', v_new_stock,
    'movement_ids', to_jsonb(v_mov_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_record_inventory_operation(
  UUID, TEXT, UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, DATE, DATE, UUID, NUMERIC
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_record_inventory_operation(
  UUID, TEXT, UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, DATE, DATE, UUID, NUMERIC
) TO authenticated;

-- ==============================================================================
-- RPC 3: BLOQUEO / CUARENTENA / LIBERACIÓN ATÓMICA DE LOTE
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_set_lot_status(
  p_org_id UUID,
  p_lot_id UUID,
  p_action TEXT,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_lot public.inventory_lots%ROWTYPE;
  v_bal public.inventory_balances%ROWTYPE;
  v_max_alert_day INT := 90;
  v_moved_qty NUMERIC := 0;
  v_new_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','inventory_manager']) THEN
    RAISE EXCEPTION 'Solo Administrador o Encargado de inventario pueden cambiar el estado de un lote.';
  END IF;

  IF p_action NOT IN ('block', 'quarantine', 'release') THEN
    RAISE EXCEPTION 'Acción de lote inválida: %', p_action;
  END IF;

  SELECT * INTO v_lot
  FROM public.inventory_lots
  WHERE id = p_lot_id AND organization_id = p_org_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lote no encontrado.';
  END IF;

  SELECT * INTO v_bal
  FROM public.inventory_balances
  WHERE variant_id = v_lot.variant_id AND location_id = v_lot.location_id
  FOR UPDATE;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day
  FROM public.inventory_settings, unnest(expiration_alert_days) AS d
  WHERE organization_id = p_org_id;

  IF p_action IN ('block', 'quarantine') THEN
    v_moved_qty := v_lot.available_qty;
    v_new_status := CASE WHEN p_action = 'block' THEN 'blocked' ELSE 'quarantine' END;

    UPDATE public.inventory_lots
    SET available_qty = 0,
        blocked_qty = blocked_qty + v_moved_qty,
        manual_status = v_new_status,
        status = public.compute_inventory_lot_status(
          0, reserved_qty, blocked_qty + v_moved_qty, expiration_date, v_new_status, v_max_alert_day
        ),
        updated_at = now()
    WHERE id = v_lot.id;

    IF v_bal.id IS NOT NULL AND v_moved_qty > 0 THEN
      UPDATE public.inventory_balances
      SET blocked_qty = blocked_qty + v_moved_qty, updated_at = now()
      WHERE id = v_bal.id;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id, movement_type,
        quantity, signed_delta, previous_stock, new_stock, unit_cost,
        reason, reference_type, notes, created_by
      ) VALUES (
        p_org_id, v_lot.variant_id, v_lot.location_id, v_lot.id, 'lot_block',
        v_moved_qty, 0, v_bal.physical_qty, v_bal.physical_qty, v_lot.unit_cost,
        COALESCE(NULLIF(p_reason, ''), 'Lote movido a ' || v_new_status),
        'lot_status', 'Stock físico sin cambio; unidades bloqueadas para venta.', v_uid
      );
    END IF;
  ELSE
    -- release
    IF v_lot.expiration_date IS NOT NULL AND v_lot.expiration_date < CURRENT_DATE THEN
      RAISE EXCEPTION 'No se puede liberar para venta un lote vencido (%). Registra una baja por merma si corresponde.', v_lot.expiration_date;
    END IF;

    v_moved_qty := v_lot.blocked_qty;
    v_new_status := public.compute_inventory_lot_status(
      v_lot.available_qty + v_moved_qty, v_lot.reserved_qty, 0, v_lot.expiration_date, NULL, v_max_alert_day
    );

    UPDATE public.inventory_lots
    SET available_qty = available_qty + v_moved_qty,
        blocked_qty = 0,
        manual_status = NULL,
        status = v_new_status,
        updated_at = now()
    WHERE id = v_lot.id;

    IF v_bal.id IS NOT NULL AND v_moved_qty > 0 THEN
      UPDATE public.inventory_balances
      SET blocked_qty = GREATEST(0, blocked_qty - v_moved_qty), updated_at = now()
      WHERE id = v_bal.id;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id, movement_type,
        quantity, signed_delta, previous_stock, new_stock, unit_cost,
        reason, reference_type, notes, created_by
      ) VALUES (
        p_org_id, v_lot.variant_id, v_lot.location_id, v_lot.id, 'lot_unblock',
        v_moved_qty, 0, v_bal.physical_qty, v_bal.physical_qty, v_lot.unit_cost,
        COALESCE(NULLIF(p_reason, ''), 'Lote liberado a disponible'),
        'lot_status', 'Unidades restituidas a stock disponible.', v_uid
      );
    END IF;
  END IF;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'lot_' || p_action, 'inventory_lot', v_lot.id::TEXT,
    jsonb_build_object('lot_code', v_lot.lot_code, 'new_status', v_new_status, 'moved_qty', v_moved_qty, 'reason', p_reason)
  );

  RETURN jsonb_build_object('ok', true, 'new_status', v_new_status, 'moved_qty', v_moved_qty);
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_set_lot_status(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_set_lot_status(UUID, UUID, TEXT, TEXT) TO authenticated;
