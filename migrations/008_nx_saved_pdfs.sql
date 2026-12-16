-- Original PDFs are stored byte-for-byte in bounded chunks.
-- This is separate from nx_assets, which remains image-only.
CREATE TABLE IF NOT EXISTS nx_saved_pdfs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  filename     TEXT NOT NULL,
  size_bytes   BIGINT NOT NULL CHECK (size_bytes > 0),
  chunk_count  INTEGER NOT NULL CHECK (chunk_count > 0),
  is_complete  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nx_saved_pdfs_user_recent
  ON nx_saved_pdfs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS nx_saved_pdf_chunks (
  pdf_id    UUID NOT NULL REFERENCES nx_saved_pdfs(id) ON DELETE CASCADE,
  chunk_no  INTEGER NOT NULL CHECK (chunk_no >= 0),
  bytes     BYTEA NOT NULL,
  PRIMARY KEY (pdf_id, chunk_no)
);
