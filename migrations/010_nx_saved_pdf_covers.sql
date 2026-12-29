-- Small first-page thumbnails for original PDFs. Original PDF bytes stay unchanged.
ALTER TABLE nx_saved_pdfs
  ADD COLUMN IF NOT EXISTS cover_bytes BYTEA,
  ADD COLUMN IF NOT EXISTS cover_mime TEXT,
  ADD COLUMN IF NOT EXISTS cover_width INTEGER,
  ADD COLUMN IF NOT EXISTS cover_height INTEGER;
