import contextlib
import hashlib
import logging
import os
import tempfile
import time

import boto3
import psycopg
from botocore.config import Config
from botocore.exceptions import ClientError
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb as J

from analysis import analyze, image_from, png
from documents import Source, remaining_pages

logging.basicConfig(
 level=logging.INFO,
 format='%(asctime)s %(levelname)s %(message)s'
)

BUCKET = os.getenv('S3_BUCKET')
CAP = 96 * 1024 * 1024
LIBRARY_CAP = 1024 * 1024 * 1024
STORE = None

class ImportCancelled(Exception):
 pass

class SourceUnavailable(ValueError):
 pass

class SourceMismatch(ValueError):
 pass

def store():
 global STORE
 if STORE is None:
  STORE = boto3.client(
   's3',
   region_name=os.getenv('AWS_REGION') or 'us-east-1',
   endpoint_url=os.getenv('S3_ENDPOINT') or None,
   config=Config(
    signature_version='s3v4',
    connect_timeout=10,
    read_timeout=90,
    retries={'max_attempts': 3, 'mode': 'standard'},
    s3={'addressing_style': 'path' if os.getenv('S3_PATH_STYLE') == '1' else 'auto'}
   )
  )
 return STORE

def one(c, query, args=()):
 return c.execute(query, args).fetchone()

def many(c, query, args=()):
 return c.execute(query, args).fetchall()

def object_key(book, name):
 return f'books/{book}/{name}'

def temporary_key(book):
 return f'tmp/{book}'

def source_exists(book):
 try:
  store().head_object(Bucket=BUCKET, Key=temporary_key(book))
  return True
 except ClientError as e:
  if e.response.get('ResponseMetadata', {}).get('HTTPStatusCode') == 404:
   return False
  raise

def brief_error(exc):
 if isinstance(exc, (ValueError, SourceUnavailable, SourceMismatch)):
  return str(exc).replace('\x00', '')[:220]
 return f'Page processing failed ({type(exc).__name__}). Successful pages remain available.'

def put_asset(book, raw, ext, assets):
 if ext not in ('jpg', 'png', 'webp'):
  raise ValueError('Unsupported derived image format.')
 name = hashlib.sha256(raw).hexdigest() + '.' + ext
 if name not in assets:
  store().put_object(
   Bucket=BUCKET,
   Key=object_key(book, name),
   Body=raw,
   ContentType={'jpg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}[ext],
   CacheControl='private, max-age=300'
  )
  assets[name] = len(raw)
 return name

def record_error(c, book, n, message):
 message = str(message).replace('\x00', '')[:220]
 c.execute(
  """
  insert into nr_page_errors(book,n,message,attempts,updated)
  values(%s,%s,%s,1,now())
  on conflict(book,n) do update
  set message=excluded.message,
      attempts=nr_page_errors.attempts+1,
      updated=now()
  """,
  (book, n, message)
 )

def download_source(c, book, path):
 try:
  obj = store().get_object(Bucket=BUCKET, Key=temporary_key(book['id']))
 except ClientError as e:
  if e.response.get('ResponseMetadata', {}).get('HTTPStatusCode') == 404:
   raise SourceUnavailable(
    'The original temporary source is unavailable. Select the identical original file to resume.'
   ) from e
  raise

 total = 0
 sha = hashlib.sha256()
 with contextlib.closing(obj['Body']) as stream, open(path, 'wb') as output:
  while True:
   part = stream.read(1024 * 1024)
   if not part:
    break
   total += len(part)
   if total > CAP:
    raise ValueError('Source exceeds 96 MiB.')
   sha.update(part)
   output.write(part)

 if total != int(book['input_bytes']):
  raise SourceMismatch('The source length differs from the original upload. Successful pages were not changed.')
 digest = sha.hexdigest()
 if book.get('digest') and digest != book['digest']:
  raise SourceMismatch('This is not the original file. Its SHA-256 differs; successful pages were not changed.')

 if not book.get('digest'):
  try:
   c.execute(
    'update nr_books set digest=%s,updated=now() where id=%s and state!=%s',
    (digest, book['id'], 'deleting')
   )
  except psycopg.errors.UniqueViolation as e:
   raise ValueError('This source is already associated with another item in your library. Retry that item instead.') from e
  book['digest'] = digest

 return digest

@contextlib.contextmanager
def source_for(c, book):
 with tempfile.TemporaryDirectory(prefix='nightiex-') as directory:
  path = os.path.join(directory, 'source')
  download_source(c, book, path)
  with contextlib.closing(Source(path, book['fmt'])) as source:
   if book['total'] and source.total != book['total']:
    raise SourceMismatch('Source page count changed. Existing pages were not modified.')
   c.execute('delete from nr_page_errors where book=%s and n=0', (book['id'],))
   yield source

def merge_missing_ocr(embedded, words):
 """
 Keep embedded text intact. Add OCR tokens located outside its original boxes.
 This supports pages containing both selectable text and scanned text regions.
 """
 if not embedded or not words:
  return embedded
 boxes = [b['box'] for b in embedded if b.get('box')]
 if not boxes:
  return embedded

 extra = []
 for word in words:
  x, y, X, Y = word['box']
  cx, cy = (x + X) / 2, (y + Y) / 2
  if any(a <= cx <= A and b <= cy <= B for a, b, A, B in boxes):
   continue
  extra.append(word)

 lines = []
 for word in sorted(extra, key=lambda w: (w['box'][1], w['box'][0])):
  x, y, X, Y = word['box']
  center = (y + Y) / 2
  for line in lines[-8:]:
   if abs(center - line['center']) <= max(4, (Y - y) * 0.55):
    line['words'].append(word)
    break
  else:
   lines.append({'center': center, 'words': [word]})

 result = list(embedded)
 for line in lines:
  tokens = sorted(line['words'], key=lambda w: w['box'][0])
  if not tokens:
   continue
  result.append({
   't': ' '.join(w['t'] for w in tokens),
   'role': 'p',
   'ocr': True,
   'box': [
    min(w['box'][0] for w in tokens),
    min(w['box'][1] for w in tokens),
    max(w['box'][2] for w in tokens),
    max(w['box'][3] for w in tokens)
   ]
  })
 return sorted(result, key=lambda b: (
  b.get('box', [0, 0])[1],
  b.get('box', [0, 0])[0]
 ))

def analysis_failed(warning):
 return 'did not finish' in warning or 'detection failed' in warning

def write_page(c, book, n, image, raw, ext, embedded, figures, force=False, lang=None):
 book_id = book['id']
 old = one(c, 'select * from nr_pages where book=%s and n=%s', (book_id, n))
 mode = book['treatment'] if book['fmt'] == 'pdf' else 'comic'
 page_area = max(1, image.width * image.height)
 mixed = bool(embedded) and any(
  f.get('kind') == 'image'
  and (f['box'][2] - f['box'][0]) * (f['box'][3] - f['box'][1]) > page_area * 0.08
  for f in figures
 )
 blocks, words, panels, warning, looks_comic = analyze(
  image, embedded, mode, lang or book['lang'], force=force or mixed
 )

 if old and analysis_failed(warning):
  # A failed reanalysis cannot replace a previously committed text/panel result.
  with c.transaction():
   record_error(c, book_id, n, warning)
   c.execute(
    'update nr_pages set warning=%s where book=%s and n=%s',
    ('Reanalysis failed; previous committed content retained. ' + warning, book_id, n)
   )
  return False

 if mixed and words:
  blocks = merge_missing_ocr(embedded, words)

 assets = {}
 full_art = put_asset(book_id, raw, ext, assets)

 for panel in panels:
  x, y, X, Y = panel['box']
  if X <= x or Y <= y:
   raise ValueError('Detected panel dimensions are invalid.')
  crop = image.crop((x, y, X, Y))
  try:
   panel['art'] = put_asset(book_id, png(crop), 'png', assets)
  finally:
   crop.close()

 stored_figures = []
 for figure in figures:
  if 'raw' in figure:
   name = put_asset(book_id, figure['raw'], figure.get('ext', 'png'), assets)
   stored_figures.append({
    'art': name,
    'kind': figure.get('kind', 'image'),
    'box': figure['box'],
    'w': figure['w'],
    'h': figure['h']
   })
  elif figure.get('art'):
   # Reanalysis from an existing facsimile retains its original figure assets.
   stored_figures.append(figure)

 cover = None
 if n == 1:
  thumb = image.copy()
  try:
   thumb.thumbnail((300, 440))
   cover = put_asset(book_id, png(thumb), 'png', assets)
  finally:
   thumb.close()

 body = '\n\n'.join(str(b.get('t', '')).replace('\x00', '') for b in blocks)
 transcript = ' '.join(w['t'] for w in words).replace('\x00', '')
 if transcript and transcript not in body:
  body += '\n\n' + transcript
 if len(body) > 800000:
  raise ValueError('Extracted content exceeds the per-page limit.')

 kind = 'embedded' if embedded else 'ocr'
 if mixed and words:
  kind = 'mixed'

 with c.transaction():
  current = one(c, 'select state from nr_books where id=%s for update', (book_id,))
  if not current or current['state'] == 'deleting':
   raise ImportCancelled()

  # Serialise asset accounting for this owner across concurrent worker jobs.
  one(c, 'select id from nr_users where id=%s for update', (book['owner'],))
  for name, size in assets.items():
   c.execute(
    'insert into nr_assets(book,name,bytes) values(%s,%s,%s) on conflict do nothing',
    (book_id, name, size)
   )
  usage = one(c, """
   select coalesce(sum(a.bytes),0) as bytes
   from nr_assets a join nr_books b on b.id=a.book
   where b.owner=%s
  """, (book['owner'],))['bytes']
  if usage > LIBRARY_CAP:
   raise ValueError('The private library image limit of 1 GiB was reached. Existing pages were retained.')

  c.execute("""
   insert into nr_pages(book,n,w,h,art,kind,body,blocks,panels,words,figures,warning)
   values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
   on conflict(book,n) do update set
    w=excluded.w,h=excluded.h,art=excluded.art,kind=excluded.kind,
    body=excluded.body,blocks=excluded.blocks,panels=excluded.panels,
    words=excluded.words,figures=excluded.figures,warning=excluded.warning
  """, (
   book_id, n, image.width, image.height, full_art, kind, body,
   J(blocks), J(panels), J(words), J(stored_figures), warning
  ))

  if analysis_failed(warning):
   record_error(c, book_id, n, warning)
  else:
   c.execute('delete from nr_page_errors where book=%s and n=%s', (book_id, n))

  c.execute("""
   update nr_books set
    done=(select count(*)::int from nr_pages where book=%s),
    cover=coalesce(%s,cover),
    kind=case when %s then 'comic' else kind end,
    updated=now()
   where id=%s
  """, (
   book_id, cover,
   looks_comic and book['treatment'] != 'text',
   book_id
  ))
 return not analysis_failed(warning)

def update_outline(c, book):
 existing = one(c, 'select toc from nr_books where id=%s', (book,))
 if not existing or existing['toc']:
  return
 rows = many(c, """
  select p.n,block->>'t' as title
  from nr_pages p
  cross join lateral jsonb_array_elements(p.blocks) block
  where p.book=%s and block->>'role'='h'
  order by p.n
  limit 1500
 """, (book,))
 seen = set()
 toc = []
 for row in rows:
  title = str(row['title'] or '').strip()
  if title and title not in seen:
   toc.append({'title': title, 'n': row['n'], 'level': 1})
   seen.add(title)
  if len(toc) >= 1000:
   break
 c.execute('update nr_books set toc=%s where id=%s', (J(toc), book))

def finalize(c, book):
 """
 done is the count of committed pages, not the largest page number attempted.
 A partial book with at least one committed page remains readable.
 """
 with c.transaction():
  row = one(c, 'select state,total from nr_books where id=%s for update', (book,))
  if not row or row['state'] == 'deleting':
   return
  count = one(c, 'select count(*)::int as count from nr_pages where book=%s', (book,))['count']
  errors = one(c, 'select count(*)::int as count from nr_page_errors where book=%s', (book,))['count']
  missing = max(0, row['total'] - count)
  state = 'ready' if count else 'failed'
  if missing or errors:
   message = (
    f'{count}/{row["total"]} pages committed. '
    f'{missing} missing; {errors} repair notices. '
    'Retry preserves committed pages.'
   )
  else:
   message = ''
  c.execute("""
   update nr_books set state=%s,done=%s,message=%s,gc=true,updated=now()
   where id=%s and state!='deleting'
  """, (state, count, message, book))

def process(c, book):
 book = dict(book)
 if book['attempts'] >= 5:
  record_error(c, book['id'], 0, 'Automatic restart limit reached. Use Retry missing pages to resume.')
  finalize(c, book['id'])
  return

 changed = c.execute("""
  update nr_books set state='processing',attempts=attempts+1,updated=now()
  where id=%s and state in ('queued','processing') returning id
 """, (book['id'],)).fetchone()
 if not changed:
  return

 try:
  with source_for(c, book) as source:
   c.execute("""
    update nr_books set total=%s,toc=%s,
     title=coalesce(nullif(%s,''),title),author=%s,updated=now()
    where id=%s and state!='deleting'
   """, (source.total, J(source.toc), source.title, source.author, book['id']))
   book['total'] = source.total
   committed = {
    row['n'] for row in many(c, 'select n from nr_pages where book=%s', (book['id'],))
   }

   for n in remaining_pages(source.total, committed):
    state = one(c, 'select state from nr_books where id=%s', (book['id'],))
    if not state or state['state'] == 'deleting':
     raise ImportCancelled()
    image = None
    try:
     image, raw, ext, blocks, figures = source.page(n)
     write_page(c, book, n, image, raw, ext, blocks, figures)
    except ImportCancelled:
     raise
    except Exception as exc:
     logging.warning('Book %s page %s failed: %s', book['id'], n, type(exc).__name__)
     record_error(c, book['id'], n, brief_error(exc))
    finally:
     if image is not None:
      image.close()
   update_outline(c, book['id'])
 except ImportCancelled:
  return
 except Exception as exc:
  logging.warning('Book %s source failed: %s', book['id'], type(exc).__name__)
  record_error(c, book['id'], 0, brief_error(exc))
 finally:
  finalize(c, book['id'])

def read_asset(book, name):
 obj = store().get_object(Bucket=BUCKET, Key=object_key(book, name))
 with contextlib.closing(obj['Body']) as stream:
  raw = stream.read(CAP + 1)
 if len(raw) > CAP:
  raise ValueError('Stored page exceeds the supported recovery limit.')
 return raw

def retry_page(c, book, request):
 """
 Existing-page analysis uses the retained full-page artwork.
 Missing-page repair validates the original source hash before decoding anything.
 """
 n = request['n']
 image = None
 old = one(c, 'select * from nr_pages where book=%s and n=%s', (book['id'], n))
 try:
  state = one(c, 'select state from nr_books where id=%s', (book['id'],))
  if not state or state['state'] == 'deleting':
   raise ImportCancelled()

  if old:
   try:
    raw = read_asset(book['id'], old['art'])
   except ClientError as exc:
    if exc.response.get('ResponseMetadata', {}).get('HTTPStatusCode') != 404:
     raise
    raw = None

   if raw is not None:
    image, ext = image_from(raw)
    embedded = old['blocks'] if old['kind'] in ('embedded', 'mixed') else []
    write_page(
     c, book, n, image, raw, ext, embedded, old['figures'],
     force=True, lang=request['lang']
    )
   else:
    with source_for(c, dict(book)) as source:
     image, raw, ext, blocks, figures = source.page(n)
     write_page(
      c, book, n, image, raw, ext, blocks, figures,
      force=True, lang=request['lang']
     )
  else:
   with source_for(c, dict(book)) as source:
    image, raw, ext, blocks, figures = source.page(n)
    write_page(
     c, book, n, image, raw, ext, blocks, figures,
     force=False, lang=request['lang']
    )

  update_outline(c, book['id'])
 except ImportCancelled:
  return
 except Exception as exc:
  logging.warning('Book %s retry page %s failed: %s', book['id'], n, type(exc).__name__)
  with c.transaction():
   record_error(c, book['id'], n, brief_error(exc))
   if old:
    c.execute(
     'update nr_pages set warning=%s where book=%s and n=%s',
     ('Reanalysis failed. Previous committed page retained.', book['id'], n)
    )
 finally:
  if image is not None:
   image.close()
  # A process crash before this point leaves the queued request recoverable.
  # A completed failed attempt leaves a persistent repair notice, not a hot loop.
  c.execute(
   'delete from nr_retry where book=%s and n=%s and lang=%s',
   (book['id'], n, request['lang'])
  )
  finalize(c, book['id'])

def delete_keys(keys):
 if not keys:
  return
 for start in range(0, len(keys), 1000):
  result = store().delete_objects(
   Bucket=BUCKET,
   Delete={'Objects': [{'Key': key} for key in keys[start:start + 1000]], 'Quiet': True}
  )
  if result.get('Errors'):
   raise RuntimeError('Object cleanup failed and will be retried.')

def live_asset_names(c, book):
 row = one(c, 'select cover from nr_books where id=%s', (book,))
 keep = set()
 if row and row['cover']:
  keep.add(row['cover'])
 for page in many(c, 'select art,panels,figures from nr_pages where book=%s', (book,)):
  keep.add(page['art'])
  keep.update(p['art'] for p in page['panels'] if p.get('art'))
  keep.update(f['art'] for f in page['figures'] if f.get('art'))
 return keep

def cleanup(c, book):
 """
 Failed/partial imports preserve every committed row and its referenced objects.
 Only an explicit deleting state permits removal of the whole book.
 Temporary sources are removed only after complete, error-free processing.
 """
 current = one(c, 'select * from nr_books where id=%s', (book['id'],))
 if not current:
  return
 deleting = current['state'] == 'deleting'
 keep = set() if deleting else live_asset_names(c, current['id'])
 prefix = f'books/{current["id"]}/'

 for batch in store().get_paginator('list_objects_v2').paginate(Bucket=BUCKET, Prefix=prefix):
  delete_keys([
   obj['Key'] for obj in batch.get('Contents', [])
   if obj['Key'][len(prefix):] not in keep
  ])

 counts = one(c, """
  select
   (select count(*) from nr_pages where book=%s) as committed,
   (select count(*) from nr_page_errors where book=%s) as errors,
   (select count(*) from nr_retry where book=%s) as retries
 """, (current['id'], current['id'], current['id']))
 complete = (
  current['state'] == 'ready'
  and current['total'] > 0
  and counts['committed'] == current['total']
  and counts['errors'] == 0
  and counts['retries'] == 0
 )

 if deleting or complete:
  # Do not swallow failures: leave gc enabled so the worker retries cleanup.
  store().delete_object(Bucket=BUCKET, Key=temporary_key(current['id']))

 with c.transaction():
  fresh = one(c, 'select state from nr_books where id=%s for update', (current['id'],))
  if not fresh:
   return
  if fresh['state'] != current['state']:
   c.execute('update nr_books set gc=true where id=%s', (current['id'],))
   return
  if deleting:
   c.execute('delete from nr_books where id=%s', (current['id'],))
  else:
   if keep:
    c.execute(
     'delete from nr_assets where book=%s and not(name=any(%s))',
     (current['id'], list(keep))
    )
   else:
    c.execute('delete from nr_assets where book=%s', (current['id'],))
   c.execute('update nr_books set gc=false,updated=now() where id=%s', (current['id'],))

def tick(c):
 c.execute("""
  update nr_books set state='deleting',gc=true,updated=now()
  where state='upload' and created<now()-interval '30 minutes'
 """)
 jobs = many(c, """
  select b.id
  from nr_books b
  where b.state in ('queued','processing')
   or exists(select 1 from nr_retry r where r.book=b.id)
   or ((b.gc or b.state='deleting') and b.updated<now()-interval '15 seconds')
  order by (b.state='deleting') desc,b.created
  limit 48
 """)

 for job in jobs:
  key = str(job['id'])
  locked = one(
   c,
   'select pg_try_advisory_lock(hashtextextended(%s,71)) as ok',
   (key,)
  )['ok']
  if not locked:
   continue
  try:
   book = one(c, 'select * from nr_books where id=%s', (job['id'],))
   if not book:
    continue
   if book['state'] == 'deleting':
    cleanup(c, book)
   elif book['state'] in ('queued', 'processing'):
    process(c, book)
   else:
    request = one(c, 'select * from nr_retry where book=%s order by n limit 1', (book['id'],))
    if request:
     retry_page(c, book, request)
    elif book['gc']:
     cleanup(c, book)
   return True
  except Exception as exc:
   logging.error('Book %s job failed: %s', job['id'], type(exc).__name__)
   c.execute('update nr_books set updated=now() where id=%s', (job['id'],))
   return False
  finally:
   c.execute('select pg_advisory_unlock(hashtextextended(%s,71))', (key,))
 return False

def loop():
 if not os.getenv('WORKER_DATABASE_URL'):
  raise SystemExit('WORKER_DATABASE_URL is required.')
 if not BUCKET:
  raise SystemExit('S3_BUCKET is required.')
 while True:
  try:
   with psycopg.connect(
    os.environ['WORKER_DATABASE_URL'],
    autocommit=True,
    row_factory=dict_row,
    prepare_threshold=None
   ) as c:
    next_sweep = 0
    while True:
     if time.monotonic() >= next_sweep:
      c.execute("delete from nr_limits where until_at<now()-interval '1 hour'")
      c.execute('delete from nr_sessions where expires<now()')
      next_sweep = time.monotonic() + 600
     if not tick(c):
      time.sleep(3)
  except Exception as exc:
   logging.error('Worker reconnecting after %s', type(exc).__name__)
   time.sleep(6)

if __name__ == '__main__':
 loop()