-- Additive only. Compressed images: comic pages and figures extracted from text pages.
-- PDF bytes are never stored here or anywhere else.
CREATE TABLE IF NOT EXISTS nx_assets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    UUID NOT NULL REFERENCES nx_books(id) ON DELETE CASCADE,
  page_no    INTEGER NOT NULL CHECK (page_no >= 1),
  mime       TEXT NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg')),
  bytes      BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
