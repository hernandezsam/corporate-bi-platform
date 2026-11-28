-- ==============================================================================
-- STORAGE PRIVADO PARA DOCUMENTOS PDF CORPORATIVOS (DOWN)
-- ==============================================================================
-- Nota: Supabase exige vaciar los objetos antes de eliminar el bucket.

DELETE FROM storage.objects WHERE bucket_id = 'corporate-documents';
DELETE FROM storage.buckets WHERE id = 'corporate-documents';
