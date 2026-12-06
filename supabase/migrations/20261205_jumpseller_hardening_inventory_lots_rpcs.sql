-- ==============================================================================
-- ENDURECIMIENTO DE LOTES E INVENTARIO (AUDITORÍA INTEGRAL)
-- 1. ON CONFLICT + recálculo de status en TODOS los INSERT INTO inventory_lots
--    (ingresos manuales, transferencias, recepciones OC y facturas)
-- 2. Cuadratura automática de inventory_lots durante conteos físicos (physical_count)
--    para mantener SUM(lotes) == inventory_balances.physical_qty siempre exacto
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
  v_has_lots BOOLEAN;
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

  INSERT INTO public.inventory_balances (organization_id, variant_id, location_id, published_qty)
  VALUES (p_org_id, p_variant_id, p_location_id, v_var.published_stock)
  ON CONFLICT (variant_id, location_id) DO NOTHING;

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
  -- CASO A: CONTEO FÍSICO (mantiene cuadratura con lotes)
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

    SELECT EXISTS (
      SELECT 1 FROM public.inventory_lots
      WHERE organization_id = p_org_id AND variant_id = p_variant_id AND location_id = p_location_id
    ) INTO v_has_lots;

    v_created_lot_id := p_lot_id;

    -- Ajustar lotes para mantener SUM(lotes) == physical_qty
    IF p_lot_id IS NOT NULL THEN
      SELECT * INTO v_lot
      FROM public.inventory_lots
      WHERE id = p_lot_id AND organization_id = p_org_id AND variant_id = p_variant_id AND location_id = p_location_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'El lote seleccionado para el conteo físico no existe en esta ubicación.';
      END IF;

      IF v_diff < 0 AND v_lot.available_qty < ABS(v_diff) THEN
        RAISE EXCEPTION 'El lote % solo tiene % uds disponibles para reducir en el conteo físico.',
          v_lot.lot_code, v_lot.available_qty;
      END IF;

      UPDATE public.inventory_lots
      SET available_qty = available_qty + v_diff,
          received_qty = CASE WHEN v_diff > 0 THEN received_qty + v_diff ELSE received_qty END,
          status = public.compute_inventory_lot_status(
            available_qty + v_diff, reserved_qty, blocked_qty, expiration_date, manual_status, v_max_alert_day
          ),
          updated_at = now()
      WHERE id = v_lot.id;
      v_created_lot_id := v_lot.id;

    ELSIF v_diff > 0 AND (v_var.track_lots OR v_has_lots) THEN
      -- Sobrante en conteo físico -> crear lote de ajuste para mantener cuadratura
      v_lot_code_resolved := COALESCE(
        NULLIF(TRIM(p_lot_code), ''),
        'AJUSTE-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4)
      );
      INSERT INTO public.inventory_lots (
        organization_id, variant_id, location_id, lot_code, received_date,
        expiration_date, received_qty, available_qty, reserved_qty, blocked_qty,
        unit_cost, supplier_name, purchase_document_ref, status, created_by, notes
      ) VALUES (
        p_org_id, p_variant_id, p_location_id, v_lot_code_resolved, CURRENT_DATE,
        p_expiration_date, v_diff, v_diff, 0, 0,
        COALESCE(p_unit_cost, v_var.cost), '', COALESCE(p_reference_document, ''),
        public.compute_inventory_lot_status(v_diff, 0, 0, p_expiration_date, NULL, v_max_alert_day),
        v_uid, COALESCE(NULLIF(p_reason, ''), 'Sobrante por conteo físico')
      )
      ON CONFLICT (organization_id, variant_id, location_id, lot_code)
      DO UPDATE SET
        received_qty = public.inventory_lots.received_qty + EXCLUDED.received_qty,
        available_qty = public.inventory_lots.available_qty + EXCLUDED.available_qty,
        status = public.compute_inventory_lot_status(
          public.inventory_lots.available_qty + EXCLUDED.available_qty,
          public.inventory_lots.reserved_qty,
          public.inventory_lots.blocked_qty,
          COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
          public.inventory_lots.manual_status,
          v_max_alert_day
        ),
        updated_at = now()
      RETURNING id INTO v_created_lot_id;

    ELSIF v_diff < 0 AND v_has_lots THEN
      -- Faltante en conteo físico -> descontar en orden FEFO de lotes disponibles
      v_remaining := ABS(v_diff);
      FOR v_lot IN
        SELECT * FROM public.inventory_lots
        WHERE organization_id = p_org_id
          AND variant_id = p_variant_id
          AND location_id = p_location_id
          AND available_qty > 0
          AND status IN ('available', 'expiring_soon')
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
        v_created_lot_id := v_lot.id;
        v_remaining := v_remaining - v_take;
      END LOOP;
    END IF;

    UPDATE public.inventory_balances
    SET physical_qty = p_counted_qty, updated_at = now()
    WHERE id = v_bal.id;

    INSERT INTO public.inventory_movements (
      organization_id, variant_id, location_id, lot_id, movement_type,
      quantity, signed_delta, previous_stock, new_stock, unit_cost,
      reason, reference_type, reference_document, notes, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, v_created_lot_id, 'physical_count',
      ABS(v_diff), v_diff, v_prev_stock, p_counted_qty, COALESCE(p_unit_cost, v_var.cost),
      COALESCE(NULLIF(p_reason, ''), 'Ajuste por inventario físico'),
      'physical_count', COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_uid
    )
    RETURNING id INTO v_mov_id;

    INSERT INTO public.inventory_adjustments (
      organization_id, variant_id, location_id, lot_id, adjustment_type,
      system_qty, counted_qty, difference_qty, reason, reference_document, notes, movement_id, created_by
    ) VALUES (
      p_org_id, p_variant_id, p_location_id, v_created_lot_id, 'physical_count',
      v_prev_stock, p_counted_qty, v_diff, COALESCE(NULLIF(p_reason, ''), 'Ajuste por inventario físico'),
      COALESCE(p_reference_document, ''), COALESCE(p_notes, ''), v_mov_id, v_uid
    );

    INSERT INTO public.inventory_audit_logs (
      organization_id, actor_id, action, entity_type, entity_id, before_data, after_data
    ) VALUES (
      p_org_id, v_uid, 'physical_count', 'inventory_balance', v_bal.id::TEXT,
      jsonb_build_object('physical_qty', v_prev_stock),
      jsonb_build_object('physical_qty', p_counted_qty, 'difference', v_diff, 'lot_id', v_created_lot_id)
    );

    RETURN jsonb_build_object('ok', true, 'difference', v_diff, 'new_stock', p_counted_qty, 'lot_id', v_created_lot_id, 'movement_ids', jsonb_build_array(v_mov_id));
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'La cantidad debe ser mayor a 0.';
  END IF;

  -- ==========================================================================
  -- CASO B: INGRESOS / DEVOLUCIONES / AJUSTES POSITIVOS (UPSERT seguro por lot_code)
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

      UPDATE public.inventory_balances
      SET physical_qty = v_new_stock, updated_at = now()
      WHERE id = v_bal.id;

    ELSIF v_var.track_lots OR COALESCE(TRIM(p_lot_code), '') <> '' OR p_expiration_date IS NOT NULL THEN
      v_lot_code_resolved := COALESCE(
        NULLIF(TRIM(p_lot_code), ''),
        'LOTE-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4)
      );

      IF p_expiration_date IS NOT NULL AND p_expiration_date < CURRENT_DATE THEN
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
        ON CONFLICT (organization_id, variant_id, location_id, lot_code)
        DO UPDATE SET
          received_qty = public.inventory_lots.received_qty + EXCLUDED.received_qty,
          blocked_qty = public.inventory_lots.blocked_qty + EXCLUDED.blocked_qty,
          expiration_date = COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
          manufactured_date = COALESCE(EXCLUDED.manufactured_date, public.inventory_lots.manufactured_date),
          unit_cost = COALESCE(EXCLUDED.unit_cost, public.inventory_lots.unit_cost),
          status = 'expired',
          updated_at = now()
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
        ON CONFLICT (organization_id, variant_id, location_id, lot_code)
        DO UPDATE SET
          received_qty = public.inventory_lots.received_qty + EXCLUDED.received_qty,
          available_qty = public.inventory_lots.available_qty + EXCLUDED.available_qty,
          expiration_date = COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
          manufactured_date = COALESCE(EXCLUDED.manufactured_date, public.inventory_lots.manufactured_date),
          unit_cost = COALESCE(EXCLUDED.unit_cost, public.inventory_lots.unit_cost),
          status = public.compute_inventory_lot_status(
            public.inventory_lots.available_qty + EXCLUDED.available_qty,
            public.inventory_lots.reserved_qty,
            public.inventory_lots.blocked_qty,
            COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
            public.inventory_lots.manual_status,
            v_max_alert_day
          ),
          updated_at = now()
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

    v_new_stock := GREATEST(0, v_prev_stock - p_quantity);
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

  IF v_bal.available_qty < p_quantity THEN
    RAISE EXCEPTION 'Stock disponible insuficiente (% disponibles, % solicitados).', v_bal.available_qty, p_quantity;
  END IF;

  IF p_lot_id IS NOT NULL THEN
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
      ON CONFLICT (organization_id, variant_id, location_id, lot_code)
      DO UPDATE SET
        received_qty = public.inventory_lots.received_qty + EXCLUDED.received_qty,
        available_qty = public.inventory_lots.available_qty + EXCLUDED.available_qty,
        status = public.compute_inventory_lot_status(
          public.inventory_lots.available_qty + EXCLUDED.available_qty,
          public.inventory_lots.reserved_qty,
          public.inventory_lots.blocked_qty,
          COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
          public.inventory_lots.manual_status,
          v_max_alert_day
        ),
        updated_at = now()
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
        ON CONFLICT (organization_id, variant_id, location_id, lot_code)
        DO UPDATE SET
          received_qty = public.inventory_lots.received_qty + EXCLUDED.received_qty,
          available_qty = public.inventory_lots.available_qty + EXCLUDED.available_qty,
          status = public.compute_inventory_lot_status(
            public.inventory_lots.available_qty + EXCLUDED.available_qty,
            public.inventory_lots.reserved_qty,
            public.inventory_lots.blocked_qty,
            COALESCE(EXCLUDED.expiration_date, public.inventory_lots.expiration_date),
            public.inventory_lots.manual_status,
            v_max_alert_day
          ),
          updated_at = now()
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
