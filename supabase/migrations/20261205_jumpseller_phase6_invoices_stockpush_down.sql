-- ==============================================================================
-- FASE 6: ROLLBACK (DOWN)
-- ==============================================================================
DROP FUNCTION IF EXISTS public.jumpseller_record_invoice_payment(UUID, UUID, DATE, NUMERIC, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.jumpseller_create_supplier_invoice(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, DATE, DATE, TEXT, NUMERIC, BOOLEAN, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, JSONB);
DROP TABLE IF EXISTS public.supplier_invoice_payments CASCADE;
DROP TABLE IF EXISTS public.supplier_invoice_items CASCADE;
DROP TABLE IF EXISTS public.supplier_invoices CASCADE;
