"use client";

let webpSupport: boolean | null = null;

// Vercel Functions have a 4.5 MB request-body ceiling on this project tier.
// This is a transport safeguard, not a per-user storage quota.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_COMIC_IMAGE_EDGE = 1600;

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

function resizeCanvas(source: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.floor(source.width * scale));
  out.height = Math.max(1, Math.floor(source.height * scale));
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("Could not resize this page image.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

/**
 * Comic pages are capped at 1600px on their longest edge before upload for HD-sized reading.
 * This is a proportional resize and WebP encode only; white page areas and
 * white speech bubbles are not masked, thresholded, or removed.
 */
export async function encodeCanvas(
  source: HTMLCanvasElement,
  quality = 0.82,
): Promise<EncodedImage> {
  const longestEdge = Math.max(source.width, source.height);
  let canvas =
    longestEdge > MAX_COMIC_IMAGE_EDGE
      ? resizeCanvas(source, MAX_COMIC_IMAGE_EDGE / longestEdge)
      : source;

  const mime = supportsWebp() ? "image/webp" : "image/jpeg";
  let q = quality;
  let blob = await canvasToBlob(canvas, mime, q);

  while (blob.size > MAX_UPLOAD_BYTES && q > 0.64) {
    q = Math.max(0.64, Math.round((q - 0.08) * 100) / 100);
    blob = await canvasToBlob(canvas, mime, q);
  }

  while (blob.size > MAX_UPLOAD_BYTES && Math.max(canvas.width, canvas.height) > 256) {
    canvas = resizeCanvas(canvas, 0.85);
    blob = await canvasToBlob(canvas, mime, 0.64);
  }

  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error("This page image exceeds the hosting upload limit even after compression.");
  }

  return { blob, mime, width: canvas.width, height: canvas.height };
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
