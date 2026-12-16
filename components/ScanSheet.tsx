"use client";

import { useEffect, useRef, useState } from "react";
import { runScan } from "@/lib/scan/run";
import { saveOriginalPdf } from "@/lib/scan/pdfUpload";
import type { BookKind } from "@/lib/types";

type Status = "queued" | "scanning" | "done" | "failed";

interface QueueItem {
  id: string;
  files: File[];
  label: string;
  kind: "pdf" | BookKind;
  status: Status;
  page: number;
  total: number;
  error?: string;
}

let counter = 0;

function isPdf(file: File): boolean {
  return /\.pdf$/i.test(file.name) || file.type === "application/pdf";
}

export default function ScanSheet({
  onClose,
  onSaved,
  initialFiles,
  initialMode,
}: {
  onClose: () => void;
  onSaved: () => void;
  initialFiles?: File[];
  initialMode?: "pdf" | "text";
}) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [includeImages, setIncludeImages] = useState(true);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const runningRef = useRef(false);

  function patch(id: string, change: Partial<QueueItem>) {
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }

  useEffect(() => {
    if (initialFiles?.length) addFiles(initialFiles, initialMode ?? "pdf");
    // Track the File object rather than the temporary array created by the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles?.[0], initialMode]);

  function addFiles(files: FileList | File[] | null, pdfMode: "pdf" | "text" = "pdf") {
    if (!files || !files.length) return;
    const next: QueueItem[] = [];
    const images: File[] = [];

    for (const file of Array.from(files)) {
      if (isPdf(file)) {
        counter += 1;
        next.push({
          id: `q${counter}`,
          files: [file],
          label: file.name.replace(/\.pdf$/i, ""),
          kind: pdfMode,
          status: "queued",
          page: 0,
          total: 0,
        });
      } else if (file.type.startsWith("image/")) {
        images.push(file);
      }
    }

    if (images.length) {
      counter += 1;
      const sorted = images.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      next.push({
        id: `q${counter}`,
        files: sorted,
        label:
          sorted.length === 1
            ? sorted[0].name.replace(/\.[^.]+$/, "")
            : `${sorted[0].name.replace(/\.[^.]+$/, "")} + ${sorted.length - 1} more images`,
        kind: "comic",
        status: "queued",
        page: 0,
        total: sorted.length,
      });
    }

    if (!next.length) {
      setNotice("Choose PDF files or images.");
      return;
    }
    setNotice("");
    setItems((list) => [...list, ...next]);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function start() {
    if (runningRef.current) return;
    const order = items.filter((item) => item.status === "queued" || item.status === "failed");
    if (!order.length) return;

    runningRef.current = true;
    setRunning(true);
    setNotice("");
    let savedAny = false;

    for (const item of order) {
      patch(item.id, { status: "scanning", page: 0, error: undefined });
      let done = { page: 0, total: item.total };
      try {
        if (item.kind === "pdf") {
          await saveOriginalPdf(item.files[0], (page, total) => {
            done = { page, total };
            patch(item.id, { page, total });
          });
        } else {
          await runScan(item.files, {
            kind: item.kind,
            includeImages,
            onProgress: (page, total) => {
              done = { page, total };
              patch(item.id, { page, total });
            },
          });
        }
        patch(item.id, { status: "done", ...done });
        savedAny = true;
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : "Could not scan this file.";
        patch(item.id, { status: "failed", error: message });
      }
    }

    runningRef.current = false;
    setRunning(false);
    if (savedAny) onSaved();
  }

  const pending = items.filter((i) => i.status === "queued" || i.status === "failed").length;
  const finished = items.filter((i) => i.status === "done").length;

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Scan PDFs">
        <div className="sheet-head">
          <span className="sheet-title">Add PDFs to your library</span>
          <button className="btn" onClick={onClose} disabled={running}>
            Close
          </button>
        </div>

        <p className="small muted">
          Save a PDF unchanged, extract selectable text into a reflowable book, or turn it into a
          comic. Saving as PDF preserves the original file bytes.
        </p>

        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf,image/*"
          multiple
          hidden
          onChange={(e) => addFiles(e.target.files)}
        />

        <button
          className="dropzone"
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={running}
        >
          <b>Choose PDFs</b>
          <small>or comic images. You can pick more than one.</small>
        </button>

        {notice ? <p className="note" style={{ marginTop: 10 }}>{notice}</p> : null}

        {items.length ? (
          <div style={{ marginTop: 14 }}>
            {items.map((item) => (
              <div className="queue-item" key={item.id}>
                <div className="qhead">
                  <div className="qname">
                    {item.label}
                    <div className="meta" style={{ marginTop: 4 }}>
                      <span>{item.kind === "pdf" ? "Original PDF" : item.files.length > 1 ? `${item.files.length} images` : isPdf(item.files[0]) ? "PDF" : "Image"}</span>
                      <span className={`status ${item.status}`}>
                        {item.status === "queued" ? "Queued" : null}
                        {item.status === "scanning"
                          ? item.total
                            ? item.kind === "pdf"
                              ? `Saving PDF · ${item.page}/${item.total} parts`
                              : `Scanning ${item.page}/${item.total}`
                            : item.kind === "pdf" ? "Preparing PDF…" : "Scanning…"
                          : null}
                        {item.status === "done" ? item.kind === "pdf" ? "Original PDF saved" : `Saved · ${item.total || item.page} pages` : null}
                        {item.status === "failed" ? "Failed" : null}
                      </span>
                    </div>
                  </div>
                  {item.status === "queued" || item.status === "failed" ? (
                    <button
                      className="btn icon"
                      aria-label="Remove from queue"
                      onClick={() => setItems((list) => list.filter((x) => x.id !== item.id))}
                      disabled={running}
                    >
                      ×
                    </button>
                  ) : null}
                </div>

                {item.status === "queued" || item.status === "failed" ? (
                  <div className="seg" style={{ marginTop: 10 }} role="group" aria-label="Save or scan">
                    {item.files.every(isPdf) ? (
                      <button
                        type="button"
                        aria-selected={item.kind === "pdf"}
                        onClick={() => patch(item.id, { kind: "pdf" })}
                      >
                        Save PDF
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-selected={item.kind === "text"}
                      disabled={item.files.some((f) => !isPdf(f))}
                      onClick={() => patch(item.id, { kind: "text" })}
                    >
                      Book (text)
                    </button>
                    <button
                      type="button"
                      aria-selected={item.kind === "comic"}
                      onClick={() => patch(item.id, { kind: "comic" })}
                    >
                      Comic
                    </button>
                  </div>
                ) : null}

                {item.error ? (
                  <p className="note error small" style={{ marginTop: 8 }}>
                    {item.error}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ marginTop: 14 }}>
            <b>Nothing queued yet</b>
            <span className="small">Choose PDFs to start.</span>
          </div>
        )}

        <label className="check">
          <input
            type="checkbox"
            checked={includeImages}
            onChange={(e) => setIncludeImages(e.target.checked)}
            disabled={running}
          />
          Include images and tables (slower)
        </label>

        <button
          className="btn primary block"
          onClick={start}
          disabled={running || pending === 0}
        >
          {running
            ? "Saving…"
            : pending
              ? `Save ${pending} file${pending === 1 ? "" : "s"}`
              : finished
                ? "All files saved"
                : "Save"}
        </button>
      </div>
    </div>
  );
}
