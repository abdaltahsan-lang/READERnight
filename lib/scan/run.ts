"use client";

import { LIMITS } from "@/lib/limits";
import type { BookKind, ComicPageData, ImageRef, TextPageData } from "@/lib/types";
import { makeComicSource } from "./comic";
import { dataUrlToBlob, encodeCanvas, type EncodedImage } from "./image";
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
  if (decoded.blob.size <= LIMITS.maxAssetBytes) {
    return {
      blob: decoded.blob,
      mime: decoded.mime === "image/webp" ? "image/webp" : "image/jpeg",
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
  return encodeCanvas(canvas, 900, 0.75);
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
        if (batch.length >= LIMITS.maxPagesPerRequest) {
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
  let batch: Array<{ pageNo: number; data: unknown }> = [];

  try {
    bookId = await createBook(source.name, "comic", source.total);
    options.onBook?.(bookId);

    for (let page = 1; page <= source.total; page++) {
      if (options.signal?.aborted) throw new Error("Cancelled.");

      const canvas = await source.render(page);
      const image = await encodeCanvas(canvas);
      const assetId = await saveAsset(bookId, page, image);

      const data: ComicPageData & { assetId: string } = {
        w: image.width,
        h: image.height,
        assetId,
      };
      batch.push({ pageNo: page, data });
      // The pages API accepts LIMITS.maxPagesPerRequest (currently 4),
      // so keep comic metadata batches within the same server-side limit.
      if (batch.length >= LIMITS.maxPagesPerRequest) {
        await savePages(bookId, batch);
        batch = [];
      }

      canvas.width = 0;
      canvas.height = 0;
      options.onProgress?.(page, source.total);
    }

    if (batch.length) await savePages(bookId, batch);
    return { bookId, title: source.name, pages: source.total };
  } catch (error) {
    if (bookId) await deleteBook(bookId);
    throw error;
  }
}
