-- ==============================================================================
-- FIX: ÍNDICE ÚNICO PARA UPSERT DE LOTES EN RECEPCIONES DE OC Y FACTURAS
-- Corrige: "there is no unique or exclusion constraint matching the ON CONFLICT specification"
-- ==============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_lots_org_var_loc_code
  ON public.inventory_lots(organization_id, variant_id, location_id, lot_code);
