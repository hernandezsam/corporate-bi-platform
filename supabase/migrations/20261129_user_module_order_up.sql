-- ==============================================================================
-- ORDEN PERSONALIZADO DE MÓDULOS POR USUARIO EN INTRANET (UP)
-- ==============================================================================
-- 100% aditivo. Permite a usuarios USER/ORG_ADMIN guardar su orden personal
-- mediante drag & drop, mientras ADMIN actualiza el orden global en modules.sort_order.

CREATE TABLE IF NOT EXISTS public.user_module_order (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  module_id UUID NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, module_id)
);

CREATE INDEX IF NOT EXISTS idx_user_module_order_module_id
  ON public.user_module_order(module_id);

ALTER TABLE public.user_module_order ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_module_order_select_own ON public.user_module_order
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.is_active_user());

CREATE POLICY user_module_order_insert_own ON public.user_module_order
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_active_user());

CREATE POLICY user_module_order_update_own ON public.user_module_order
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.is_active_user())
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_active_user());

CREATE POLICY user_module_order_delete_own ON public.user_module_order
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.is_active_user());
