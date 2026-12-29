export const MAX_SAVED_PDF_BYTES = 96 * 1024 * 1024;
export const SAVED_PDF_CHUNK_BYTES = 3 * 1024 * 1024;

export interface SavedPdf {
  id: string;
  filename: string;
  sizeBytes: number;
  createdAt: string;
  readerBookId?: string | null;
  hasCover?: boolean;
  coverWidth?: number | null;
  coverHeight?: number | null;
}

export function savedPdfChunkCount(sizeBytes: number): number {
  return Math.ceil(sizeBytes / SAVED_PDF_CHUNK_BYTES);
}

export function cleanPdfFilename(value: unknown): string {
  let filename = typeof value === "string" ? value : "";
  filename = filename
    .normalize("NFKC")
    .replace(/[\\/\u0000-\u001f\u007f]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 180);
  if (!filename) filename = "document.pdf";
  if (!/\.pdf$/i.test(filename)) filename += ".pdf";
  return filename;
}
