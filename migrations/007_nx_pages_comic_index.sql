-- Additive only. Safe on both text and comic books; helps comic page lookups.
CREATE INDEX IF NOT EXISTS nx_pages_book_page_idx
  ON nx_pages (book_id, page_no);
