"use client";

import { useEffect, useRef, useState } from "react";
import { loadPdfJs, type PdfDocument } from "@/lib/scan/pdfjs";

// Read-only PDF viewer. Nothing here is saved: no upload, no database write.
// Pages render on demand, so a long PDF stays light on a phone.

function ViewPage({ pdf, pageNo }: { pdf: PdfDocument; pageNo: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState("2 / 3");

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => setNear(entry.isIntersecting)),
      { rootMargin: "900px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) {
      const el = canvas.current;
      if (el) {
        el.width = 1;
        el.height = 1;
      }
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const page = await pdf.getPage(pageNo);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const maxWidth = Math.min(1100, window.innerWidth * 2);
        const scale = Math.min(2, maxWidth / base.width);
        const viewport = page.getViewport({ scale });
        const target = canvas.current;
        if (!target || cancelled) return;
        target.width = Math.floor(viewport.width);
        target.height = Math.floor(viewport.height);
        setRatio(`${Math.floor(viewport.width)} / ${Math.floor(viewport.height)}`);
        const ctx = target.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, target.width, target.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
      } catch {
        // A single broken page must not stop the rest.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [near, pageNo, pdf]);

  return (
    <div className="vpage" ref={wrap} style={{ aspectRatio: ratio }}>
      <canvas ref={canvas} aria-label={`PDF page ${pageNo}`} />
    </div>
  );
}

export default function PdfViewer({
  file,
  onClose,
  onScan,
  onSavePdf,
}: {
  file: File;
  onClose: () => void;
  onScan: (file: File) => void;
  onSavePdf: (file: File) => void;
}) {
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [error, setError] = useState("");
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const data = await file.arrayBuffer();
        const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
        if (cancelled) return;
        setPdf(doc);
        setPageCount(doc.numPages);
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        setError(
          name === "PasswordException"
            ? "This PDF is password protected."
            : "Could not open this PDF. Try another file.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Read a PDF">
      <div className="rbar">
        <button className="btn icon" onClick={onClose} aria-label="Close the PDF">
          ×
        </button>
        <span className="title">{file.name}</span>
        <button className="btn" onClick={() => onSavePdf(file)}>
          Save original PDF
        </button>
        <button className="btn labelled" onClick={() => onScan(file)}>
          Scan as book
        </button>
      </div>

      <p className="small muted" style={{ padding: "8px 14px 0", margin: 0 }}>
        {pageCount ? `${pageCount} pages. ` : ""}Choose Save original PDF to keep the exact file, or Scan as book to extract text.
      </p>

      {error ? (
        <p className="note error" style={{ margin: 14 }} role="alert">
          {error}
        </p>
      ) : null}

      <div className="vbody">
        {pdf
          ? Array.from({ length: pageCount }, (_, index) => (
              <ViewPage key={index + 1} pdf={pdf} pageNo={index + 1} />
            ))
          : error
            ? null
            : <p className="small muted" style={{ textAlign: "center", padding: 24 }}>Opening…</p>}
      </div>
    </div>
  );
}
