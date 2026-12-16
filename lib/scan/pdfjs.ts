"use client";

// PDF.js is loaded only when a document needs to be opened in the browser.

type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (options: Record<string, unknown>) => {
    promise: Promise<PdfDocument>;
    destroy?: () => Promise<void>;
  };
  OPS: Record<string, number>;
};

export interface PdfDocument {
  numPages: number;
  getPage: (n: number) => Promise<PdfPage>;
  destroy?: () => Promise<void>;
}

export interface PdfPage {
  getViewport: (options: { scale: number; rotation?: number }) => {
    width: number;
    height: number;
  };
  getTextContent: () => Promise<{ items: PdfTextItem[] }>;
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  render: (options: Record<string, unknown>) => {
    promise: Promise<void>;
    cancel?: () => void;
  };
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
    loader = import("pdfjs-dist/legacy/build/pdf").then((mod) => {
      const pdfjs = ((mod as unknown as { default?: PdfJs }).default ?? mod) as unknown as PdfJs;
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
      return pdfjs;
    }).catch((error) => {
      loader = null;
      throw error;
    });
  }
  return loader;
}

export function isPdfFile(file: File): boolean {
  return /\.pdf$/i.test(file.name) || file.type === "application/pdf";
}

export async function openPdf(file: File): Promise<{ pdf: PdfDocument; pdfjs: PdfJs }> {
  const pdfjs = await loadPdfJs();
  const data = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  return { pdf, pdfjs };
}
