import io
import re
import warnings
from collections import OrderedDict
import cv2
import numpy as np
from PIL import Image
import pytesseract

Image.MAX_IMAGE_PIXELS = 24000000
warnings.simplefilter("error", Image.DecompressionBombWarning)
cv2.setNumThreads(1)

def image_from(raw):
    im = Image.open(io.BytesIO(raw))
    if im.format not in ("JPEG", "PNG", "WEBP"):
        raise ValueError("Only static JPEG, PNG and WebP pages are supported.")
    if getattr(im, "n_frames", 1) != 1:
        raise ValueError("Animated images are not supported.")
    if im.width * im.height > 24000000 or max(im.size) > 18000:
        raise ValueError("Image dimensions exceed the page limit.")
    fmt = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}[im.format]
    im.load()
    if im.mode in ("RGBA", "LA") or "transparency" in im.info:
        rgba = im.convert("RGBA")
        base = Image.new("RGB", rgba.size, "white")
        base.paste(rgba, mask=rgba.getchannel("A"))
        im = base
    else:
        im = im.convert("RGB")
    return im, fmt

def png(im):
    buf = io.BytesIO()
    im.save(buf, "PNG", compress_level=3)
    return buf.getvalue()

def detect_panels(im):
    w, h = im.size
    thumb = im.copy()
    thumb.thumbnail((1050, 1400))
    gray = np.asarray(thumb.convert("L"))
    H, W = gray.shape
    ink = (gray < 190).astype(np.uint8) * 255
    closed = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)

    candidates = []
    for c in contours:
        x, y, bw, bh = cv2.boundingRect(c)
        area = bw * bh
        if area < 0.035 * W * H or area > 0.92 * W * H:
            continue
        if bw < 0.12 * W or bh < 0.09 * H:
            continue
        fill = abs(cv2.contourArea(c)) / max(1, area)
        if fill < 0.55:
            continue
        candidates.append((x, y, bw, bh))

    kept = []
    for x, y, bw, bh in sorted(candidates, key=lambda r: -(r[2] * r[3])):
        def overlap(other):
            X, Y, B, D = other
            inter = max(0, min(x + bw, X + B) - max(x, X)) * max(0, min(y + bh, Y + D) - max(y, Y))
            return inter / max(1, bw * bh)
        if all(overlap(o) < 0.62 for o in kept):
            kept.append((x, y, bw, bh))

    if len(kept) < 2 or sum(bw * bh for x, y, bw, bh in kept) < 0.38 * W * H:
        def split(x, y, bw, bh, depth):
            part = ink[y:y + bh, x:x + bw]
            if depth > 4 or bw < 45 or bh < 45:
                return [(x, y, bw, bh)]
            options = []
            for axis in (0, 1):
                values = part.mean(axis=axis)
                empty = values < 2.0
                runs = re.finditer("1+", "".join("1" if v else "0" for v in empty))
                size = bw if axis == 0 else bh
                for run in runs:
                    a, b = run.span()
                    if a < size * 0.16 or b > size * 0.84 or b - a < max(5, size * 0.01):
                        continue
                    options.append(((b - a) / size, axis, (a + b) // 2))
            if not options:
                return [(x, y, bw, bh)]
            _, axis, cut = max(options)
            if axis == 0:
                return split(x, y, cut, bh, depth + 1) + split(x + cut, y, bw - cut, bh, depth + 1)
            return split(x, y, bw, cut, depth + 1) + split(x, y + cut, bw, bh - cut, depth + 1)
        kept = split(0, 0, W, H, 0)

    if not 2 <= len(kept) <= 48:
        return []

    rows = []
    for rect in sorted(kept, key=lambda r: (r[1], r[0])):
        x, y, bw, bh = rect
        for group in rows:
            gy, gh = group[0][1], group[0][3]
            if abs(y - gy) < 0.34 * min(gh, bh):
                group.append(rect)
                break
        else:
            rows.append([rect])

    out = []
    for row, group in enumerate(rows):
        for x, y, bw, bh in sorted(group, key=lambda r: r[0]):
            out.append({
                "id": len(out),
                "row": row,
                "box": [round(x * w / W), round(y * h / H), round((x + bw) * w / W), round((y + bh) * h / H)]
            })
    return out

def ocr(im, lang):
    small = im.copy()
    small.thumbnail((2600, 3200))
    sx, sy = im.width / small.width, im.height / small.height
    data = pytesseract.image_to_data(small, lang=lang, config="--psm 3", timeout=75, output_type=pytesseract.Output.DICT)
    lines = OrderedDict()
    words = []
    for i, text in enumerate(data["text"]):
        if not text.strip():
            continue
        x, y, w, h = (int(data[k][i]) for k in ("left", "top", "width", "height"))
        key = tuple(data[k][i] for k in ("block_num", "par_num", "line_num"))
        word = {
            "t": text,
            "confidence": float(data["conf"][i]),
            "box": [round(x * sx), round(y * sy), round((x + w) * sx), round((y + h) * sy)]
        }
        words.append(word)
        lines.setdefault(key, []).append(text)
        if len(words) > 25000:
            raise ValueError("Page exceeds OCR word limit.")
    blocks = [{"t": " ".join(v), "role": "p"} for v in lines.values()]
    return blocks, words

def analyze(im, embedded, treatment, lang, force=False):
    notes = []
    panels = []
    words = []
    try:
        if treatment != "text" or force:
            panels = detect_panels(im)
    except Exception:
        notes.append("Panel detection failed; original page retained.")

    looks_comic = treatment == "comic" or (treatment == "auto" and len(panels) > 1 and sum(len(b["t"]) for b in embedded) < 180)
    blocks = embedded[:]

    if not embedded or looks_comic or force:
        try:
            found_blocks, words = ocr(im, lang)
            if not embedded:
                blocks = found_blocks
            if not words:
                notes.append("OCR found no readable words.")
        except Exception:
            notes.append("OCR did not finish. Read the original page or retry analysis.")

    if not looks_comic and not force:
        panels = []

    if (looks_comic or force) and not panels:
        notes.append("No confident panel boundaries. Full page available.")

    for p in panels:
        p["words"] = []

    for word in words:
        x, y, X, Y = word["box"]
        cx, cy = (x + X) / 2, (y + Y) / 2
        matches = [p for p in panels if p["box"][0] <= cx < p["box"][2] and p["box"][1] <= cy < p["box"][3]]
        if matches:
            panel = min(matches, key=lambda p: (p["box"][2] - p["box"][0]) * (p["box"][3] - p["box"][1]))
            word["panel"] = panel["id"]
            panel["words"].append(word)

    for p in panels:
        ws = p.pop("words")
        p["text"] = " ".join(w["t"] for w in ws)
        p["confidence"] = round(sum(w["confidence"] for w in ws) / len(ws), 1) if ws else None

    return blocks, words, panels, " ".join(notes)