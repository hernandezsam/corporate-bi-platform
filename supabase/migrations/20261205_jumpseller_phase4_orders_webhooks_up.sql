-- ==============================================================================
-- MÓDULO CORPORATIVO: JUMPSELLER – FASE 4: PEDIDOS, RESERVAS, ASIGNACIÓN FEFO Y WEBHOOKS
-- - Tablas: sales_orders, sales_order_items, inventory_reservations,
--   sales_order_lot_allocations, jumpseller_webhook_events
-- - RPCs atómicas SECURITY INVOKER con SELECT ... FOR UPDATE:
--   * jumpseller_allocate_order_fefo (reserva/asigna lotes FEFO sin sobreventa)
--   * jumpseller_dispatch_order (confirma despacho y registra Kardex inmutable)
--   * jumpseller_cancel_or_restock_order (restitución idempotente sin duplicados)
-- ==============================================================================

-- 1. Pedidos sincronizados desde Jumpseller
CREATE TABLE IF NOT EXISTS public.sales_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  jumpseller_order_id BIGINT NOT NULL,
  order_number TEXT NOT NULL,
  order_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_name TEXT NOT NULL DEFAULT '',
  customer_email TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  shipping_address JSONB NOT NULL DEFAULT '{}'::jsonb,
  payment_status TEXT NOT NULL DEFAULT 'Pending',
  status_enum TEXT NOT NULL DEFAULT 'pending',
  preparation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (preparation_status IN ('pending', 'reserved', 'allocated', 'dispatched', 'canceled')),
  fulfillment_status TEXT NOT NULL DEFAULT 'Unfulfilled',
  shipping_status TEXT NOT NULL DEFAULT '',
  shipping_method_name TEXT NOT NULL DEFAULT '',
  shipping_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CLP',
  stock_reconciled BOOLEAN NOT NULL DEFAULT false,
  restock_processed BOOLEAN NOT NULL DEFAULT false,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, jumpseller_order_id)
);

CREATE INDEX IF NOT EXISTS idx_sales_orders_org_date
  ON public.sales_orders(organization_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_orders_org_status
  ON public.sales_orders(organization_id, status_enum, preparation_status);
CREATE INDEX IF NOT EXISTS idx_sales_orders_store
  ON public.sales_orders(store_id);

-- 2. Ítems de pedidos
CREATE TABLE IF NOT EXISTS public.sales_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.jumpseller_variants(id) ON DELETE SET NULL,
  jumpseller_product_id BIGINT,
  jumpseller_variant_id BIGINT,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  variant_option TEXT NOT NULL DEFAULT 'Estándar',
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  reserved_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  allocated_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (allocated_qty >= 0),
  dispatched_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (dispatched_qty >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_order_items_org ON public.sales_order_items(organization_id);
CREATE INDEX IF NOT EXISTS idx_sales_order_items_order ON public.sales_order_items(sales_order_id);
CREATE INDEX IF NOT EXISTS idx_sales_order_items_variant ON public.sales_order_items(variant_id) WHERE variant_id IS NOT NULL;

-- 3. Reservas de inventario asociadas a pedidos
CREATE TABLE IF NOT EXISTS public.inventory_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE CASCADE,
  lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
  sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  sales_order_item_id UUID NOT NULL REFERENCES public.sales_order_items(id) ON DELETE CASCADE,
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'fulfilled', 'released', 'canceled')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_reservations_org ON public.inventory_reservations(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_order ON public.inventory_reservations(sales_order_id);
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_variant ON public.inventory_reservations(variant_id, location_id);

-- 4. Asignación definitiva de lotes FEFO por ítem de pedido
CREATE TABLE IF NOT EXISTS public.sales_order_lot_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  sales_order_item_id UUID NOT NULL REFERENCES public.sales_order_items(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE CASCADE,
  lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE RESTRICT,
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'allocated'
    CHECK (status IN ('allocated', 'dispatched', 'restocked')),
  allocated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  dispatched_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  dispatched_at TIMESTAMPTZ,
  restocked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_lot_alloc_org ON public.sales_order_lot_allocations(organization_id);
CREATE INDEX IF NOT EXISTS idx_order_lot_alloc_order ON public.sales_order_lot_allocations(sales_order_id);
CREATE INDEX IF NOT EXISTS idx_order_lot_alloc_lot ON public.sales_order_lot_allocations(lot_id);

-- 5. Eventos de webhooks Jumpseller (idempotencia por delivery_id)
CREATE TABLE IF NOT EXISTS public.jumpseller_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  resource_id TEXT NOT NULL DEFAULT '',
  payload_hash TEXT NOT NULL DEFAULT '',
  hmac_verified BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processed', 'ignored_duplicate', 'failed')),
  error_message TEXT NOT NULL DEFAULT '',
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (store_id, delivery_id)
);

CREATE INDEX IF NOT EXISTS idx_js_webhook_events_org_date
  ON public.jumpseller_webhook_events(organization_id, received_at DESC);

-- ==============================================================================
-- RLS ESTRICTO EN TABLAS DE FASE 4
-- ==============================================================================
ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_lot_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jumpseller_webhook_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'sales_orders',
    'sales_order_items',
    'inventory_reservations',
    'sales_order_lot_allocations',
    'jumpseller_webhook_events'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_org', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''inventory_manager'',''purchasing'',''sales_ops'',''management'']));',
      tbl || '_select_org', tbl
    );
  END LOOP;
END $$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'sales_orders',
    'sales_order_items',
    'inventory_reservations',
    'sales_order_lot_allocations'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_ops', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_ops', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''sales_ops'',''inventory_manager'']));',
      tbl || '_insert_ops', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''sales_ops'',''inventory_manager'']))
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''sales_ops'',''inventory_manager'']));',
      tbl || '_update_ops', tbl
    );
  END LOOP;
END $$;

-- ==============================================================================
-- RPC 1: ASIGNAR LOTES FEFO Y RESERVAR STOCK PARA UN PEDIDO (ATÓMICA)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_allocate_order_fefo(
  p_org_id UUID,
  p_order_id UUID,
  p_location_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_order public.sales_orders%ROWTYPE;
  v_item RECORD;
  v_bal public.inventory_balances%ROWTYPE;
  v_lot RECORD;
  v_max_alert_day INT := 90;
  v_needed NUMERIC;
  v_take NUMERIC;
  v_total_allocated NUMERIC := 0;
  v_total_missing NUMERIC := 0;
  v_new_prep_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','sales_ops','inventory_manager']) THEN
    RAISE EXCEPTION 'Solo Administrador, Ventas/Operaciones o Encargado de inventario pueden asignar lotes a pedidos.';
  END IF;

  SELECT * INTO v_order
  FROM public.sales_orders
  WHERE id = p_order_id AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado.';
  END IF;

  IF v_order.preparation_status = 'dispatched' THEN
    RAISE EXCEPTION 'Este pedido ya fue despachado.';
  END IF;

  IF v_order.preparation_status = 'canceled' OR v_order.status_enum IN ('canceled', 'abandoned') THEN
    RAISE EXCEPTION 'No se pueden asignar lotes a un pedido cancelado o abandonado.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_locations
    WHERE id = p_location_id AND organization_id = p_org_id AND active = true
  ) THEN
    RAISE EXCEPTION 'Ubicación de despacho inválida.';
  END IF;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day
  FROM public.inventory_settings, unnest(expiration_alert_days) AS d
  WHERE organization_id = p_org_id;

  FOR v_item IN
    SELECT *
    FROM public.sales_order_items
    WHERE sales_order_id = p_order_id AND organization_id = p_org_id
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    v_needed := GREATEST(0, v_item.quantity - v_item.allocated_qty);
    CONTINUE WHEN v_needed <= 0;

    IF v_item.variant_id IS NULL THEN
      v_total_missing := v_total_missing + v_needed;
      CONTINUE;
    END IF;

    INSERT INTO public.inventory_balances (organization_id, variant_id, location_id, published_qty)
    VALUES (p_org_id, v_item.variant_id, p_location_id, 0)
    ON CONFLICT (variant_id, location_id) DO NOTHING;

    SELECT * INTO v_bal
    FROM public.inventory_balances
    WHERE variant_id = v_item.variant_id AND location_id = p_location_id
    FOR UPDATE;

    FOR v_lot IN
      SELECT *
      FROM public.inventory_lots
      WHERE organization_id = p_org_id
        AND variant_id = v_item.variant_id
        AND location_id = p_location_id
        AND available_qty > 0
        AND status IN ('available', 'expiring_soon')
        AND (expiration_date IS NULL OR expiration_date >= CURRENT_DATE)
      ORDER BY expiration_date ASC NULLS LAST, received_date ASC, created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_needed <= 0;
      v_take := LEAST(v_lot.available_qty, v_needed);

      UPDATE public.inventory_lots
      SET available_qty = available_qty - v_take,
          reserved_qty = reserved_qty + v_take,
          status = public.compute_inventory_lot_status(
            available_qty - v_take, reserved_qty + v_take, blocked_qty,
            expiration_date, manual_status, v_max_alert_day
          ),
          updated_at = now()
      WHERE id = v_lot.id;

      UPDATE public.inventory_balances
      SET reserved_qty = reserved_qty + v_take, updated_at = now()
      WHERE id = v_bal.id;

      INSERT INTO public.inventory_reservations (
        organization_id, variant_id, location_id, lot_id,
        sales_order_id, sales_order_item_id, quantity, status, created_by
      ) VALUES (
        p_org_id, v_item.variant_id, p_location_id, v_lot.id,
        p_order_id, v_item.id, v_take, 'active', v_uid
      );

      INSERT INTO public.sales_order_lot_allocations (
        organization_id, sales_order_id, sales_order_item_id,
        variant_id, location_id, lot_id, quantity, status, allocated_by
      ) VALUES (
        p_org_id, p_order_id, v_item.id,
        v_item.variant_id, p_location_id, v_lot.id, v_take, 'allocated', v_uid
      );

      UPDATE public.sales_order_items
      SET reserved_qty = reserved_qty + v_take,
          allocated_qty = allocated_qty + v_take,
          updated_at = now()
      WHERE id = v_item.id;

      v_total_allocated := v_total_allocated + v_take;
      v_needed := v_needed - v_take;
    END LOOP;

    IF v_needed > 0 THEN
      v_total_missing := v_total_missing + v_needed;
    END IF;
  END LOOP;

  IF v_total_allocated > 0 THEN
    v_new_prep_status := CASE WHEN v_total_missing = 0 THEN 'allocated' ELSE 'reserved' END;
    UPDATE public.sales_orders
    SET preparation_status = v_new_prep_status, updated_at = now()
    WHERE id = p_order_id;
  ELSE
    v_new_prep_status := v_order.preparation_status;
  END IF;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'allocate_order_fefo', 'sales_order', p_order_id::TEXT,
    jsonb_build_object(
      'order_number', v_order.order_number,
      'allocated_qty', v_total_allocated,
      'missing_qty', v_total_missing,
      'preparation_status', v_new_prep_status
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'allocated_qty', v_total_allocated,
    'missing_qty', v_total_missing,
    'preparation_status', v_new_prep_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_allocate_order_fefo(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_allocate_order_fefo(UUID, UUID, UUID) TO authenticated;

-- ==============================================================================
-- RPC 2: CONFIRMAR DESPACHO DE PEDIDO (DESCUENTA FÍSICO + RESERVA + KARDEX)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_dispatch_order(
  p_org_id UUID,
  p_order_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_order public.sales_orders%ROWTYPE;
  v_alloc RECORD;
  v_bal public.inventory_balances%ROWTYPE;
  v_lot public.inventory_lots%ROWTYPE;
  v_max_alert_day INT := 90;
  v_dispatched_total NUMERIC := 0;
  v_prev_stock NUMERIC;
  v_new_stock NUMERIC;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','sales_ops','inventory_manager']) THEN
    RAISE EXCEPTION 'No cuentas con permisos para despachar pedidos.';
  END IF;

  SELECT * INTO v_order
  FROM public.sales_orders
  WHERE id = p_order_id AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado.';
  END IF;

  -- Idempotencia: si ya fue despachado, no descuenta dos veces
  IF v_order.preparation_status = 'dispatched' THEN
    RETURN jsonb_build_object('ok', true, 'already_dispatched', true, 'dispatched_qty', 0);
  END IF;

  IF v_order.preparation_status = 'canceled' OR v_order.status_enum IN ('canceled', 'abandoned') THEN
    RAISE EXCEPTION 'No se puede despachar un pedido cancelado o abandonado.';
  END IF;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day
  FROM public.inventory_settings, unnest(expiration_alert_days) AS d
  WHERE organization_id = p_org_id;

  FOR v_alloc IN
    SELECT *
    FROM public.sales_order_lot_allocations
    WHERE sales_order_id = p_order_id
      AND organization_id = p_org_id
      AND status = 'allocated'
    FOR UPDATE
  LOOP
    SELECT * INTO v_lot
    FROM public.inventory_lots
    WHERE id = v_alloc.lot_id
    FOR UPDATE;

    IF v_lot.expiration_date IS NOT NULL AND v_lot.expiration_date < CURRENT_DATE THEN
      RAISE EXCEPTION 'El lote asignado % venció (%). Reasigna antes de despachar.', v_lot.lot_code, v_lot.expiration_date;
    END IF;

    SELECT * INTO v_bal
    FROM public.inventory_balances
    WHERE variant_id = v_alloc.variant_id AND location_id = v_alloc.location_id
    FOR UPDATE;

    v_prev_stock := v_bal.physical_qty;
    v_new_stock := GREATEST(0, v_prev_stock - v_alloc.quantity);

    UPDATE public.inventory_lots
    SET reserved_qty = GREATEST(0, reserved_qty - v_alloc.quantity),
        status = public.compute_inventory_lot_status(
          available_qty, GREATEST(0, reserved_qty - v_alloc.quantity), blocked_qty,
          expiration_date, manual_status, v_max_alert_day
        ),
        updated_at = now()
    WHERE id = v_lot.id;

    UPDATE public.inventory_balances
    SET physical_qty = v_new_stock,
        reserved_qty = GREATEST(0, reserved_qty - v_alloc.quantity),
        updated_at = now()
    WHERE id = v_bal.id;

    UPDATE public.sales_order_lot_allocations
    SET status = 'dispatched',
        dispatched_by = v_uid,
        dispatched_at = now(),
        updated_at = now()
    WHERE id = v_alloc.id;

    UPDATE public.sales_order_items
    SET reserved_qty = GREATEST(0, reserved_qty - v_alloc.quantity),
        dispatched_qty = dispatched_qty + v_alloc.quantity,
        updated_at = now()
    WHERE id = v_alloc.sales_order_item_id;

    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id, movement_type,
      quantity, signed_delta, previous_stock, new_stock, unit_cost,
      reason, reference_type, reference_id, reference_document, notes, created_by
    ) VALUES (
      p_org_id, v_alloc.variant_id, v_alloc.location_id, v_alloc.lot_id, 'order_fulfillment',
      v_alloc.quantity, -v_alloc.quantity, v_prev_stock, v_new_stock, v_lot.unit_cost,
      'Despacho pedido Jumpseller ' || v_order.order_number,
      'sales_order', p_order_id::TEXT, v_order.order_number,
      'Lote FEFO ' || v_lot.lot_code, v_uid
    );

    v_dispatched_total := v_dispatched_total + v_alloc.quantity;
  END LOOP;

  IF v_dispatched_total <= 0 THEN
    RAISE EXCEPTION 'Primero debes asignar lotes (FEFO) antes de confirmar el despacho.';
  END IF;

  UPDATE public.inventory_reservations
  SET status = 'fulfilled', updated_at = now()
  WHERE sales_order_id = p_order_id AND organization_id = p_org_id AND status = 'active';

  UPDATE public.sales_orders
  SET preparation_status = 'dispatched',
      stock_reconciled = true,
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'dispatch_order', 'sales_order', p_order_id::TEXT,
    jsonb_build_object('order_number', v_order.order_number, 'dispatched_qty', v_dispatched_total)
  );

  RETURN jsonb_build_object('ok', true, 'dispatched_qty', v_dispatched_total);
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_dispatch_order(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_dispatch_order(UUID, UUID) TO authenticated;

-- ==============================================================================
-- RPC 3: CANCELACIÓN / RESTITUCIÓN IDEMPOTENTE DE PEDIDO (SIN DUPLICADOS)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_cancel_or_restock_order(
  p_org_id UUID,
  p_order_id UUID,
  p_reason TEXT DEFAULT 'Cancelación / devolución de pedido'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_order public.sales_orders%ROWTYPE;
  v_alloc RECORD;
  v_lot public.inventory_lots%ROWTYPE;
  v_bal public.inventory_balances%ROWTYPE;
  v_max_alert_day INT := 90;
  v_released_qty NUMERIC := 0;
  v_restocked_qty NUMERIC := 0;
  v_is_expired BOOLEAN;
  v_prev_stock NUMERIC;
  v_new_stock NUMERIC;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','sales_ops','inventory_manager']) THEN
    RAISE EXCEPTION 'No cuentas con permisos para cancelar o restituir pedidos.';
  END IF;

  SELECT * INTO v_order
  FROM public.sales_orders
  WHERE id = p_order_id AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado.';
  END IF;

  -- Idempotencia estricta: nunca duplicar restituciones
  IF v_order.restock_processed THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_restocked', true,
      'released_qty', 0,
      'restocked_qty', 0
    );
  END IF;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day
  FROM public.inventory_settings, unnest(expiration_alert_days) AS d
  WHERE organization_id = p_org_id;

  FOR v_alloc IN
    SELECT *
    FROM public.sales_order_lot_allocations
    WHERE sales_order_id = p_order_id
      AND organization_id = p_org_id
      AND status IN ('allocated', 'dispatched')
    FOR UPDATE
  LOOP
    SELECT * INTO v_lot FROM public.inventory_lots WHERE id = v_alloc.lot_id FOR UPDATE;
    SELECT * INTO v_bal FROM public.inventory_balances
    WHERE variant_id = v_alloc.variant_id AND location_id = v_alloc.location_id FOR UPDATE;

    v_is_expired := (v_lot.expiration_date IS NOT NULL AND v_lot.expiration_date < CURRENT_DATE);

    IF v_alloc.status = 'allocated' THEN
      -- Liberar reserva (físico no cambió; vuelve de reserved a available o blocked si venció)
      UPDATE public.inventory_lots
      SET reserved_qty = GREATEST(0, reserved_qty - v_alloc.quantity),
          available_qty = available_qty + CASE WHEN v_is_expired THEN 0 ELSE v_alloc.quantity END,
          blocked_qty = blocked_qty + CASE WHEN v_is_expired THEN v_alloc.quantity ELSE 0 END,
          status = public.compute_inventory_lot_status(
            available_qty + CASE WHEN v_is_expired THEN 0 ELSE v_alloc.quantity END,
            GREATEST(0, reserved_qty - v_alloc.quantity),
            blocked_qty + CASE WHEN v_is_expired THEN v_alloc.quantity ELSE 0 END,
            expiration_date, manual_status, v_max_alert_day
          ),
          updated_at = now()
      WHERE id = v_lot.id;

      UPDATE public.inventory_balances
      SET reserved_qty = GREATEST(0, reserved_qty - v_alloc.quantity),
          blocked_qty = blocked_qty + CASE WHEN v_is_expired THEN v_alloc.quantity ELSE 0 END,
          updated_at = now()
      WHERE id = v_bal.id;

      v_released_qty := v_released_qty + v_alloc.quantity;
    ELSE
      -- Restituir stock ya despachado (incrementa físico y registra Kardex inmutable)
      v_prev_stock := v_bal.physical_qty;
      v_new_stock := v_prev_stock + v_alloc.quantity;

      UPDATE public.inventory_lots
      SET available_qty = available_qty + CASE WHEN v_is_expired THEN 0 ELSE v_alloc.quantity END,
          blocked_qty = blocked_qty + CASE WHEN v_is_expired THEN v_alloc.quantity ELSE 0 END,
          status = public.compute_inventory_lot_status(
            available_qty + CASE WHEN v_is_expired THEN 0 ELSE v_alloc.quantity END,
            reserved_qty,
            blocked_qty + CASE WHEN v_is_expired THEN v_alloc.quantity ELSE 0 END,
            expiration_date, manual_status, v_max_alert_day
          ),
          updated_at = now()
      WHERE id = v_lot.id;

      UPDATE public.inventory_balances
      SET physical_qty = v_new_stock,
          blocked_qty = blocked_qty + CASE WHEN v_is_expired THEN v_alloc.quantity ELSE 0 END,
          updated_at = now()
      WHERE id = v_bal.id;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id, movement_type,
        quantity, signed_delta, previous_stock, new_stock, unit_cost,
        reason, reference_type, reference_id, reference_document, notes, created_by
      ) VALUES (
        p_org_id, v_alloc.variant_id, v_alloc.location_id, v_alloc.lot_id, 'order_restock',
        v_alloc.quantity, v_alloc.quantity, v_prev_stock, v_new_stock, v_lot.unit_cost,
        COALESCE(NULLIF(p_reason, ''), 'Restitución pedido ' || v_order.order_number),
        'sales_order', p_order_id::TEXT, v_order.order_number,
        CASE WHEN v_is_expired THEN 'Restituido a bloqueado por vencimiento' ELSE 'Restituido a lote ' || v_lot.lot_code END,
        v_uid
      );

      v_restocked_qty := v_restocked_qty + v_alloc.quantity;
    END IF;

    UPDATE public.sales_order_lot_allocations
    SET status = 'restocked', restocked_at = now(), updated_at = now()
    WHERE id = v_alloc.id;
  END LOOP;

  UPDATE public.inventory_reservations
  SET status = 'canceled', updated_at = now()
  WHERE sales_order_id = p_order_id AND organization_id = p_org_id AND status = 'active';

  UPDATE public.sales_order_items
  SET reserved_qty = 0, allocated_qty = 0, updated_at = now()
  WHERE sales_order_id = p_order_id AND organization_id = p_org_id;

  UPDATE public.sales_orders
  SET preparation_status = 'canceled',
      restock_processed = true,
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'cancel_or_restock_order', 'sales_order', p_order_id::TEXT,
    jsonb_build_object(
      'order_number', v_order.order_number,
      'released_qty', v_released_qty,
      'restocked_qty', v_restocked_qty,
      'reason', p_reason
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'released_qty', v_released_qty,
    'restocked_qty', v_restocked_qty
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_cancel_or_restock_order(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_cancel_or_restock_order(UUID, UUID, TEXT) TO authenticated;
