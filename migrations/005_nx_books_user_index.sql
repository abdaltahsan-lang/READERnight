-- Additive only. Library list is ordered by user and last update.
CREATE INDEX IF NOT EXISTS nx_books_user_updated_idx
  ON nx_books (user_id, updated_at DESC);
