"use client";

import { MAX_SAVED_PDF_BYTES, SAVED_PDF_CHUNK_BYTES } from "@/lib/saved-pdf";

const ATTEMPTS = 3;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readError(res: Response, fallback: string): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error || fallback);
}

async function requestJson<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) await readError(res, fallback);
  return (await res.json()) as T;
}

export async function saveOriginalPdf(
  file: File,
  onProgress?: (completedChunks: number, totalChunks: number) => void,
): Promise<void> {
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
    throw new Error("Choose a PDF file.");
  }
  if (file.size < 5 || file.size > MAX_SAVED_PDF_BYTES) {
    throw new Error(`PDFs must be 96 MiB or smaller.`);
  }
  const header = await file.slice(0, 1024).text();
  if (!header.includes("%PDF-")) {
    throw new Error("This file does not have a valid PDF header.");
  }

  const prepared = await requestJson<{ id: string; chunkBytes: number; chunkCount: number }>(
    "/api/saved-pdfs",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name, sizeBytes: file.size }),
    },
    "Could not prepare this PDF for saving.",
  );
  const chunkBytes = Math.min(SAVED_PDF_CHUNK_BYTES, prepared.chunkBytes);
  if (!prepared.id || chunkBytes <= 0 || prepared.chunkCount !== Math.ceil(file.size / chunkBytes)) {
    throw new Error("The server returned an invalid PDF upload plan.");
  }

  try {
    for (let chunkNo = 0; chunkNo < prepared.chunkCount; chunkNo++) {
      const start = chunkNo * chunkBytes;
      const chunk = file.slice(start, Math.min(file.size, start + chunkBytes));
      let lastError: Error | null = null;

      let uploaded = false;
      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        let response: Response | null = null;
        try {
          response = await fetch(`/api/saved-pdfs/${prepared.id}/chunks/${chunkNo}`, {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: chunk,
          });
        } catch (error) {
          lastError = error instanceof Error ? error : new Error("PDF upload failed.");
        }

        if (response?.ok) {
          uploaded = true;
          lastError = null;
          break;
        }

        if (response) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          lastError = new Error(body.error || `PDF upload failed on part ${chunkNo + 1}.`);
          const retryable = response.status >= 500 || [408, 425, 429].includes(response.status);
          if (!retryable || attempt === ATTEMPTS) throw lastError;
        } else if (attempt === ATTEMPTS) {
          throw lastError ?? new Error("PDF upload failed.");
        }

        await wait(500 * attempt);
      }

      if (!uploaded) throw lastError ?? new Error(`PDF part ${chunkNo + 1} could not be uploaded.`);
      onProgress?.(chunkNo + 1, prepared.chunkCount);
    }

    await requestJson<{ complete: boolean }>(
      `/api/saved-pdfs/${prepared.id}/complete`,
      { method: "POST" },
      "Could not finish saving this PDF.",
    );
  } catch (error) {
    await fetch(`/api/saved-pdfs/${prepared.id}`, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}
