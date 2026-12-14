"""
Writes only explicitly created test users/books into a disposable preview stack.
Skipped unless NIGHTIEX_TEST_ALLOW_WRITES=1 is present.
No production database should be used for this suite.
"""
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker' if (ROOT / 'worker').exists() else ROOT))

import pymupdf
import psycopg
from psycopg.rows import dict_row
import main as worker
from documents import Source as ActualSource

ENABLED = os.getenv('NIGHTIEX_TEST_ALLOW_WRITES') == '1'

@unittest.skipUnless(ENABLED, 'Set NIGHTIEX_TEST_ALLOW_WRITES=1 for a disposable preview database.')
class ImportIntegrationTests(unittest.TestCase):
 def setUp(self):
  self.c = psycopg.connect(
   os.environ['WORKER_DATABASE_URL'],
   autocommit=True,
   row_factory=dict_row,
   prepare_threshold=None
  )
  self.user = uuid.uuid4()
  self.books = []
  self.c.execute(
   'insert into nr_users(id,login,pass) values(%s,%s,%s)',
   (self.user, 'nrtest.' + uuid.uuid4().hex, 'test-only-not-a-login-hash')
  )

 def tearDown(self):
  try:
   for book_id in self.books:
    self.c.execute("update nr_books set state='deleting',gc=true where id=%s", (book_id,))
    book = worker.one(self.c, 'select * from nr_books where id=%s', (book_id,))
    if book:
     worker.cleanup(self.c, book)
    self.c.execute(
     'select pg_advisory_unlock(hashtextextended(%s,71))',
     (str(book_id),)
    )
   self.c.execute('delete from nr_users where id=%s', (self.user,))
  finally:
   self.c.close()

 def make_book(self, pages=3):
  pdf = pymupdf.open()
  for n in range(1, pages + 1):
   page = pdf.new_page()
   page.insert_text((70, 90), f'Nightiex integration source page {n}.')
  raw = pdf.tobytes()
  pdf.close()
  book_id = uuid.uuid4()
  with self.c.transaction():
   self.c.execute("""
    insert into nr_books(id,owner,title,fmt,treatment,lang,input_bytes,state,kind)
    values(%s,%s,'Integration fixture','pdf','text','eng',%s,'queued','book')
   """, (book_id, self.user, len(raw)))
   # Prevent a separately running worker from claiming this test book.
   self.c.execute(
    'select pg_advisory_lock(hashtextextended(%s,71))',
    (str(book_id),)
   )
  self.books.append(book_id)
  worker.store().put_object(
   Bucket=worker.BUCKET,
   Key=worker.temporary_key(book_id),
   Body=raw,
   ContentType='application/pdf'
  )
  return book_id, raw

 def fresh(self, book_id):
  return worker.one(self.c, 'select * from nr_books where id=%s', (book_id,))

 def make_partial(self):
  book_id, raw = self.make_book()
  class FailSecondPage(ActualSource):
   def page(self, n):
    if n == 2:
     raise ValueError('Intentional test failure on page two.')
    return super().page(n)
  with patch.object(worker, 'Source', FailSecondPage):
   worker.process(self.c, self.fresh(book_id))
  return book_id, raw

 def test_failed_middle_page_keeps_later_and_earlier_pages(self):
  book_id, _ = self.make_partial()
  book = self.fresh(book_id)
  rows = worker.many(self.c, 'select n,art from nr_pages where book=%s order by n', (book_id,))
  self.assertEqual([r['n'] for r in rows], [1, 3])
  self.assertEqual(book['done'], 2)
  self.assertEqual(book['total'], 3)
  self.assertEqual(book['state'], 'ready')

  before = [(r['n'], r['art']) for r in rows]
  worker.cleanup(self.c, book)
  after = worker.many(self.c, 'select n,art from nr_pages where book=%s order by n', (book_id,))
  self.assertEqual(before, [(r['n'], r['art']) for r in after])
  self.assertTrue(worker.source_exists(book_id))

 def test_retry_decodes_only_missing_page(self):
  book_id, _ = self.make_partial()
  before = worker.many(self.c, 'select n,art,body from nr_pages where book=%s order by n', (book_id,))
  visited = []

  class RecordPages(ActualSource):
   def page(self, n):
    visited.append(n)
    return super().page(n)

  self.c.execute(
   "insert into nr_retry(book,n,lang) values(%s,2,'eng')",
   (book_id,)
  )
  request = worker.one(self.c, 'select * from nr_retry where book=%s and n=2', (book_id,))
  with patch.object(worker, 'Source', RecordPages):
   worker.retry_page(self.c, self.fresh(book_id), request)

  self.assertEqual(visited, [2])
  after = worker.many(
   self.c, 'select n,art,body from nr_pages where book=%s and n in (1,3) order by n',
   (book_id,)
  )
  self.assertEqual(before, after)
  self.assertEqual(self.fresh(book_id)['done'], 3)
  self.assertEqual(
   worker.one(self.c, 'select count(*) as n from nr_page_errors where book=%s', (book_id,))['n'],
   0
  )
  worker.cleanup(self.c, self.fresh(book_id))
  self.assertFalse(worker.source_exists(book_id))

 def test_wrong_replacement_source_never_changes_committed_pages(self):
  book_id, raw = self.make_partial()
  before = worker.many(self.c, 'select n,art,body from nr_pages where book=%s order by n', (book_id,))
  altered = bytearray(raw)
  altered[len(altered) // 2] ^= 1
  worker.store().put_object(
   Bucket=worker.BUCKET,
   Key=worker.temporary_key(book_id),
   Body=bytes(altered)
  )
  self.c.execute("insert into nr_retry(book,n,lang) values(%s,2,'eng')", (book_id,))
  request = worker.one(self.c, 'select * from nr_retry where book=%s and n=2', (book_id,))
  worker.retry_page(self.c, self.fresh(book_id), request)

  after = worker.many(self.c, 'select n,art,body from nr_pages where book=%s order by n', (book_id,))
  self.assertEqual(before, after)
  error = worker.one(self.c, 'select message from nr_page_errors where book=%s and n=2', (book_id,))
  self.assertIn('SHA-256', error['message'])
  self.assertEqual(self.fresh(book_id)['done'], 2)

 def test_failed_reanalysis_keeps_existing_content(self):
  book_id, _ = self.make_book(1)
  worker.process(self.c, self.fresh(book_id))
  before = worker.one(
   self.c, 'select art,body,blocks,panels from nr_pages where book=%s and n=1',
   (book_id,)
  )
  self.c.execute("insert into nr_retry(book,n,lang) values(%s,1,'eng')", (book_id,))
  request = worker.one(self.c, 'select * from nr_retry where book=%s and n=1', (book_id,))
  with patch.object(worker, 'analyze', side_effect=RuntimeError('Forced reanalysis failure')):
   worker.retry_page(self.c, self.fresh(book_id), request)
  after = worker.one(
   self.c, 'select art,body,blocks,panels from nr_pages where book=%s and n=1',
   (book_id,)
  )
  self.assertEqual(before, after)
  self.assertEqual(self.fresh(book_id)['state'], 'ready')

 def test_explicit_deletion_removes_rows_and_storage(self):
  book_id, _ = self.make_book(1)
  worker.process(self.c, self.fresh(book_id))
  self.c.execute("update nr_books set state='deleting',gc=true where id=%s", (book_id,))
  worker.cleanup(self.c, self.fresh(book_id))
  self.assertIsNone(self.fresh(book_id))
  result = worker.store().list_objects_v2(
   Bucket=worker.BUCKET,
   Prefix=f'books/{book_id}/'
  )
  self.assertEqual(result.get('KeyCount', 0), 0)
  self.assertFalse(worker.source_exists(book_id))

if __name__ == '__main__':
 unittest.main()