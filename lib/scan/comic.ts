"use client";

import { isPdfFile, openPdf, type PdfDocument } from "./pdfjs";

// Comic pages are rendered in the browser and stored as WebP or JPEG.
// Imported images retain their original dimensions.

export interface ComicSource {
  name: string;
  total: number;
  /** 1-based page render. */
  render: (pageNo: number) => Promise<HTMLCanvasElement>;
  close?: () => Promise<void> | void;
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "").trim() || "Comic";
}

export async function makeComicSource(files: File[]): Promise<ComicSource> {
  if (!files.length) throw new Error("No files.");

  if (isPdfFile(files[0])) {
    const { pdf, close } = await openPdf(files[0]);
    return pdfSource(files[0].name, pdf, close);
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
      try {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not draw that image.");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas;
      } finally {
        bitmap.close?.();
      }
    },
  };
}

function pdfSource(
  name: string,
  pdf: PdfDocument,
  close: () => Promise<void>,
): ComicSource {
  const total = pdf.numPages;
  return {
    name: baseName(name),
    total,
    close,
    async render(pageNo) {
      const page = await pdf.getPage(pageNo);
      try {
        const viewport = page.getViewport({ scale: 2.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not draw that page.");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        return canvas;
      } finally {
        // A 500-page PDF must not keep every rendered page's operator list,
        // fonts and graphics resources alive until the whole book completes.
        page.cleanup?.();
      }
    },
  };
}
