-- ==============================================================================
-- FINDEX CRM — ROLLBACK BUCKET PRIVADO DE ADJUNTOS (DOWN)
-- ==============================================================================

DELETE FROM storage.objects WHERE bucket_id = 'crm-attachments';
DELETE FROM storage.buckets WHERE id = 'crm-attachments';
