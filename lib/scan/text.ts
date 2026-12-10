"use client";

import type { RawLine, RawPage, RawRun } from "@/lib/types";
import { openPdf, type PdfPage, type PdfTextItem } from "./pdfjs";

// Port of the prototype's text extraction. The shapes must stay identical:
// the reader rebuilds paragraphs from these raw lines at render time.

const LIGATURES: Record<string, string> = {
  "\uFB00": "ff",
  "\uFB01": "fi",
  "\uFB02": "fl",
  "\uFB03": "ffi",
  "\uFB04": "ffl",
  "\uFB05": "st",
  "\uFB06": "st",
  "\uF001": "fi",
  "\uF002": "fl",
};

export interface ExtractedFigure {
  a: number;
  w: number;
  h: number;
  dataUrl: string;
}

interface WorkLine extends Omit<RawLine, "t" | "r"> {
  t: string;
  r: RawRun[];
  cb?: number;
}

const fontCache: Record<string, number> = {};

const OPERATOR_LIST_TIMEOUT_MS = 4000;
const MAX_FIGURE_LOOKUPS = 24;
const FIGURE_LOOKUP_BUDGET_MS = 4000;
const FIGURE_LOOKUP_TIMEOUT_MS = 500;
const MAX_FIGURES_PER_PAGE = 12;

function isPdfTextItem(value: unknown): value is PdfTextItem {
  if (!value || typeof value !== "object") return false;
  const item = value as {
    str?: unknown;
    transform?: { length?: unknown };
    width?: unknown;
    fontName?: unknown;
  };
  return (
    typeof item.str === "string" &&
    !!item.transform &&
    typeof item.transform.length === "number" &&
    item.transform.length >= 6 &&
    typeof item.width === "number" &&
    typeof item.fontName === "string"
  );
}

/** Optional PDF metadata must never hold the whole scan indefinitely. */
function settleWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    timer = setTimeout(() => finish(null), timeoutMs);
    promise.then(finish, () => finish(null));
  });
}

async function fontFlags(pg: PdfPage, fn: string): Promise<number> {
  for (let t = 0; t < 10 && !pg.commonObjs.has(fn); t++) {
    await new Promise((r) => setTimeout(r, 30));
  }
  let flags = 0;
  try {
    const info = pg.commonObjs.get(fn) as { name?: string; bold?: boolean; italic?: boolean };
    const name = info?.name ?? "";
    if (info?.bold || /bold|black|heavy|semibold|demi|[-,]bd\b|cmbx/i.test(name)) flags |= 1;
    if (info?.italic || /italic|oblique|[-,]it\b|cmti|cmsl/i.test(name)) flags |= 2;
  } catch {
    flags = 0;
  }
  fontCache[fn] = flags;
  return flags;
}

function toDataUrl(img: unknown): string | null {
  try {
    const image = img as {
      width?: number;
      height?: number;
      bitmap?: CanvasImageSource;
      data?: Uint8ClampedArray | Uint8Array;
      kind?: number;
    };
    const w = image?.width ?? 0;
    const h = image?.height ?? 0;
    if (!w || !h) return null;
    const scale = Math.min(1, 900 / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (image.bitmap) {
      ctx.drawImage(image.bitmap, 0, 0, canvas.width, canvas.height);
    } else if (image.data && (image.kind === 2 || image.kind === 3)) {
      const tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext("2d");
      if (!tctx) return null;
      const id = tctx.createImageData(w, h);
      const dst = id.data;
      const src = image.data;
      if (image.kind === 3) {
        dst.set(src);
      } else {
        for (let i = 0, j = 0; i < w * h; i++, j += 3) {
          dst[i * 4] = src[j];
          dst[i * 4 + 1] = src[j + 1];
          dst[i * 4 + 2] = src[j + 2];
          dst[i * 4 + 3] = 255;
        }
      }
      tctx.putImageData(id, 0, 0);
      ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
    } else {
      return null;
    }

    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    // A broken/unsupported optional figure must not abort the entire book.
    return null;
  }
}

/** Extracts embedded figures on a best-effort basis; text scanning never depends on it. */
async function pageFigures(
  pdfjs: { OPS: Record<string, number> },
  pg: PdfPage,
  lines: RawPage,
  pageNo: number,
): Promise<ExtractedFigure[]> {
  try {
    const OPS = pdfjs.OPS;
    const out: ExtractedFigure[] = [];
    const ops = await settleWithin(pg.getOperatorList(), OPERATOR_LIST_TIMEOUT_MS);
    if (!ops) return out;
    const viewport = pg.getViewport({ scale: 1 });
    const stack: number[][] = [];
    let m = [1, 0, 0, 1, 0, 0];
    let lookups = 0;
    const lookupDeadline = Date.now() + FIGURE_LOOKUP_BUDGET_MS;

    const mul = (a: number[], b: number[]) => [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5],
    ];

    for (
      let i = 0;
      i < ops.fnArray.length &&
      out.length < MAX_FIGURES_PER_PAGE &&
      lookups < MAX_FIGURE_LOOKUPS &&
      Date.now() < lookupDeadline;
      i++
    ) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];
      if (fn === OPS.save) {
        stack.push(m);
      } else if (fn === OPS.restore) {
        m = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && args?.length >= 6) {
        m = mul(args as number[], m);
      } else if (fn === OPS.paintImageXObject && args?.[0]) {
        const w = Math.hypot(m[0], m[1]);
        const h = Math.hypot(m[2], m[3]);
        if (w < 60 || h < 40 || w * h > viewport.width * viewport.height * 0.8) continue;

        const remaining = lookupDeadline - Date.now();
        if (remaining <= 0) break;
        lookups++;
        const pendingImage = new Promise<unknown>((resolve) => {
          try {
            pg.objs.get(args[0] as string, resolve);
          } catch {
            resolve(null);
          }
        });
        const img = await settleWithin(
          pendingImage,
          Math.min(FIGURE_LOOKUP_TIMEOUT_MS, remaining),
        );

        const url = img ? toDataUrl(img) : null;
        if (!url) continue;

        const top = Math.max(m[5], m[5] + m[3]);
        let index = -1;
        while (index + 1 < lines.length && lines[index + 1].y >= top - 2) index++;
        out.push({ a: index, w: Math.round(w), h: Math.round(h), dataUrl: url });
      }
    }
    void pageNo;
    return out;
  } catch {
    return [];
  }
}

export interface ScannedPage {
  pageNo: number;
  total: number;
  lines: RawPage;
  figures: ExtractedFigure[];
}

export type PageHandler = (page: ScannedPage) => Promise<void> | void;

export interface ExtractResult {
  total: number;
  pagesWithText: number;
}

export interface ExtractOptions {
  includeImages: boolean;
  onPage: PageHandler;
  /** Called with the page total before page 1 is processed. */
  onStart?: (total: number) => Promise<void> | void;
  signal?: AbortSignal;
}

/**
 * Reads a PDF in the browser and hands each page to onPage.
 * The file itself is never sent anywhere.
 */
export async function extractPdfText(file: File, options: ExtractOptions): Promise<ExtractResult> {
  const { includeImages, onPage, onStart, signal } = options;
  const { pdf, pdfjs, close } = await openPdf(file);
  const total = pdf.numPages;
  const cache: Record<string, number> = Object.create(fontCache);
  let pagesWithText = 0;

  try {
    if (onStart) await onStart(total);

    for (let n = 1; n <= total; n++) {
      if (signal?.aborted) throw new Error("Cancelled.");
      const pg = await pdf.getPage(n);

      try {
        let content: { items: unknown[] };
        try {
          content = await pg.getTextContent();
        } catch (error) {
          const detail = error instanceof Error ? error.message : "Unknown PDF.js error.";
          throw new Error(`Could not extract text from PDF page ${n}: ${detail}`);
        }

        // Some PDFs include non-text marked-content entries. Ignore those
        // instead of assuming every getTextContent item has a .str property.
        const items = content.items.filter(isPdfTextItem);
        const fonts = [...new Set(items.map((it) => it.fontName))].filter(
          (name) => name && !(name in cache),
        );
        if (fonts.length) {
          // Fonts are optional metadata; don't let complex operator lists hang a page.
          await settleWithin(pg.getOperatorList(), OPERATOR_LIST_TIMEOUT_MS);
          for (const name of fonts) await fontFlags(pg, name);
        }

        const lines: WorkLine[] = [];
        let current: WorkLine | null = null;
        let prevX = 0;

        const addRun = (line: WorkLine, text: string, runFlags: number) => {
          const last = line.r[line.r.length - 1];
          const flags = !text.trim() && last ? last[1] : runFlags;
          line.t += text;
          if (last && last[1] === flags) last[0] += text;
          else line.r.push([text, flags]);
        };

        for (const item of items) {
          const str = item.str
            .replace(/[\uFB00-\uFB06\uF001\uF002]/g, (mm) => LIGATURES[mm] ?? mm)
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
          const itemAny = item as unknown as { transform: ArrayLike<number>; width: number };
          const x = itemAny.transform[4];
          const y = itemAny.transform[5];
          const size = Math.abs(itemAny.transform[3]) || item.height || 10;
          const flags = cache[item.fontName] ?? 0;

          if (current && Math.abs(y - current.y) <= size * 0.5) {
            if (str) {
              if (x - prevX > size * 1.4) {
                (current.cs = current.cs ?? []).push(current.t.slice(current.cb ?? 0));
                current.cb = current.t.length;
              }
              const needsSpace =
                x - prevX > size * 0.15 && !/\s$/.test(current.t) && !/^\s/.test(str);
              addRun(current, (needsSpace ? " " : "") + str, flags);
              prevX = current.x1 = x + itemAny.width;
            }
          } else if (str.trim()) {
            if (current) lines.push(current);
            current = { t: "", y, h: size, x0: x, x1: x + itemAny.width, r: [], i: 0 };
            addRun(current, str, flags);
            prevX = x + itemAny.width;
          }
        }
        if (current) lines.push(current);

        for (const line of lines) {
          if (line.cs) {
            line.cs.push(line.t.slice(line.cb ?? 0));
            const cells = line.cs
              .map((z) => z.replace(/\s+/g, " ").trim())
              .filter(Boolean);
            line.cs = cells.length >= 3 ? cells : null;
            delete line.cb;
          }
          for (const run of line.r) run[0] = run[0].replace(/\s+/g, " ");
          if (line.r[0]) line.r[0][0] = line.r[0][0].replace(/^ /, "");
          const lastRun = line.r[line.r.length - 1];
          if (lastRun) lastRun[0] = lastRun[0].replace(/ $/, "");
          line.r = line.r.filter((run) => run[0]);
          line.t = line.r.map((run) => run[0]).join("");
        }

        const cleaned: RawPage = lines
          .filter((line) => line.t)
          .map((line, index) => {
            const { cb: _cb, ...rest } = line;
            return { ...rest, i: index } as RawLine;
          });

        // Figure extraction is deliberately optional; failures there never fail text.
        const figures = includeImages ? await pageFigures(pdfjs, pg, cleaned, n) : [];
        if (cleaned.length) pagesWithText++;

        await onPage({ pageNo: n, total, lines: cleaned, figures });
      } finally {
        // Release per-page font/operator caches, including when a save fails.
        try {
          pg.cleanup?.();
        } catch {
          // Cleanup must not mask the actual scan result.
        }
      }

      if (n % 5 === 0) await new Promise((r) => setTimeout(r));
    }

    return { total, pagesWithText };
  } finally {
    // Terminate the PDF worker once the file is fully scanned or a page fails.
    try {
      await close();
    } catch {
      // Do not mask the scan error with a teardown error.
    }
  }
}
