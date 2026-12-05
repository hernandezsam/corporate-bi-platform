-- Rollback reversible — JUMPSELLER Fase 3
DROP FUNCTION IF EXISTS public.jumpseller_set_lot_status(UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.jumpseller_record_inventory_operation(
  UUID, TEXT, UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, DATE, DATE, UUID, NUMERIC
);
DROP FUNCTION IF EXISTS public.jumpseller_refresh_lots_and_alerts(UUID);
DROP FUNCTION IF EXISTS public.compute_inventory_lot_status(NUMERIC, NUMERIC, NUMERIC, DATE, TEXT, INT);

DROP TABLE IF EXISTS public.inventory_alerts CASCADE;
DROP TABLE IF EXISTS public.inventory_adjustments CASCADE;
DROP TABLE IF EXISTS public.inventory_movements CASCADE;
DROP TABLE IF EXISTS public.inventory_lots CASCADE;

DROP FUNCTION IF EXISTS public.prevent_inventory_movement_mutation();
