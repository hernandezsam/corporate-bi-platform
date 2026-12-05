-- ==============================================================================
-- FASE 6: FACTURAS DE PROVEEDORES, CONTROL DE PAGOS POR VENCIMIENTO,
-- INGRESO DE LOTES DESDE FACTURA Y VALIDACIÓN INTEGRAL (UP)
-- Módulo Corporativo JUMPSELLER — Gestión Integral de Tienda Online
-- ==============================================================================

-- 1. Ampliar tipos de alerta permitidos para incluir vencimiento de facturas
ALTER TABLE public.inventory_alerts
  DROP CONSTRAINT IF EXISTS inventory_alerts_alert_type_check;

ALTER TABLE public.inventory_alerts
  ADD CONSTRAINT inventory_alerts_alert_type_check CHECK (
    alert_type IN (
      'low_stock',
      'out_of_stock',
      'lot_expiring',
      'lot_expired',
      'stock_diff',
      'pending_order',
      'pending_receipt',
      'sync_error',
      'irregular_movement',
      'invoice_due_soon',
      'invoice_overdue'
    )
  );

-- 2. Facturas de Proveedores (directas o vinculadas a OC, con vencimiento y pagos)
CREATE TABLE IF NOT EXISTS public.supplier_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.jumpseller_stores(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  purchase_order_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  location_id UUID NOT NULL REFERENCES public.inventory_locations(id) ON DELETE RESTRICT,
  invoice_type TEXT NOT NULL DEFAULT 'factura' CHECK (
    invoice_type IN ('factura', 'factura_exenta', 'boleta', 'nota_debito', 'otro')
  ),
  invoice_number TEXT NOT NULL,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CLP',
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'partial', 'paid', 'overdue', 'canceled')
  ),
  inventory_ingested BOOLEAN NOT NULL DEFAULT false,
  document_storage_path TEXT NOT NULL DEFAULT '',
  document_file_name TEXT NOT NULL DEFAULT '',
  document_mime_type TEXT NOT NULL DEFAULT '',
  document_file_size BIGINT NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, supplier_id, invoice_type, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_supplier_invoices_org_due
  ON public.supplier_invoices(organization_id, payment_status, due_date ASC);
CREATE INDEX IF NOT EXISTS idx_supplier_invoices_supplier
  ON public.supplier_invoices(organization_id, supplier_id, issue_date DESC);

-- 3. Ítems de Factura de Proveedor (con lote y movimiento de Kardex asociado)
CREATE TABLE IF NOT EXISTS public.supplier_invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.supplier_invoices(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.jumpseller_variants(id) ON DELETE RESTRICT,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  variant_option TEXT NOT NULL DEFAULT 'Estándar',
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  line_total NUMERIC(14,2) GENERATED ALWAYS AS (ROUND(quantity * unit_cost, 2)) STORED,
  lot_id UUID REFERENCES public.inventory_lots(id) ON DELETE SET NULL,
  movement_id UUID REFERENCES public.inventory_movements(id) ON DELETE SET NULL,
  lot_code TEXT NOT NULL DEFAULT '',
  manufactured_date DATE,
  expiration_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_invoice_items_invoice
  ON public.supplier_invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_supplier_invoice_items_lot
  ON public.supplier_invoice_items(organization_id, lot_id);

-- 4. Pagos / Abonos de Facturas de Proveedores
CREATE TABLE IF NOT EXISTS public.supplier_invoice_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.supplier_invoices(id) ON DELETE CASCADE,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'transferencia' CHECK (
    payment_method IN ('transferencia', 'efectivo', 'cheque', 'tarjeta', 'compensacion', 'otro')
  ),
  reference_number TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplier_invoice_payments_invoice
  ON public.supplier_invoice_payments(invoice_id, payment_date DESC);

-- ==============================================================================
-- RLS ESTRICTO POR EMPRESA Y ROL EN TABLAS DE FACTURAS
-- ==============================================================================
ALTER TABLE public.supplier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_invoice_payments ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'supplier_invoices',
    'supplier_invoice_items',
    'supplier_invoice_payments'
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

-- ==============================================================================
-- RPC 1: CREAR FACTURA DE PROVEEDOR (CON INGRESO ATÓMICO DE STOCK, LOTES Y PAGO INICIAL)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_create_supplier_invoice(
  p_org_id UUID,
  p_store_id UUID,
  p_supplier_id UUID,
  p_location_id UUID,
  p_purchase_order_id UUID DEFAULT NULL,
  p_invoice_type TEXT DEFAULT 'factura',
  p_invoice_number TEXT DEFAULT '',
  p_issue_date DATE DEFAULT CURRENT_DATE,
  p_due_date DATE DEFAULT CURRENT_DATE,
  p_currency TEXT DEFAULT 'CLP',
  p_tax_amount NUMERIC DEFAULT 0,
  p_ingest_inventory BOOLEAN DEFAULT true,
  p_initial_paid_amount NUMERIC DEFAULT 0,
  p_initial_payment_method TEXT DEFAULT 'transferencia',
  p_initial_payment_ref TEXT DEFAULT '',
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
  v_supplier_name TEXT;
  v_invoice_id UUID;
  v_max_alert_day INT := 90;
  v_item JSONB;
  v_var public.jumpseller_variants%ROWTYPE;
  v_prod_name TEXT;
  v_bal public.inventory_balances%ROWTYPE;
  v_qty NUMERIC;
  v_unit_cost NUMERIC;
  v_subtotal NUMERIC := 0;
  v_total NUMERIC := 0;
  v_paid NUMERIC := 0;
  v_pay_status TEXT;
  v_lot_code TEXT;
  v_mfg_date DATE;
  v_exp_date DATE;
  v_lot_id UUID;
  v_lot_status TEXT;
  v_is_expired BOOLEAN;
  v_prev_stock NUMERIC;
  v_new_stock NUMERIC;
  v_mov_id UUID;
  v_lots_created INT := 0;
  v_items_count INT := 0;
  v_clean_inv_num TEXT;
  v_days_to_due INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','purchasing','inventory_manager']) THEN
    RAISE EXCEPTION 'No cuentas con permisos para ingresar facturas de proveedores.';
  END IF;

  v_clean_inv_num := TRIM(COALESCE(p_invoice_number, ''));
  IF v_clean_inv_num = '' THEN
    RAISE EXCEPTION 'Debes ingresar el número de factura o documento.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Debes agregar al menos un producto a la factura.';
  END IF;

  SELECT name INTO v_supplier_name
  FROM public.suppliers
  WHERE id = p_supplier_id AND organization_id = p_org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proveedor no encontrado en esta empresa.';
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

  -- Calcular subtotal
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::NUMERIC, 0);
    v_unit_cost := COALESCE((v_item->>'unit_cost')::NUMERIC, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Todas las líneas deben tener cantidad mayor a 0.';
    END IF;
    v_subtotal := v_subtotal + ROUND(v_qty * v_unit_cost, 2);
  END LOOP;

  v_total := ROUND(v_subtotal + GREATEST(0, COALESCE(p_tax_amount, 0)), 2);
  v_paid := LEAST(v_total, GREATEST(0, COALESCE(p_initial_paid_amount, 0)));

  IF v_paid >= v_total AND v_total > 0 THEN
    v_pay_status := 'paid';
  ELSIF v_paid > 0 THEN
    v_pay_status := 'partial';
  ELSIF p_due_date < CURRENT_DATE THEN
    v_pay_status := 'overdue';
  ELSE
    v_pay_status := 'pending';
  END IF;

  INSERT INTO public.supplier_invoices (
    organization_id, store_id, supplier_id, purchase_order_id, location_id,
    invoice_type, invoice_number, issue_date, due_date, currency,
    subtotal, tax_amount, total_amount, paid_amount, payment_status,
    inventory_ingested,
    document_storage_path, document_file_name, document_mime_type, document_file_size,
    notes, created_by
  ) VALUES (
    p_org_id, p_store_id, p_supplier_id, p_purchase_order_id, p_location_id,
    CASE WHEN p_invoice_type IN ('factura','factura_exenta','boleta','nota_debito','otro') THEN p_invoice_type ELSE 'factura' END,
    v_clean_inv_num,
    COALESCE(p_issue_date, CURRENT_DATE),
    COALESCE(p_due_date, CURRENT_DATE),
    COALESCE(NULLIF(p_currency, ''), 'CLP'),
    v_subtotal,
    GREATEST(0, COALESCE(p_tax_amount, 0)),
    v_total,
    v_paid,
    v_pay_status,
    COALESCE(p_ingest_inventory, true),
    COALESCE(p_document_storage_path, ''),
    COALESCE(p_document_file_name, ''),
    COALESCE(p_document_mime_type, ''),
    GREATEST(0, COALESCE(p_document_file_size, 0)),
    COALESCE(p_notes, ''),
    v_uid
  )
  RETURNING id INTO v_invoice_id;

  -- Procesar cada línea + opcionalmente ingresar stock y lotes
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::NUMERIC, 0);
    v_unit_cost := COALESCE((v_item->>'unit_cost')::NUMERIC, 0);
    v_lot_code := NULLIF(TRIM(COALESCE(v_item->>'lot_code', '')), '');
    v_mfg_date := NULLIF(TRIM(COALESCE(v_item->>'manufactured_date', '')), '')::DATE;
    v_exp_date := NULLIF(TRIM(COALESCE(v_item->>'expiration_date', '')), '')::DATE;
    v_lot_id := NULL;
    v_mov_id := NULL;

    SELECT * INTO v_var
    FROM public.jumpseller_variants
    WHERE id = (v_item->>'variant_id')::UUID AND organization_id = p_org_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Variante no encontrada en la empresa activa.';
    END IF;

    SELECT name INTO v_prod_name
    FROM public.jumpseller_products
    WHERE id = v_var.product_id;

    IF COALESCE(p_ingest_inventory, true) THEN
      INSERT INTO public.inventory_balances (organization_id, variant_id, location_id, published_qty)
      VALUES (p_org_id, v_var.id, p_location_id, COALESCE(v_var.published_stock, 0))
      ON CONFLICT (variant_id, location_id) DO NOTHING;

      SELECT * INTO v_bal
      FROM public.inventory_balances
      WHERE variant_id = v_var.id AND location_id = p_location_id
      FOR UPDATE;

      v_prev_stock := v_bal.physical_qty;
      v_new_stock := v_prev_stock + v_qty;
      v_is_expired := (v_exp_date IS NOT NULL AND v_exp_date < CURRENT_DATE);

      IF COALESCE(v_var.track_lots, true) OR v_lot_code IS NOT NULL OR v_exp_date IS NOT NULL THEN
        IF v_lot_code IS NULL THEN
          v_lot_code := 'LOTE-FAC-' || regexp_replace(v_clean_inv_num, '[^A-Za-z0-9]', '', 'g') || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4);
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
          p_org_id, v_var.id, p_location_id, v_lot_code,
          COALESCE(p_issue_date, CURRENT_DATE), v_mfg_date, v_exp_date,
          v_qty,
          CASE WHEN v_is_expired THEN 0 ELSE v_qty END,
          0,
          CASE WHEN v_is_expired THEN v_qty ELSE 0 END,
          v_unit_cost,
          COALESCE(v_supplier_name, ''),
          v_clean_inv_num,
          v_lot_status, v_uid,
          'Ingreso por factura ' || v_clean_inv_num || CASE WHEN COALESCE(p_notes, '') <> '' THEN ' · ' || p_notes ELSE '' END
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

      UPDATE public.inventory_balances
      SET physical_qty = v_new_stock,
          blocked_qty = blocked_qty + CASE WHEN v_is_expired THEN v_qty ELSE 0 END,
          updated_at = now()
      WHERE id = v_bal.id;

      INSERT INTO public.inventory_movements (
        organization_id, variant_id, location_id, lot_id,
        movement_type, quantity, signed_delta, previous_stock, new_stock,
        unit_cost, reason, reference_type, reference_id, reference_document,
        supplier_name, created_by, notes
      ) VALUES (
        p_org_id, v_var.id, p_location_id, v_lot_id,
        'inbound', v_qty, v_qty, v_prev_stock, v_new_stock,
        v_unit_cost,
        'Ingreso por factura proveedor ' || v_clean_inv_num,
        'supplier_invoice', v_invoice_id::TEXT, v_clean_inv_num,
        COALESCE(v_supplier_name, ''), v_uid, COALESCE(p_notes, '')
      )
      RETURNING id INTO v_mov_id;
    END IF;

    INSERT INTO public.supplier_invoice_items (
      organization_id, invoice_id, variant_id, sku, product_name, variant_option,
      quantity, unit_cost, lot_id, movement_id, lot_code, manufactured_date, expiration_date
    ) VALUES (
      p_org_id, v_invoice_id, v_var.id, COALESCE(v_var.sku, ''),
      COALESCE(v_prod_name, 'Producto'), COALESCE(v_var.option_summary, 'Estándar'),
      v_qty, v_unit_cost, v_lot_id, v_mov_id,
      COALESCE(v_lot_code, ''), v_mfg_date, v_exp_date
    );

    v_items_count := v_items_count + 1;
  END LOOP;

  -- Si hubo pago inicial, registrar en historial de pagos
  IF v_paid > 0 THEN
    INSERT INTO public.supplier_invoice_payments (
      organization_id, invoice_id, payment_date, amount,
      payment_method, reference_number, notes, recorded_by
    ) VALUES (
      p_org_id, v_invoice_id, COALESCE(p_issue_date, CURRENT_DATE), v_paid,
      CASE WHEN p_initial_payment_method IN ('transferencia','efectivo','cheque','tarjeta','compensacion','otro') THEN p_initial_payment_method ELSE 'transferencia' END,
      COALESCE(p_initial_payment_ref, ''),
      'Pago registrado al ingresar factura',
      v_uid
    );
  END IF;

  -- Alerta si la factura ya vence pronto o está vencida y tiene saldo pendiente
  IF v_pay_status <> 'paid' THEN
    v_days_to_due := (COALESCE(p_due_date, CURRENT_DATE) - CURRENT_DATE);
    IF v_days_to_due < 0 THEN
      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, reference_id,
        title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'invoice_overdue', 'critical', v_invoice_id::TEXT,
        'Factura vencida: ' || v_clean_inv_num,
        'Factura ' || v_clean_inv_num || ' de ' || v_supplier_name || ' venció el ' || p_due_date::TEXT || ' (saldo pendiente: ' || (v_total - v_paid)::NUMERIC(14,2) || ').',
        'invoice_due:' || v_invoice_id::TEXT, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET severity = 'critical', title = EXCLUDED.title, message = EXCLUDED.message, updated_at = now();
    ELSIF v_days_to_due <= 7 THEN
      INSERT INTO public.inventory_alerts (
        organization_id, alert_type, severity, reference_id,
        title, message, dedupe_key, status
      ) VALUES (
        p_org_id, 'invoice_due_soon', 'warning', v_invoice_id::TEXT,
        'Factura próxima a vencer (' || v_days_to_due || ' días): ' || v_clean_inv_num,
        'Factura ' || v_clean_inv_num || ' de ' || v_supplier_name || ' vence el ' || p_due_date::TEXT || ' (saldo pendiente: ' || (v_total - v_paid)::NUMERIC(14,2) || ').',
        'invoice_due:' || v_invoice_id::TEXT, 'open'
      )
      ON CONFLICT (organization_id, dedupe_key) WHERE status IN ('open', 'acknowledged')
      DO UPDATE SET severity = 'warning', title = EXCLUDED.title, message = EXCLUDED.message, updated_at = now();
    END IF;
  END IF;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'create_supplier_invoice', 'supplier_invoice', v_invoice_id::TEXT,
    jsonb_build_object(
      'invoice_number', v_clean_inv_num,
      'supplier_name', v_supplier_name,
      'total_amount', v_total,
      'paid_amount', v_paid,
      'due_date', p_due_date,
      'inventory_ingested', p_ingest_inventory,
      'lots_created', v_lots_created
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'invoice_id', v_invoice_id,
    'invoice_number', v_clean_inv_num,
    'total_amount', v_total,
    'paid_amount', v_paid,
    'payment_status', v_pay_status,
    'items_count', v_items_count,
    'lots_created', v_lots_created
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_create_supplier_invoice(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, DATE, TEXT, NUMERIC, BOOLEAN, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_create_supplier_invoice(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, DATE, TEXT, NUMERIC, BOOLEAN, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, JSONB) TO authenticated;

-- ==============================================================================
-- RPC 2: REGISTRAR PAGO O ABONO DE FACTURA DE PROVEEDOR (ATÓMICO)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.jumpseller_record_invoice_payment(
  p_org_id UUID,
  p_invoice_id UUID,
  p_payment_date DATE DEFAULT CURRENT_DATE,
  p_amount NUMERIC DEFAULT 0,
  p_payment_method TEXT DEFAULT 'transferencia',
  p_reference_number TEXT DEFAULT '',
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_inv public.supplier_invoices%ROWTYPE;
  v_balance NUMERIC;
  v_new_paid NUMERIC;
  v_new_status TEXT;
  v_payment_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  IF NOT private.jumpseller_has_role(p_org_id, ARRAY['admin','purchasing','inventory_manager']) THEN
    RAISE EXCEPTION 'No cuentas con permisos para registrar pagos de facturas.';
  END IF;

  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'El monto del pago debe ser mayor a cero.';
  END IF;

  SELECT * INTO v_inv
  FROM public.supplier_invoices
  WHERE id = p_invoice_id AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Factura no encontrada.';
  END IF;

  IF v_inv.payment_status = 'canceled' THEN
    RAISE EXCEPTION 'No se puede pagar una factura anulada.';
  END IF;

  IF v_inv.payment_status = 'paid' THEN
    RAISE EXCEPTION 'La factura % ya se encuentra pagada en su totalidad.', v_inv.invoice_number;
  END IF;

  v_balance := ROUND(v_inv.total_amount - v_inv.paid_amount, 2);
  IF p_amount > (v_balance + 0.01) THEN
    RAISE EXCEPTION 'El monto (%) supera el saldo pendiente de la factura (%).', p_amount, v_balance;
  END IF;

  INSERT INTO public.supplier_invoice_payments (
    organization_id, invoice_id, payment_date, amount,
    payment_method, reference_number, notes, recorded_by
  ) VALUES (
    p_org_id, p_invoice_id, COALESCE(p_payment_date, CURRENT_DATE), ROUND(p_amount, 2),
    CASE WHEN p_payment_method IN ('transferencia','efectivo','cheque','tarjeta','compensacion','otro') THEN p_payment_method ELSE 'transferencia' END,
    COALESCE(p_reference_number, ''),
    COALESCE(p_notes, ''),
    v_uid
  )
  RETURNING id INTO v_payment_id;

  v_new_paid := LEAST(v_inv.total_amount, ROUND(v_inv.paid_amount + p_amount, 2));
  IF v_new_paid >= (v_inv.total_amount - 0.01) THEN
    v_new_paid := v_inv.total_amount;
    v_new_status := 'paid';
  ELSE
    v_new_status := 'partial';
  END IF;

  UPDATE public.supplier_invoices
  SET paid_amount = v_new_paid,
      payment_status = v_new_status,
      updated_at = now()
  WHERE id = p_invoice_id;

  -- Si quedó pagada, resolver alerta de vencimiento
  IF v_new_status = 'paid' THEN
    UPDATE public.inventory_alerts
    SET status = 'resolved',
        resolved_by = v_uid,
        resolved_at = now(),
        updated_at = now()
    WHERE organization_id = p_org_id
      AND dedupe_key = 'invoice_due:' || p_invoice_id::TEXT
      AND status IN ('open', 'acknowledged');
  END IF;

  INSERT INTO public.inventory_audit_logs (
    organization_id, actor_id, action, entity_type, entity_id, after_data
  ) VALUES (
    p_org_id, v_uid, 'record_invoice_payment', 'supplier_invoice', p_invoice_id::TEXT,
    jsonb_build_object(
      'payment_id', v_payment_id,
      'invoice_number', v_inv.invoice_number,
      'amount', p_amount,
      'new_paid_amount', v_new_paid,
      'new_status', v_new_status,
      'payment_method', p_payment_method
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment_id,
    'paid_amount', v_new_paid,
    'balance_due', ROUND(v_inv.total_amount - v_new_paid, 2),
    'payment_status', v_new_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.jumpseller_record_invoice_payment(UUID, UUID, DATE, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.jumpseller_record_invoice_payment(UUID, UUID, DATE, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
