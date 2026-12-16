"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadPdfJs, type PdfDocument } from "@/lib/scan/pdfjs";

type Props = {
  file: File;
  onClose: () => void;
  onScan: (file: File) => void;
  onSavePdf: (file: File) => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export default function PdfViewer({ file, onClose, onScan, onSavePdf }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [pageField, setPageField] = useState("1");
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [viewportWidth, setViewportWidth] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState("");

  const pageCount = pdf?.numPages ?? 0;

  useEffect(() => {
    setPageNo(1);
    setPageField("1");
    setZoom(1);
    setRotation(0);
    setError("");
    setPageError("");
    setPdf(null);
    setLoading(true);

    let cancelled = false;
    let documentRef: PdfDocument | null = null;

    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const data = await file.arrayBuffer();
        if (cancelled) return;
        const loadingTask = pdfjs.getDocument({
          data,
          isEvalSupported: false,
          useSystemFonts: true,
          stopAtErrors: false,
        });
        const document = await loadingTask.promise;
        documentRef = document;
        if (cancelled) {
          await document.destroy?.();
          return;
        }
        if (!document.numPages) throw new Error("This PDF contains no pages.");
        setPdf(document);
        setLoading(false);
      } catch (reason) {
        if (cancelled) return;
        const problem = reason as { name?: string; message?: string };
        const description = String(problem?.message ?? "");
        setError(
          problem?.name === "PasswordException" || /password/i.test(description)
            ? "This PDF is password-protected. Remove its password and upload it again."
            : description && /invalid|format|header|xref|stream/i.test(description)
              ? "PDF.js could not read this file. The saved PDF may be incomplete or damaged."
              : "Could not open this PDF. Check that the original file is a valid PDF, then try again.",
        );
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (documentRef) void documentRef.destroy?.();
    };
  }, [file]);

  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    setPageField(String(pageNo));
  }, [pageNo]);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setDownloadUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel?: () => void } | null = null;

    setRendering(true);
    setPageError("");

    void (async () => {
      try {
        const page = await pdf.getPage(pageNo);
        if (cancelled) return;

        const base = page.getViewport({ scale: 1, rotation });
        const availableWidth = Math.max(280, Math.min(1080, (viewportWidth || window.innerWidth) - 40));
        const fitScale = Math.min(availableWidth / base.width, 1.5);
        const scale = fitScale * zoom;
        const viewport = page.getViewport({ scale, rotation });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.ceil(viewport.width * ratio));
        canvas.height = Math.max(1, Math.ceil(viewport.height * ratio));
        canvas.style.width = `${Math.ceil(viewport.width)}px`;
        canvas.style.height = `${Math.ceil(viewport.height)}px`;

        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("This browser could not create a PDF drawing surface.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
          background: "#ffffff",
          intent: "display",
        });
        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (reason) {
        if (cancelled) return;
        const problem = reason as { name?: string; message?: string };
        if (problem?.name === "RenderingCancelledException") return;
        setPageError(problem?.message || "This page could not be rendered.");
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [pdf, pageNo, zoom, rotation, viewportWidth]);

  const goToPage = useCallback((value: number) => {
    if (!pageCount) return;
    setPageNo(clamp(Math.floor(value) || 1, 1, pageCount));
  }, [pageCount]);

  const submitPage = useCallback(() => {
    const requested = Number(pageField);
    goToPage(Number.isFinite(requested) ? requested : pageNo);
  }, [goToPage, pageField, pageNo]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        setPageNo((current) => clamp(current + 1, 1, pageCount || 1));
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setPageNo((current) => clamp(current - 1, 1, pageCount || 1));
      } else if (event.key === "+" || event.key === "=") {
        setZoom((current) => clamp(Number((current + 0.1).toFixed(2)), 0.5, 2.5));
      } else if (event.key === "-") {
        setZoom((current) => clamp(Number((current - 0.1).toFixed(2)), 0.5, 2.5));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, pageCount]);

  return (
    <div className="viewer pdf-reader" role="dialog" aria-modal="true" aria-label="PDF reader">
      <header className="pdf-reader-head">
        <button className="btn icon" onClick={onClose} aria-label="Close PDF reader" title="Close">×</button>
        <div className="pdf-reader-title" title={file.name}>{file.name}</div>
        <a className="btn" href={downloadUrl || undefined} download={file.name}>Download</a>
      </header>

      <div className="pdf-reader-tools" aria-label="PDF controls">
        <div className="pdf-tool-group">
          <button className="btn" onClick={() => goToPage(1)} disabled={!pdf || pageNo <= 1} title="First page">|‹</button>
          <button className="btn" onClick={() => goToPage(pageNo - 1)} disabled={!pdf || pageNo <= 1} title="Previous page">‹</button>
          <label className="pdf-page-counter">
            <input
              aria-label="Current page"
              type="number"
              min={1}
              max={pageCount || 1}
              value={pageField}
              disabled={!pdf}
              onChange={(event) => setPageField(event.target.value)}
              onBlur={submitPage}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  submitPage();
                  (event.currentTarget as HTMLInputElement).blur();
                }
              }}
            />
            <span>/ {pageCount || "—"}</span>
          </label>
          <button className="btn" onClick={() => goToPage(pageNo + 1)} disabled={!pdf || pageNo >= pageCount} title="Next page">›</button>
          <button className="btn" onClick={() => goToPage(pageCount)} disabled={!pdf || pageNo >= pageCount} title="Last page">›|</button>
        </div>

        <div className="pdf-tool-group">
          <button className="btn" onClick={() => setZoom((value) => clamp(Number((value - 0.1).toFixed(2)), 0.5, 2.5))} disabled={!pdf} title="Zoom out">−</button>
          <span className="pdf-zoom-label">{Math.round(zoom * 100)}%</span>
          <button className="btn" onClick={() => setZoom((value) => clamp(Number((value + 0.1).toFixed(2)), 0.5, 2.5))} disabled={!pdf} title="Zoom in">+</button>
          <button className="btn" onClick={() => setZoom(1)} disabled={!pdf} title="Fit page to width">Fit</button>
          <button className="btn" onClick={() => setRotation((value) => (value + 90) % 360)} disabled={!pdf} title="Rotate clockwise">↻</button>
        </div>
      </div>

      {(loading || error || pageError) ? (
        <div className={error || pageError ? "pdf-reader-message error" : "pdf-reader-message"} role={error || pageError ? "alert" : "status"}>
          {loading ? "Opening PDF…" : error || pageError}
        </div>
      ) : null}

      <main className="pdf-reader-stage" aria-busy={loading || rendering}>
        {pdf && !error ? (
          <div className="pdf-reader-page">
            <canvas ref={canvasRef} aria-label={`Page ${pageNo} of ${pageCount}`} />
            {rendering ? <span className="pdf-render-indicator">Rendering page…</span> : null}
          </div>
        ) : null}
        {loading ? <div className="pdf-reader-placeholder">Preparing your document…</div> : null}
      </main>

      <footer className="pdf-reader-foot">
        <span>{pageCount ? `Page ${pageNo} of ${pageCount}` : file.name}</span>
        <div className="pdf-footer-actions">
          <button className="btn" onClick={() => onSavePdf(file)}>Save original</button>
          <button className="btn primary" onClick={() => onScan(file)}>Scan as book</button>
        </div>
      </footer>
    </div>
  );
}
