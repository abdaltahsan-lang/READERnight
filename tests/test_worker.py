import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker' if (ROOT / 'worker').exists() else ROOT))

import pymupdf
from PIL import Image, ImageDraw
import analysis
from documents import Source, remaining_pages

class PageSelectionTests(unittest.TestCase):
 def test_only_missing_pages_are_selected(self):
  self.assertEqual(remaining_pages(5, {1, 3, 5}), [2, 4])

 def test_a_late_success_does_not_hide_an_earlier_failure(self):
  self.assertEqual(remaining_pages(12, {1, 2, 3, 5, 12}), [4, 6, 7, 8, 9, 10, 11])

 def test_explicit_selection_still_skips_committed_pages(self):
  self.assertEqual(remaining_pages(5, {1, 3}, [1, 2, 3, 5]), [2, 5])

 def test_complete_source_has_nothing_left_to_decode(self):
  self.assertEqual(remaining_pages(3, {1, 2, 3}), [])

class DocumentTests(unittest.TestCase):
 def test_digital_pdf_extracts_real_text(self):
  with tempfile.TemporaryDirectory() as directory:
   path = Path(directory) / 'text.pdf'
   pdf = pymupdf.open()
   page = pdf.new_page()
   page.insert_text((60, 80), 'Nightiex selectable document text.')
   pdf.save(path)
   pdf.close()
   source = Source(path, 'pdf')
   try:
    image, raw, ext, blocks, figures = source.page(1)
    try:
     self.assertIn('Nightiex selectable document text.', ' '.join(b['t'] for b in blocks))
     self.assertEqual(ext, 'png')
     self.assertTrue(raw.startswith(b'\x89PNG'))
     self.assertGreater(image.width, 0)
    finally:
     image.close()
   finally:
    source.close()

 def test_mixed_document_does_not_treat_scanned_page_as_selectable_text(self):
  with tempfile.TemporaryDirectory() as directory:
   path = Path(directory) / 'mixed.pdf'
   raster = Image.new('RGB', (600, 800), 'white')
   ImageDraw.Draw(raster).text((50, 90), 'Scanned page image', fill='black')
   buffer = io.BytesIO()
   raster.save(buffer, 'PNG')
   raster.close()

   pdf = pymupdf.open()
   first = pdf.new_page()
   first.insert_text((60, 80), 'Selectable first page.')
   second = pdf.new_page()
   second.insert_image(second.rect, stream=buffer.getvalue())
   pdf.save(path)
   pdf.close()

   source = Source(path, 'pdf')
   try:
    image, _, _, blocks, figures = source.page(2)
    try:
     self.assertEqual(blocks, [])
     self.assertTrue(any(f['kind'] == 'image' for f in figures))
    finally:
     image.close()
   finally:
    source.close()

 def test_cbz_preserves_original_page_bytes_and_natural_order(self):
  with tempfile.TemporaryDirectory() as directory:
   path = Path(directory) / 'comic.cbz'
   originals = {}
   with zipfile.ZipFile(path, 'w') as archive:
    for n in (10, 2, 1):
     image = Image.new('RGB', (80, 120), (n, n, n))
     buffer = io.BytesIO()
     image.save(buffer, 'PNG')
     image.close()
     originals[n] = buffer.getvalue()
     archive.writestr(f'page-{n}.png', originals[n])
   source = Source(path, 'cbz')
   try:
    image, raw, ext, blocks, figures = source.page(2)
    image.close()
    self.assertEqual(raw, originals[2])
    self.assertEqual(ext, 'png')
    self.assertEqual(source.total, 3)
   finally:
    source.close()

 def test_empty_archive_is_rejected(self):
  with tempfile.TemporaryDirectory() as directory:
   path = Path(directory) / 'empty.cbz'
   with zipfile.ZipFile(path, 'w'):
    pass
   with self.assertRaises(ValueError):
    Source(path, 'cbz')

class AnalysisTests(unittest.TestCase):
 def test_panel_detection_returns_content_coordinates(self):
  image = Image.new('RGB', (900, 1200), 'white')
  draw = ImageDraw.Draw(image)
  for box in [(45, 45, 855, 335), (45, 380, 420, 760), (470, 380, 855, 760), (45, 805, 855, 1155)]:
   draw.rectangle(box, outline='black', width=9)
  try:
   panels = analysis.detect_panels(image)
   self.assertGreaterEqual(len(panels), 2)
   for panel in panels:
    x, y, X, Y = panel['box']
    self.assertTrue(0 <= x < X <= image.width)
    self.assertTrue(0 <= y < Y <= image.height)
  finally:
   image.close()

 def test_ocr_failure_retains_original_and_embedded_text(self):
  image = Image.new('RGB', (300, 450), 'white')
  embedded = [{'t': 'Already extracted text.', 'role': 'p'}]
  try:
   with patch.object(analysis, 'ocr', side_effect=RuntimeError('forced failure')):
    blocks, words, panels, warning, comic = analysis.analyze(
     image, embedded, 'text', 'eng', force=True
    )
   self.assertEqual(blocks, embedded)
   self.assertIn('did not finish', warning)
   self.assertEqual(image.getpixel((0, 0)), (255, 255, 255))
  finally:
   image.close()

if __name__ == '__main__':
 unittest.main()