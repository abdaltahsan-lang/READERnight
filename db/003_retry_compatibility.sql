-- The original preview's nr_retry may reference nr_pages(book,n).
-- A missing page cannot satisfy that FK. Replace only that relationship
-- with book ownership, preserving existing queued retry rows.

DO $migration$
DECLARE
 item record;
BEGIN
 FOR item IN
  SELECT conname
  FROM pg_constraint
  WHERE conrelid='nr_retry'::regclass
    AND contype='f'
    AND confrelid='nr_pages'::regclass
 LOOP
  EXECUTE format('ALTER TABLE nr_retry DROP CONSTRAINT %I',item.conname);
 END LOOP;

 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid='nr_retry'::regclass
    AND contype='f'
    AND confrelid='nr_books'::regclass
 ) THEN
  ALTER TABLE nr_retry
   ADD CONSTRAINT nr_retry_book_fk
   FOREIGN KEY(book) REFERENCES nr_books(id) ON DELETE CASCADE;
 END IF;
END
$migration$;

ALTER TABLE nr_marks
 ADD COLUMN IF NOT EXISTS created timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS nr_page_errors_book ON nr_page_errors(book);
CREATE INDEX IF NOT EXISTS nr_retry_book ON nr_retry(book);

-- Do not delete failed imports, page rows, bookmarks or storage objects.
-- Do not change existing identities, password hashes or book ownership.
-- Existing worker processes must be stopped before this migration.