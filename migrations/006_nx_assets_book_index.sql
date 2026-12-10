-- Additive only. Assets are read one page at a time.
CREATE INDEX IF NOT EXISTS nx_assets_book_page_idx
  ON nx_assets (book_id, page_no);
