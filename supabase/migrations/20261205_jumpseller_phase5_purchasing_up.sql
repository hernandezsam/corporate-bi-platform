-- ==============================================================================
-- FASE 5: PROVEEDORES, ÓRDENES DE COMPRA, RECEPCIONES CON ADJUNTOS Y LOTES (UP)
-- Módulo Corporativo JUMPSELLER — Gestión Integral de Tienda Online
-- ==============================================================================

-- 1. Proveedores
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  tax_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT '30 días',
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_org_active
  ON public.suppliers(organization_id, active, name);

-- 2. Órdenes de Compra Internas
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE RESTRICT,
  po_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'sent', 'partial', 'received', 'canceled')
  ),
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_date DATE,
  currency TEXT NOT NULL DEFAULT 'CLP',
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, po_number)
);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_org_status
  ON public.purchase_orders(organization_id, status, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier
  ON public.purchase_orders(organization_id, supplier_id);

-- 3. Líneas de Orden de Compra
CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE RESTRICT,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  variant_option TEXT NOT NULL DEFAULT 'Estándar',
  ordered_qty NUMERIC(14,4) NOT NULL CHECK (ordered_qty > 0),
  received_qty NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  line_total NUMERIC(14,2) GENERATED ALWAYS AS (ROUND(ordered_qty * unit_cost, 2)) STORED,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_order_items_po
  ON public.purchase_order_items(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_purchase_order_items_variant
  ON public.purchase_order_items(organization_id, variant_id);

-- 4. Recepciones de Mercadería (parciales o completas + adjuntos)
CREATE TABLE IF NOT EXISTS public.purchase_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'factura' CHECK (
    document_type IN ('factura', 'guia', 'boleta', 'otro')
  ),
  document_number TEXT NOT NULL DEFAULT '',
  document_storage_path TEXT NOT NULL DEFAULT '',
  document_file_name TEXT NOT NULL DEFAULT '',
  document_mime_type TEXT NOT NULL DEFAULT '',
  document_file_size BIGINT NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_receipts_org_po
  ON public.purchase_receipts(organization_id, purchase_order_id, received_at DESC);

-- 5. Líneas de Recepción con vínculo directo a Lote y Movimiento
CREATE TABLE IF NOT EXISTS public.purchase_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  purchase_receipt_id UUID NOT NULL REFERENCES public.purchase_receipts(id) ON DELETE CASCADE,
  purchase_order_item_id UUID NOT NULL REFERENCES public.purchase_order_items(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES public.jumpseller_variants(id) ON DELETE RESTRICT,
  lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
  movement_id UUID REFERENCES public.inventory_movements(id) ON DELETE SET NULL,
  received_qty NUMERIC(14,4) NOT NULL CHECK (received_qty > 0),
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  lot_code TEXT NOT NULL DEFAULT '',
  manufactured_date DATE,
  expiration_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_receipt_items_receipt
  ON public.purchase_receipt_items(purchase_receipt_id);
CREATE INDEX IF NOT EXISTS idx_purchase_receipt_items_lot
  ON public.purchase_receipt_items(organization_id, lot_id);

-- ==============================================================================
-- RLS ESTRICTO POR EMPRESA Y ROL EN TABLAS DE FASE 5
-- ==============================================================================
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_receipt_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'suppliers',
    'purchase_orders',
    'purchase_order_items',
    'purchase_receipts',
    'purchase_receipt_items'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_org', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''inventory_manager'',''purchasing'',''sales_ops'',''management'']));',
      tbl || '_select_org',
      tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_ops', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''purchasing'',''inventory_manager'']));',
      tbl || '_insert_ops',
      tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_ops', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''purchasing'',''inventory_manager'']))
       WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY[''admin'',''purchasing'',''inventory_manager'']));',
      tbl || '_update_ops',
      tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_admin', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
       USING (private.jumpseller_has_role(organization_id, ARRAY[''admin'']));',
      tbl || '_delete_admin',
      tbl
    );
  END LOOP;
END $$;

-- Permitir a compras y ventas/operaciones actualizar saldos dentro de RPCs SECURITY INVOKER
DROP POLICY IF EXISTS inventory_balances_insert_ops ON public.inventory_balances;
CREATE POLICY inventory_balances_insert_ops ON public.inventory_balances
  FOR INSERT TO authenticated
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']));

DROP POLICY IF EXISTS inventory_balances_update_ops ON public.inventory_balances;
CREATE POLICY inventory_balances_update_ops ON public.inventory_balances
  FOR UPDATE TO authenticated
  USING (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']))
  WITH CHECK (private.jumpseller_has_role(organization_id, ARRAY['admin','inventory_manager','purchasing','sales_ops']));

-- ==============================================================================
-- RPC ATÓMICA: RECEPCIÓN PARCIAL O COMPLETA DE ORDEN DE COMPRA
-- Genera automáticamente: Recepción + Ingreso de Inventario + Lote + Movimiento Kardex + Auditoría
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_receive_purchase_order(
  p_org_id UUID,
  p_purchase_order_id UUID,
  p_location_id UUID,
  p_document_type TEXT DEFAULT 'factura',
  p_document_number TEXT DEFAULT '',
  p_document_storage_path TEXT DEFAULT '',
  p_document_file_name TEXT DEFAULT '',
  p_document_mime_type TEXT DEFAULT '',
  p_document_file_size BIGINT DEFAULT 0,
  p_notes TEXT DEFAULT '',
  p_items JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_po public.purchase_orders%ROWTYPE;
  v_supplier_name TEXT;
  v_receipt_id UUID;
  v_receipt_number TEXT;
  v_max_alert_day INT := 90;
  v_item JSONB;
  v_po_item public.purchase_order_items%ROWTYPE;
  v_var public.jumpseller_variants%ROWTYPE;
  v_bal public.inventory_balances%ROWTYPE;
  v_qty NUMERIC;
  v_unit_cost NUMERIC;
  v_lot_code TEXT;
  v_mfg_date DATE;
  v_exp_date DATE;
  v_lot_id UUID;
  v_lot_status TEXT;
  v_is_expired BOOLEAN;
  v_prev_stock NUMERIC;
  v_new_stock NUMERIC;
  v_mov_id UUID;
  v_total_received_units NUMERIC := 0;
  v_items_processed INT := 0;
  v_lots_created INT := 0;
  v_pending_lines INT := 0;
  v_new_po_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','purchasing','inventory_manager']) THEN
    RAISE EXCEPTION 'No cuentas con permisos para recepcionar órdenes de compra.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Debes incluir al menos un producto a recepcionar.';
  END IF;

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Orden de compra no encontrada.';
  END IF;

  IF v_po.status IN ('received', 'canceled') THEN
    RAISE EXCEPTION 'La orden de compra % ya se encuentra en estado %.', v_po.po_number, v_po.status;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_locations
    WHERE id = p_location_id AND organization_id = p_org_id AND active = true
  ) THEN
    RAISE EXCEPTION 'Ubicación de recepción inválida.';
  END IF;

  SELECT name INTO v_supplier_name
  FROM public.suppliers
  WHERE id = v_po.supplier_id AND organization_id = p_org_id;

  SELECT COALESCE(MAX(d), 90) INTO v_max_alert_day
  FROM public.inventory_settings, unnest(expiration_alert_days) AS d
  WHERE organization_id = p_org_id;

  v_receipt_number := 'REC-' || to_char(now(), 'YYYYMMDD-HH24MISS') || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4);

  INSERT INTO public.purchase_receipts (
    organization_id, purchase_order_id, supplier_id, location_id,
    receipt_number, document_type, document_number,
    document_storage_path, document_file_name, document_mime_type, document_file_size,
    notes, received_at, received_by
  ) VALUES (
    p_org_id, p_purchase_order_id, v_po.supplier_id, p_location_id,
    v_receipt_number,
    CASE WHEN p_document_type IN ('factura','guia','boleta','otro') THEN p_document_type ELSE 'factura' END,
    COALESCE(p_document_number, ''),
    COALESCE(p_document_storage_path, ''),
    COALESCE(p_document_file_name, ''),
    COALESCE(p_document_mime_type, ''),
    GREATEST(0, COALESCE(p_document_file_size, 0)),
    COALESCE(p_notes, ''),
    now(), v_uid
  )
  RETURNING id INTO v_receipt_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'received_qty')::NUMERIC, 0);
    IF v_qty <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_po_item
    FROM public.purchase_order_items
    WHERE id = (v_item->>'purchase_order_item_id')::UUID
      AND purchase_order_id = p_purchase_order_id
      AND organization_id = p_org_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ítem de orden de compra no encontrado.';
    END IF;

    IF (v_po_item.received_qty + v_qty) > v_po_item.ordered_qty THEN
      RAISE EXCEPTION 'La cantidad a recibir (%) supera el saldo pendiente (%) para %.',
        v_qty, (v_po_item.ordered_qty - v_po_item.received_qty), v_po_item.product_name;
    END IF;

    SELECT * INTO v_var
    FROM public.jumpseller_variants
    WHERE id = v_po_item.variant_id AND organization_id = p_org_id;

    v_unit_cost := COALESCE(NULLIF(v_item->>'unit_cost', '')::NUMERIC, v_po_item.unit_cost, v_var.cost, 0);
    v_lot_code := NULLIF(TRIM(COALESCE(v_item->>'lot_code', '')), '');
    v_mfg_date := NULLIF(TRIM(COALESCE(v_item->>'manufactured_date', '')), '')::DATE;
    v_exp_date := NULLIF(TRIM(COALESCE(v_item->>'expiration_date', '')), '')::DATE;

    -- Asegurar y bloquear fila de inventario
    INSERT INTO public.inventory_balances (organization_id, variant_id, location_id, published_qty)
    VALUES (p_org_id, v_po_item.variant_id, p_location_id, COALESCE(v_var.published_stock, 0))
    ON CONFLICT (variant_id, location_id) DO NOTHING;

    SELECT * INTO v_bal
    FROM public.inventory_balances
    WHERE variant_id = v_po_item.variant_id AND location_id = p_location_id
    FOR UPDATE;

    v_prev_stock := v_bal.physical_qty;
    v_new_stock := v_prev_stock + v_qty;
    v_is_expired := (v_exp_date IS NOT NULL AND v_exp_date < CURRENT_DATE);

    -- Crear o actualizar lote si aplica control de lotes o si se ingresó código/vencimiento
    v_lot_id := NULL;
    IF COALESCE(v_var.track_lots, true) OR v_lot_code IS NOT NULL OR v_exp_date IS NOT NULL THEN
      IF v_lot_code IS NULL THEN
        v_lot_code := 'LOTE-' || v_po.po_number || '-' || to_char(now(), 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4);
      END IF;

      v_lot_status := public.compute_inventory_lot_status(
        CASE WHEN v_is_expired THEN 0 ELSE v_qty END,
        0,
        CASE WHEN v_is_expired THEN v_qty ELSE 0 END,
        v_exp_date,
        NULL,
        v_max_alert_day
      );

      INSERT INTO public.inventory_lots (
        organization_id, variant_id, location_id, lot_code,
        received_date, manufactured_date, expiration_date,
        received_qty, available_qty, reserved_qty, blocked_qty,
        unit_cost, supplier_name, purchase_document_ref, status, created_by, notes
      ) VALUES (
        p_org_id, v_po_item.variant_id, p_location_id, v_lot_code,
        CURRENT_DATE, v_mfg_date, v_exp_date,
        v_qty,
        CASE WHEN v_is_expired THEN 0 ELSE v_qty END,
        0,
        CASE WHEN v_is_expired THEN v_qty ELSE 0 END,
        v_unit_cost,
        COALESCE(v_supplier_name, ''),
        COALESCE(NULLIF(p_document_number, ''), v_po.po_number),
        v_lot_status, v_uid,
        'Recepción OC ' || v_po.po_number || CASE WHEN COALESCE(p_notes, '') <> '' THEN ' · ' || p_notes ELSE '' END
      )
      ON CONFLICT (organization_id, variant_id, location_id, lot_code)
      DO UPDATE SET
        received_qty = public.inventory_lots.received_qty + EXCLUDED.received_qty,
        available_qty = public.inventory_lots.available_qty + EXCLUDED.available_qty,
        blocked_qty = public.inventory_lots.blocked_qty + EXCLUDED.blocked_qty,
        expiration_date = COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
        manufactured_date = COALESCE(EXCLUDED.manufactured_date, public.inventory_lots.manufactured_date),
        unit_cost = COALESCE(EXCLUDED.unit_cost, public.inventory_lots.unit_cost),
        updated_at = now()
      RETURNING id INTO v_lot_id;

      v_lots_created := v_lots_created + 1;
    END IF;

    -- Actualizar saldo físico (y bloqueado si el lote llegó ya vencido)
    UPDATE public.inventory_balances
    SET physical_qty = v_new_stock,
        blocked_qty = blocked_qty + CASE WHEN v_is_expired THEN v_qty ELSE 0 END,
        updated_at = now()
    WHERE id = v_bal.id;

    -- Registrar movimiento inmutable en Kardex
    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id,
      movement_type, quantity, signed_delta, previous_stock, new_stock,
      unit_cost, reason, reference_type, reference_id, reference_document,
      supplier_name, created_by, notes
    ) VALUES (
      p_org_id, v_po_item.variant_id, p_location_id, v_lot_id,
      'inbound', v_qty, v_qty, v_prev_stock, v_new_stock,
      v_unit_cost,
      'Recepción orden de compra ' || v_po.po_number,
      'purchase_receipt', v_receipt_id::TEXT,
      COALESCE(NULLIF(p_document_number, ''), v_po.po_number),
      COALESCE(v_supplier_name, ''),
      v_uid,
      COALESCE(p_notes, '')
    )
    RETURNING id INTO v_mov_id;

    -- Actualizar ítem de OC y registrar ítem de recepción
    UPDATE public.purchase_order_items
    SET received_qty = received_qty + v_qty,
        updated_at = now()
    WHERE id = v_po_item.id;

    INSERT INTO public.purchase_receipt_items (
      organization_id, purchase_receipt_id, purchase_order_item_id,
      variant_id, lot_id, movement_id,
      received_qty, unit_cost, lot_code, manufactured_date, expiration_date
    ) VALUES (
      p_org_id, v_receipt_id, v_po_item.id,
      v_po_item.variant_id, v_lot_id, v_mov_id,
      v_qty, v_unit_cost, COALESCE(v_lot_code, ''), v_mfg_date, v_exp_date
    );

    v_total_received_units := v_total_received_units + v_qty;
    v_items_processed := v_items_processed + 1;
  END LOOP;

  IF v_items_processed = 0 THEN
    RAISE EXCEPTION 'Ningún ítem tenía cantidad mayor a cero para recepcionar.';
  END IF;

  -- Calcular nuevo estado de la Orden de Compra
  SELECT COUNT(*) INTO v_pending_lines
  FROM public.purchase_order_items
  WHERE purchase_order_id = p_purchase_order_id
    AND received_qty < ordered_qty;

  v_new_po_status := CASE WHEN v_pending_lines = 0 THEN 'received' ELSE 'partial' END;

  UPDATE public.purchase_orders
  SET status = v_new_po_status,
      updated_at = now()
  WHERE id = p_purchase_order_id;

  -- Resolver alerta de recepción pendiente si la OC quedó completamente recibida
  IF v_new_po_status = 'received' THEN
    UPDATE public.inventory_alerts
    SET status = 'resolved',
        resolved_by = v_uid,
        resolved_at = now(),
        updated_at = now()
    WHERE organization_id = p_org_id
      AND dedupe_key = 'pending_receipt:' || p_purchase_order_id::TEXT
      AND status IN ('open', 'acknowledged');
  END IF;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'receive_purchase_order', 'purchase_receipt', v_receipt_id::TEXT,
    jsonb_build_object(
      'purchase_order_id', p_purchase_order_id,
      'po_number', v_po.po_number,
      'receipt_number', v_receipt_number,
      'items_processed', v_items_processed,
      'total_received_units', v_total_received_units,
      'lots_created', v_lots_created,
      'new_po_status', v_new_po_status
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'items_processed', v_items_processed,
    'total_received_units', v_total_received_units,
    'lots_created', v_lots_created,
    'new_po_status', v_new_po_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_receive_purchase_order(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_receive_purchase_order(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, JSONB) TO authenticated;
