import contextlib,re,statistics,zipfile,pymupdf
from PIL import Image
from analysis import image_from,png
MAX_PAGES=1000

def remaining_pages(total,committed,requested=None):
 candidates=range(1,total+1) if requested is None else sorted(set(requested))
 return [n for n in candidates if 1 <= n <= total and n not in committed]

def clean(value, limit):
 return str(value or '').replace('\x00', '')[:limit]

def natural(value):
 return [int(x) if x.isdigit() else x.casefold() for x in re.split(r'(\d+)', value)]

class Source:
 def __init__(self, path, fmt):
  self.stack = contextlib.ExitStack()
  self.pdf = None
  self.archive = None
  self.items = []
  self.path = path
  self.title = ''
  self.author = ''
  self.toc = []
  try:
   if fmt == 'pdf':
    with open(path, 'rb') as f:
     if b'%PDF-' not in f.read(1024):
      raise ValueError('The selected file is not a PDF.')
    self.pdf = self.stack.enter_context(pymupdf.open(path))
    if not self.pdf.is_pdf or self.pdf.needs_pass:
     raise ValueError('Unlock the PDF before importing.')
    self.total = len(self.pdf)
    metadata = self.pdf.metadata or {}
    self.title = clean(metadata.get('title'), 240).strip()
    self.author = clean(metadata.get('author'), 200).strip()
    seen = set()
    for level, title, n in self.pdf.get_toc():
     title = clean(title, 200).strip()
     if title and 1 <= n <= self.total and (title, n) not in seen:
      self.toc.append({'title': title, 'n': n, 'level': level})
      seen.add((title, n))
     if len(self.toc) >= 3000:
      break
   elif fmt == 'cbz':
    self.archive = self.stack.enter_context(zipfile.ZipFile(path))
    entries = self.archive.infolist()
    if len(entries) > 5000:
     raise ValueError('The archive contains too many entries.')
    self.items = sorted([
     e for e in entries
     if not e.is_dir()
     and not any(p.startswith(('.', '__MACOSX')) for p in e.filename.split('/'))
     and re.search(r'\.(png|jpe?g|webp)$', e.filename, re.I)
    ], key=lambda e: natural(e.filename))
    if any(e.flag_bits & 1 for e in self.items):
     raise ValueError('Encrypted archives are not supported.')
    if any(e.file_size > 32 * 1024 * 1024 for e in self.items):
     raise ValueError('An archive page exceeds 32 MiB.')
    if sum(e.file_size for e in self.items) > 600 * 1024 * 1024:
     raise ValueError('The expanded archive exceeds 600 MiB.')
    self.total = len(self.items)
   elif fmt in ('png', 'jpg', 'jpeg', 'webp'):
    self.total = 1
   else:
    raise ValueError('Unsupported source format.')
   if not 1 <= self.total <= MAX_PAGES:
    raise ValueError('Supported range: 1-1000 pages.')
  except BaseException:
   self.stack.close()
   raise

 def close(self):
  self.stack.close()

 def page(self, n):
  if not isinstance(n, int) or not 1 <= n <= self.total:
   raise ValueError('Page number is outside this source.')
  if self.pdf is None:
   if self.archive is not None:
    with self.archive.open(self.items[n - 1]) as f:
     raw = f.read(32 * 1024 * 1024 + 1)
    if len(raw) > 32 * 1024 * 1024:
     raise ValueError('Archive page exceeds 32 MiB.')
   else:
    with open(self.path, 'rb') as f:
     raw = f.read(96 * 1024 * 1024 + 1)
    if len(raw) > 96 * 1024 * 1024:
     raise ValueError('Source image exceeds 96 MiB.')
   image, ext = image_from(raw)
   return image, raw, ext, [], []

  page = self.pdf[n - 1]
  rect = page.rect
  if min(rect.width, rect.height) <= 0:
   raise ValueError('Invalid PDF page dimensions.')
  scale = min(2.4, 2200 / max(rect.width, rect.height))
  pix = page.get_pixmap(
   matrix=pymupdf.Matrix(scale, scale),
   colorspace=pymupdf.csRGB,
   alpha=False
  )
  image = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
  del pix
  raw = png(image)
  sx, sy = image.width / rect.width, image.height / rect.height

  def pixel_box(box):
   x, y, X, Y = box
   return [
    max(0, min(image.width, round((x - rect.x0) * sx))),
    max(0, min(image.height, round((y - rect.y0) * sy))),
    max(0, min(image.width, round((X - rect.x0) * sx))),
    max(0, min(image.height, round((Y - rect.y0) * sy)))
   ]

  details = page.get_text('dict', sort=True, flags=pymupdf.TEXTFLAGS_TEXT)
  spans = [
   s for b in details.get('blocks', [])
   for line in b.get('lines', [])
   for s in line.get('spans', [])
   if s.get('text', '').strip()
  ]
  base = statistics.median([s['size'] for s in spans]) if spans else 12
  blocks = []
  for block in details.get('blocks', []):
   lines = block.get('lines', [])
   all_spans = [s for line in lines for s in line.get('spans', [])]
   value = clean('\n'.join(
    ''.join(s.get('text', '') for s in line.get('spans', []))
    for line in lines
   ), 120000).strip()
   if not value:
    continue
   size = max((s.get('size', base) for s in all_spans), default=base)
   flags = [s.get('flags', 0) for s in all_spans]
   blocks.append({
    't': value,
    'role': 'h' if size > base * 1.25 and len(value) < 140 else 'p',
    'bold': bool(flags) and sum(bool(f & 16) for f in flags) > len(flags) / 2,
    'italic': bool(flags) and sum(bool(f & 2) for f in flags) > len(flags) / 2,
    'box': pixel_box(block['bbox'])
   })
  if sum(len(b['t']) for b in blocks) > 400000:
   image.close()
   raise ValueError('PDF text exceeds the per-page limit.')

  figures = []
  seen = set()
  try:
   info = page.get_image_info()
  except Exception:
   info = []
  for item in info:
   box = pixel_box(item['bbox'])
   x, y, X, Y = box
   if X <= x or Y <= y or tuple(box) in seen:
    continue
   if (X - x) * (Y - y) < image.width * image.height * 0.015:
    continue
   seen.add(tuple(box))
   crop = image.crop((x, y, X, Y))
   try:
    figures.append({
     'kind': 'image',
     'box': box,
     'w': crop.width,
     'h': crop.height,
     'raw': png(crop),
     'ext': 'png'
    })
   finally:
    crop.close()

  # Preserve detected tables as source-faithful image crops.
  # The full-page facsimile remains available when table detection is uncertain.
  try:
   tables = page.find_tables().tables
  except Exception:
   tables = []
  for table in tables[:32]:
   box = pixel_box(table.bbox)
   x, y, X, Y = box
   if X <= x or Y <= y or tuple(box) in seen:
    continue
   seen.add(tuple(box))
   crop = image.crop((x, y, X, Y))
   try:
    figures.append({
     'kind': 'table',
     'box': box,
     'w': crop.width,
     'h': crop.height,
     'raw': png(crop),
     'ext': 'png'
    })
   finally:
    crop.close()

  return image, raw, 'png', blocks, figures