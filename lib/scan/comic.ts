"use client";

import { LIMITS } from "@/lib/limits";
import { isPdfFile, openPdf, type PdfDocument } from "./pdfjs";

// Comic pages are rendered and compressed in the browser, like the prototype,
// but wider (up to 1100px) and stored as WebP. Originals are never darkened.

export interface ComicSource {
  name: string;
  total: number;
  /** 1-based page render. */
  render: (pageNo: number) => Promise<HTMLCanvasElement>;
  close?: () => void;
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "").trim() || "Comic";
}

export async function makeComicSource(files: File[]): Promise<ComicSource> {
  if (!files.length) throw new Error("No files.");

  if (isPdfFile(files[0])) {
    const { pdf } = await openPdf(files[0]);
    return pdfSource(files[0].name, pdf);
  }

  const images = files
    .filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  if (!images.length) throw new Error("Choose a PDF or image files.");

  return {
    name: baseName(images[0].name),
    total: images.length,
    async render(pageNo) {
      const file = images[pageNo - 1];
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, LIMITS.assetMaxWidth / bitmap.width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not draw that image.");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      return canvas;
    },
  };
}

function pdfSource(name: string, pdf: PdfDocument): ComicSource {
  const total = pdf.numPages;
  return {
    name: baseName(name),
    total,
    async render(pageNo) {
      const page = await pdf.getPage(pageNo);
      const width = page.getViewport({ scale: 1 }).width;
      const scale = Math.min(2.5, LIMITS.assetMaxWidth / width);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not draw that page.");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      return canvas;
    },
  };
}
