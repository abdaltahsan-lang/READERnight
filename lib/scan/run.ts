"use client";

import { LIMITS } from "@/lib/limits";
import type { BookKind, ComicPageData, ImageRef, TextPageData } from "@/lib/types";
import { makeComicSource } from "./comic";
import { dataUrlToBlob, encodeCanvas, MAX_UPLOAD_BYTES, type EncodedImage } from "./image";
import { extractPdfText } from "./text";
import { createBook, deleteBook, saveAsset, savePages } from "./upload";

export interface ScanOptions {
  kind: BookKind;
  includeImages?: boolean;
  onBook?: (bookId: string) => void;
  onProgress?: (page: number, total: number) => void;
  signal?: AbortSignal;
}

export interface ScanResult {
  bookId: string;
  title: string;
  pages: number;
}

export const NO_TEXT_MESSAGE =
  "No selectable text found. This looks like a scanned PDF made of images.";

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "").trim() || "Untitled";
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read an image."));
    img.src = src;
  });
}

async function prepareFigure(dataUrl: string): Promise<EncodedImage | null> {
  const decoded = dataUrlToBlob(dataUrl);
  if (!decoded) return null;

  if (
    decoded.blob.size <= MAX_UPLOAD_BYTES &&
    (decoded.mime === "image/webp" || decoded.mime === "image/jpeg")
  ) {
    return {
      blob: decoded.blob,
      mime: decoded.mime,
      width: 0,
      height: 0,
    };
  }

  const img = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return encodeCanvas(canvas, 0.92);
}

/**
 * Scans files in the browser and uploads only the results.
 * One queue item = one book. A PDF never leaves the device.
 */
export async function runScan(files: File[], options: ScanOptions): Promise<ScanResult> {
  if (!files.length) throw new Error("No files were chosen.");
  if (options.kind === "text") return scanText(files[0], options);
  return scanComic(files, options);
}

async function scanText(file: File, options: ScanOptions): Promise<ScanResult> {
  const title = baseName(file.name);
  let bookId = "";
  let batch: Array<{ pageNo: number; data: unknown }> = [];

  try {
    const result = await extractPdfText(file, {
      includeImages: options.includeImages !== false,
      signal: options.signal,
      onStart: async (total) => {
        bookId = await createBook(title, "text", total);
        options.onBook?.(bookId);
      },
      onPage: async (page) => {
        const images: ImageRef[] = [];
        for (const figure of page.figures) {
          const image = await prepareFigure(figure.dataUrl);
          if (!image) continue;
          const assetId = await saveAsset(bookId, page.pageNo, image);
          images.push({ assetId, a: figure.a, w: figure.w, h: figure.h });
        }

        const data: TextPageData = images.length
          ? { lines: page.lines, images }
          : { lines: page.lines };

        batch.push({ pageNo: page.pageNo, data });
        if (batch.length >= LIMITS.maxPagesPerBatch) {
          await savePages(bookId, batch);
          batch = [];
        }
        options.onProgress?.(page.pageNo, page.total);
      },
    });

    if (batch.length) {
      await savePages(bookId, batch);
      batch = [];
    }

    if (result.pagesWithText === 0) {
      throw new Error(NO_TEXT_MESSAGE);
    }

    return { bookId, title, pages: result.total };
  } catch (error) {
    if (bookId) {
      if (batch.length) {
        try {
          await savePages(bookId, batch);
        } catch {
          // Ignore; the book is removed next.
        }
      }
      await deleteBook(bookId);
    }
    throw error;
  }
}

async function scanComic(files: File[], options: ScanOptions): Promise<ScanResult> {
  const source = await makeComicSource(files);
  let bookId = "";
  let completed = 0;

  try {
    bookId = await createBook(source.name, "comic", source.total);
    options.onBook?.(bookId);

    // Render, encode, and upload a small group in parallel. Keeping this bounded
    // avoids overwhelming the browser, Vercel, or the storage endpoint.
    const concurrency = LIMITS.maxPagesPerBatch;
    for (let firstPage = 1; firstPage <= source.total; firstPage += concurrency) {
      const pageNumbers = Array.from(
        { length: Math.min(concurrency, source.total - firstPage + 1) },
        (_, index) => firstPage + index,
      );

      const results = await Promise.allSettled(
        pageNumbers.map(async (pageNo) => {
          if (options.signal?.aborted) throw new Error("Cancelled.");

          let canvas: HTMLCanvasElement | null = null;
          try {
            try {
              canvas = await source.render(pageNo);
            } catch (error) {
              const detail = error instanceof Error ? error.message : "Unknown render error.";
              throw new Error("Could not render PDF page " + pageNo + ": " + detail);
            }

            const image = await encodeCanvas(canvas);
            const assetId = await saveAsset(bookId, pageNo, image);
            const data: ComicPageData & { assetId: string } = {
              w: image.width,
              h: image.height,
              assetId,
            };
            return { pageNo, data };
          } finally {
            if (canvas) {
              canvas.width = 0;
              canvas.height = 0;
            }
          }
        }),
      );

      const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (failed) throw failed.reason;

      const pageBatch = results.map((result) => {
        if (result.status !== "fulfilled") throw new Error("A comic page upload failed.");
        return result.value;
      });

      await savePages(bookId, pageBatch);
      completed += pageBatch.length;
      options.onProgress?.(completed, source.total);
    }

    return { bookId, title: source.name, pages: source.total };
  } catch (error) {
    if (bookId) await deleteBook(bookId);
    throw error;
  } finally {
    try {
      await source.close?.();
    } catch {
      // Worker teardown must not mask the scan result.
    }
  }
}
