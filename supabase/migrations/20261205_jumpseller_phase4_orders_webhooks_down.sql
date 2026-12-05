-- Rollback reversible — JUMPSELLER Fase 4
DROP FUNCTION IF EXISTS public.jumpseller_cancel_or_restock_order(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.jumpseller_dispatch_order(UUID, UUID);
DROP FUNCTION IF EXISTS public.jumpseller_allocate_order_fefo(UUID, UUID, UUID);

DROP TABLE IF EXISTS public.jumpseller_webhook_events CASCADE;
DROP TABLE IF EXISTS public.sales_order_lot_allocations CASCADE;
DROP TABLE IF EXISTS public.inventory_reservations CASCADE;
DROP TABLE IF EXISTS public.sales_order_items CASCADE;
DROP TABLE IF EXISTS public.sales_orders CASCADE;
