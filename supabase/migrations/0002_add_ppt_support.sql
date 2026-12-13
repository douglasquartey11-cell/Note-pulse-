-- ============================================================================
-- Migration 0002: Allow PowerPoint (.ppt, .pptx) uploads in `lecture-pdfs`
-- ============================================================================

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream'
]
WHERE id = 'lecture-pdfs';
