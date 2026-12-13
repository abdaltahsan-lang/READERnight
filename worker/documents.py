import contextlib
import os
import re
import statistics
import zipfile
import pymupdf
from PIL import Image
from analysis import image_from, png

MAX_PAGES = 1000

def natural(value):
    return [int(x) if x.isdigit() else x.casefold() for x in re.split(r"(\d+)", value)]

def clean(value, limit):
    return (value or "").replace("\x00", "")[:limit]

class Source:
    def __init__(self, path, fmt):
        self.stack = contextlib.ExitStack()
        self.pdf = None
        self.archive = None
        self.items = []
        self.title = ""
        self.author = ""
        self.toc = []
        self.path = path

        try:
            if fmt == "pdf":
                with open(path, "rb") as f:
                    if b"%PDF-" not in f.read(1024):
                        raise ValueError("Not a PDF file.")
                self.pdf = self.stack.enter_context(pymupdf.open(path))
                if not self.pdf.is_pdf or self.pdf.needs_pass:
                    raise ValueError("Unlock the PDF before importing.")
                self.total = len(self.pdf)
                md = self.pdf.metadata or {}
                self.title = clean(md.get("title"), 240).strip()
                self.author = clean(md.get("author"), 200).strip()
                seen = set()
                for level, title, n in self.pdf.get_toc():
                    title = clean(title, 200).strip()
                    if title and 1 <= n <= self.total and (title, n) not in seen:
                        self.toc.append({"title": title, "n": n, "level": level})
                        seen.add((title, n))
                    if len(self.toc) >= 3000:
                        break
            elif fmt == "cbz":
                self.archive = self.stack.enter_context(zipfile.ZipFile(path))
                entries = self.archive.infolist()
                if len(entries) > 5000:
                    raise ValueError("Too many archive entries.")
                valid = [
                    e for e in entries
                    if not e.is_dir()
                    and not any(part.startswith((".", "__MACOSX")) for part in e.filename.split("/"))
                    and re.search(r"\.(jpe?g|png|webp)$", e.filename, re.I)
                ]
                if any(e.flag_bits & 1 for e in valid):
                    raise ValueError("Encrypted comic archives are not supported.")
                if any(e.file_size > 32 * 1024 * 1024 for e in valid) or sum(e.file_size for e in valid) > 600 * 1024 * 1024:
                    raise ValueError("Comic archive is too large.")
                self.items = sorted(valid, key=lambda e: natural(e.filename))
                self.total = len(self.items)
            else:
                self.total = 1

            if not 1 <= self.total <= MAX_PAGES:
                raise ValueError("Supported range: 1-1000 pages.")
        except BaseException:
            self.stack.close()
            raise

    def close(self):
        self.stack.close()

    def page(self, n):
        if self.pdf is None:
            if self.archive:
                with self.archive.open(self.items[n - 1]) as f:
                    raw = f.read(32 * 1024 * 1024 + 1)
                if len(raw) > 32 * 1024 * 1024:
                    raise ValueError("Comic page exceeds 32 MiB.")
            else:
                with open(self.path, "rb") as f:
                    raw = f.read()
            image, fmt = image_from(raw)
            return image, raw, fmt, []

        page = self.pdf[n - 1]
        rect = page.rect
        if min(rect.width, rect.height) <= 0:
            raise ValueError("Invalid PDF page size.")

        scale = min(2.4, 2200 / max(rect.width, rect.height))
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB, alpha=False)
        image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        del pix

        details = page.get_text("dict", sort=True, flags=pymupdf.TEXTFLAGS_TEXT)
        spans = [s for b in details["blocks"] for line in b.get("lines", []) for s in line.get("spans", []) if s.get("text", "").strip()]
        base = statistics.median([s["size"] for s in spans]) if spans else 12
        blocks = []
        for block in details["blocks"]:
            lines = block.get("lines", [])
            text_lines = ["".join(span["text"] for span in line.get("spans", [])) for line in lines]
            text = clean("\n".join(text_lines), 120000).strip()
            if text:
                size = max((s["size"] for line in lines for s in line.get("spans", [])), default=base)
                blocks.append({"t": text, "role": "h" if size > base * 1.25 and len(text) < 140 else "p"})

        if sum(len(b["t"]) for b in blocks) > 400000:
            raise ValueError("PDF text exceeds per-page limit.")
        return image, png(image), "png", blocks