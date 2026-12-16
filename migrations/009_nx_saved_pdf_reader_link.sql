-- Link each unchanged original PDF to its reusable in-app reader copy.
ALTER TABLE public.nx_saved_pdfs
  ADD COLUMN IF NOT EXISTS reader_book_id UUID
  REFERENCES public.nx_books(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS nx_saved_pdfs_reader_book
  ON public.nx_saved_pdfs (reader_book_id)
  WHERE reader_book_id IS NOT NULL;
