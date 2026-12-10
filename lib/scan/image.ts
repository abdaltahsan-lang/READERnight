"use client";

import { LIMITS } from "@/lib/limits";

let webpSupport: boolean | null = null;

export function supportsWebp(): boolean {
  if (webpSupport !== null) return webpSupport;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    webpSupport = canvas.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    webpSupport = false;
  }
  return webpSupport;
}

export interface EncodedImage {
  blob: Blob;
  mime: string;
  width: number;
  height: number;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the image."))),
      mime,
      quality,
    );
  });
}

export function drawToMax(canvas: HTMLCanvasElement, maxWidth: number): HTMLCanvasElement {
  if (canvas.width <= maxWidth) return canvas;
  const scale = maxWidth / canvas.width;
  const out = document.createElement("canvas");
  out.width = Math.round(canvas.width * scale);
  out.height = Math.round(canvas.height * scale);
  const ctx = out.getContext("2d");
  if (!ctx) return canvas;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}

/** Compresses a canvas to a small WebP (JPEG fallback) under the asset limit. */
export async function encodeCanvas(
  source: HTMLCanvasElement,
  maxWidth: number = LIMITS.assetMaxWidth,
  quality: number = LIMITS.assetQuality,
): Promise<EncodedImage> {
  const mime = supportsWebp() ? "image/webp" : "image/jpeg";
  const base = drawToMax(source, maxWidth);
  let q = quality;
  let blob = await canvasToBlob(base, mime, q);

  // First reduce encoding quality while preserving the original page dimensions.
  while (blob.size > LIMITS.maxAssetBytes && q > 0.45) {
    q = Math.max(0.45, Math.round((q - 0.08) * 100) / 100);
    blob = await canvasToBlob(base, mime, q);
  }

  // If needed, resize BOTH dimensions proportionally. The previous width-only
  // cutoff could return an oversized blob for narrow/tall comic pages.
  let width = base.width;
  let height = base.height;
  let encodedCanvas = base;
  while (blob.size > LIMITS.maxAssetBytes && Math.max(width, height) > 256) {
    width = Math.max(1, Math.floor(width * 0.82));
    height = Math.max(1, Math.floor(height * 0.82));
    const smaller = document.createElement("canvas");
    smaller.width = width;
    smaller.height = height;
    const ctx = smaller.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(base, 0, 0, width, height);
    encodedCanvas = smaller;
    blob = await canvasToBlob(encodedCanvas, mime, 0.45);
  }

  if (blob.size > LIMITS.maxAssetBytes) {
    throw new Error(
      "This comic page is too detailed to compress safely. Try a lower-resolution copy of the PDF.",
    );
  }

  return { blob, mime, width: encodedCanvas.width, height: encodedCanvas.height };
}
export function dataUrlToBlob(dataUrl: string): { blob: Blob; mime: string } | null {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return null;
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? "image/jpeg";
  try {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { blob: new Blob([bytes], { type: mime }), mime };
  } catch {
    return null;
  }
}
