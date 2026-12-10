"use client";

// PDF.js is loaded only when a page actually needs it, and never on the server.

type PdfLoadingTask = {
  promise: Promise<PdfDocument>;
  destroy?: () => Promise<void>;
};

type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (options: Record<string, unknown>) => PdfLoadingTask;
  OPS: Record<string, number>;
};

export interface PdfDocument {
  numPages: number;
  getPage: (n: number) => Promise<PdfPage>;
}

export interface PdfPage {
  getViewport: (options: { scale: number }) => { width: number; height: number };
  getTextContent: () => Promise<{ items: unknown[] }>;
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  render: (options: Record<string, unknown>) => { promise: Promise<void> };
  commonObjs: { has: (name: string) => boolean; get: (name: string) => unknown };
  objs: { get: (name: string, cb: (value: unknown) => void) => void };
  cleanup?: () => void;
}

export interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height?: number;
  fontName: string;
}

let loader: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  if (!loader) {
    loader = import("pdfjs-dist/legacy/build/pdf")
      .then((mod) => {
        const pdfjs = ((mod as unknown as { default?: PdfJs }).default ?? mod) as unknown as PdfJs;
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
        return pdfjs;
      })
      .catch((error) => {
        // Do not memoize a rejected dynamic import. A transient chunk/network
        // failure must not make every later PDF fail in this browser tab.
        loader = null;
        throw error;
      });
  }
  return loader;
}

export function isPdfFile(file: File): boolean {
  return /\.pdf$/i.test(file.name) || file.type === "application/pdf";
}

export async function openPdf(
  file: File,
): Promise<{ pdf: PdfDocument; pdfjs: PdfJs; close: () => Promise<void> }> {
  const pdfjs = await loadPdfJs();
  const data = await file.arrayBuffer();
  let task: PdfLoadingTask | null = null;

  try {
    task = pdfjs.getDocument({ data, isEvalSupported: false });
    const pdf = await task.promise;
    return {
      pdf,
      pdfjs,
      close: async () => {
        await task?.destroy?.();
      },
    };
  } catch (error) {
    // Release the worker/loading task on malformed or unsupported files.
    try {
      await task?.destroy?.();
    } catch {
      // Preserve the original PDF.js error.
    }
    throw error;
  }
}
