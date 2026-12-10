"use client";

import type { BookKind } from "@/lib/types";
import type { EncodedImage } from "./image";

const ATTEMPTS = 3;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function send(url: string, init: RequestInit, attempts = ATTEMPTS): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, init);
      // Return 4xx immediately. Retry transient server failures, but return the
      // final response so callers can display the API's actual error message.
      if (res.ok || (res.status >= 400 && res.status < 500)) return res;
      lastError = new Error("Server error " + res.status);
      if (attempt === attempts) return res;
      try {
        await res.body?.cancel();
      } catch {
        // Ignore errors while discarding a retry response.
      }
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) await wait(500 * attempt);
  }
  throw lastError instanceof Error ? lastError : new Error("Upload failed.");
}

async function readError(res: Response, fallback: string): Promise<never> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(data.error || `${fallback} (HTTP ${res.status}).`);
}

export async function createBook(
  title: string,
  kind: BookKind,
  pageCount: number,
): Promise<string> {
  const res = await send("/api/books", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, kind, pageCount }),
  });
  if (!res.ok) await readError(res, "Could not create the book.");
  const data = (await res.json()) as { book?: { id?: string } };
  const id = data.book?.id;
  if (!id) throw new Error("The server did not return a book id.");
  return id;
}

export async function savePages(
  bookId: string,
  pages: Array<{ pageNo: number; data: unknown }>,
): Promise<void> {
  if (!pages.length) return;
  const res = await send(`/api/books/${bookId}/pages`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pages }),
  });
  if (!res.ok) await readError(res, "Could not save a page.");
}

export async function saveAsset(
  bookId: string,
  pageNo: number,
  image: EncodedImage,
): Promise<string> {
  const res = await send(`/api/books/${bookId}/assets?page=${pageNo}`, {
    method: "POST",
    headers: { "Content-Type": image.mime },
    body: image.blob,
  });
  if (!res.ok) await readError(res, `Could not save the image on page ${pageNo}.`);
  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new Error("The server did not return an image id.");
  return data.id;
}

export async function deleteBook(bookId: string): Promise<void> {
  try {
    await send(`/api/books/${bookId}`, { method: "DELETE" });
  } catch {
    // Best effort cleanup.
  }
}
