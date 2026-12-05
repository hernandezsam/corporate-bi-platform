-- ==============================================================================
-- FASE 5: ROLLBACK (DOWN)
-- ==============================================================================
DROP FUNCTION IF EXISTS public.jumpseller_receive_purchase_order(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, JSONB);
DROP TABLE IF EXISTS public.purchase_receipt_items CASCADE;
DROP TABLE IF EXISTS public.purchase_receipts CASCADE;
DROP TABLE IF EXISTS public.purchase_order_items CASCADE;
DROP TABLE IF EXISTS public.purchase_orders CASCADE;
DROP TABLE IF EXISTS public.suppliers CASCADE;
