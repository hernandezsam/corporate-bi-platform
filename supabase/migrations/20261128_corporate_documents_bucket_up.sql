-- ==============================================================================
-- STORAGE PRIVADO PARA DOCUMENTOS PDF CORPORATIVOS (UP)
-- ==============================================================================
-- Crea el bucket privado "corporate-documents" en Supabase Storage.
-- Acceso 100% controlado desde el servidor Next.js (subida solo ADMIN,
-- visualización/descarga solo usuarios con módulo asignado verificado por RLS).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corporate-documents',
  'corporate-documents',
  false,
  20971520,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = ARRAY['application/pdf'];
