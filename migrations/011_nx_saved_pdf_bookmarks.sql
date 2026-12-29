-- Persistent page bookmarks for byte-for-byte original PDFs.
ALTER TABLE nx_saved_pdfs
  ADD COLUMN IF NOT EXISTS bookmarks JSONB NOT NULL DEFAULT '[]'::jsonb;
