"use client";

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

/** Encodes at the source canvas dimensions; there is no application image-size quota. */
export async function encodeCanvas(
  source: HTMLCanvasElement,
  quality = 0.92,
): Promise<EncodedImage> {
  const mime = supportsWebp() ? "image/webp" : "image/jpeg";
  const blob = await canvasToBlob(source, mime, quality);
  return { blob, mime, width: source.width, height: source.height };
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
