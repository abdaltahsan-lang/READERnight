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

  while (blob.size > LIMITS.maxAssetBytes && q > 0.45) {
    q = Math.round((q - 0.08) * 100) / 100;
    blob = await canvasToBlob(base, mime, q);
  }

  // Still too big: shrink the pixels, not just the quality.
  let width = base.width;
  let height = base.height;
  while (blob.size > LIMITS.maxAssetBytes && width > 420) {
    width = Math.round(width * 0.82);
    height = Math.round((height * width) / base.width);
    const small = document.createElement("canvas");
    small.width = width;
    small.height = height;
    const ctx = small.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(base, 0, 0, width, height);
    blob = await canvasToBlob(small, mime, Math.max(0.5, q));
  }

  return { blob, mime, width, height };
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
