-- Additive only. Extracted text lines (books) or image metadata (comics) live here.
CREATE TABLE IF NOT EXISTS nx_pages (
  book_id  UUID NOT NULL REFERENCES nx_books(id) ON DELETE CASCADE,
  page_no  INTEGER NOT NULL CHECK (page_no >= 1),
  data     JSONB NOT NULL,
  PRIMARY KEY (book_id, page_no)
);
