"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import Link from "next/link";
import BottomNav from "@/components/BottomNav";
import ScanSheet from "@/components/ScanSheet";
import type { Book } from "@/lib/types";
import type { SavedPdf } from "@/lib/saved-pdf";

const PdfViewer = dynamic(() => import("@/components/PdfViewer"), { ssr: false });

function when(iso: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(then).toLocaleDateString();
}

function percent(book: Book): number {
  if (!book.position || !book.pageCount) return 0;
  return Math.max(0, Math.min(100, Math.round((book.position.p / book.pageCount) * 100)));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function HomeClient({
  initialBooks,
  username,
  openScan,
  warning,
}: {
  initialBooks: Book[];
  username: string;
  openScan?: boolean;
  warning?: string;
}) {
  const router = useRouter();
  const [books, setBooks] = useState<Book[]>(initialBooks);
  const [tab, setTab] = useState<"text" | "comic">("text");
  const [scan, setScan] = useState(Boolean(openScan));
  const [manage, setManage] = useState<Book | null>(null);
  const [rename, setRename] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState("");
  const [pdfNotice, setPdfNotice] = useState("");
  const [openingPdf, setOpeningPdf] = useState<string | null>(null);
  const [savedPdfs, setSavedPdfs] = useState<SavedPdf[]>([]);
  const [viewFile, setViewFile] = useState<File | null>(null);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanMode, setScanMode] = useState<"pdf" | "text">("pdf");
  const viewInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const [booksResult, pdfsResult] = await Promise.allSettled([
      fetch("/api/books", { cache: "no-store" }),
      fetch("/api/saved-pdfs", { cache: "no-store" }),
    ]);
    if (booksResult.status === "fulfilled" && booksResult.value.ok) {
      const data = (await booksResult.value.json()) as { books?: Book[] };
      if (Array.isArray(data.books)) setBooks(data.books);
    }
    if (pdfsResult.status === "fulfilled" && pdfsResult.value.ok) {
      const data = (await pdfsResult.value.json()) as { pdfs?: SavedPdf[] };
      if (Array.isArray(data.pdfs)) setSavedPdfs(data.pdfs);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (openScan) {
      setScan(true);
      router.replace("/home", { scroll: false });
    }
  }, [openScan, router]);

  function openManage(book: Book) {
    setManage(book);
    setRename(book.title);
    setConfirmDelete(false);
    setMessage("");
  }

  async function saveTitle() {
    if (!manage || busy) return;
    const title = rename.trim();
    if (!title || title === manage.title) {
      setManage(null);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/books/${manage.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (!res.ok) throw new Error("rename");
      setBooks((list) => list.map((b) => (b.id === manage.id ? { ...b, title } : b)));
      setManage(null);
    } catch {
      setMessage("Could not rename this book.");
    } finally {
      setBusy(false);
    }
  }

  async function openSavedPdf(pdf: SavedPdf) {
    if (openingPdf) return;
    setOpeningPdf(pdf.id);
    setPdfNotice("");
    try {
      const response = await fetch(`/api/saved-pdfs/${pdf.id}`, { cache: "no-store" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Could not load this PDF (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      if (blob.size !== pdf.sizeBytes || blob.size < 5) {
        throw new Error(`The saved PDF is incomplete: expected ${formatBytes(pdf.sizeBytes)}, received ${formatBytes(blob.size)}.`);
      }
      const header = await blob.slice(0, 1024).text();
      if (!header.includes("%PDF-")) throw new Error("The saved file does not contain a valid PDF header.");
      setViewFile(new File([blob], pdf.filename, { type: "application/pdf" }));
    } catch (reason) {
      setPdfNotice(reason instanceof Error ? reason.message : "Could not open this saved PDF.");
    } finally {
      setOpeningPdf(null);
    }
  }

  async function removeSavedPdf(pdf: SavedPdf) {
    if (!window.confirm(`Delete "${pdf.filename}" from your saved PDFs?`)) return;
    try {
      const res = await fetch(`/api/saved-pdfs/${pdf.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete");
      setSavedPdfs((list) => list.filter((item) => item.id !== pdf.id));
      setPdfNotice("");
    } catch {
      setPdfNotice("Could not delete this PDF.");
    }
  }

  async function removeBook() {
    if (!manage || busy) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/books/${manage.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete");
      setBooks((list) => list.filter((b) => b.id !== manage.id));
      setManage(null);
    } catch {
      setMessage("Could not delete this book.");
    } finally {
      setBusy(false);
    }
  }

  const texts = useMemo(() => books.filter((b) => b.kind === "text"), [books]);
  const comics = useMemo(() => books.filter((b) => b.kind === "comic"), [books]);
  const shown = tab === "text" ? texts : comics;

  const continueBook = useMemo(() => {
    const started = books.filter((b) => b.position && b.position.p > 1);
    const pool = started.length ? started : books;
    return pool[0] ?? null;
  }, [books]);

  return (
    <>
      <div className="appbar">
        <span className="brand">
          <span className="dot" aria-hidden="true" />
          Nightiex
        </span>
        <span className="spacer" />
        <Link className="btn" href="/account">
          {username}
        </Link>
      </div>

      <main className="wrap page">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
          <h1 style={{ margin: 0 }}>Library</h1>
          <button className="btn primary" onClick={() => setScan(true)}>
            Add PDFs
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 0 }}>
          {books.length
            ? `${books.length} ${books.length === 1 ? "item" : "items"} in your scanned library, plus ${savedPdfs.length} original PDF${savedPdfs.length === 1 ? "" : "s"}.`
            : savedPdfs.length
              ? `${savedPdfs.length} original PDF${savedPdfs.length === 1 ? "" : "s"} saved. Add another PDF to scan or store unchanged.`
              : "Save original PDFs unchanged, or scan them into adjustable text and comics."}
        </p>

        {warning ? (
          <p className="note error small" role="alert">
            {warning}
          </p>
        ) : null}

        <input
          ref={viewInput}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setViewFile(file);
            e.target.value = "";
          }}
        />
        <button className="btn block ghost" onClick={() => viewInput.current?.click()}>
          Open a PDF to read
        </button>
        <p className="small muted" style={{ marginTop: 6 }}>
          Open a PDF to read it, save the original file unchanged, or scan it into a reflowable book.
        </p>

        {pdfNotice ? <p className="note error small" role="alert">{pdfNotice}</p> : null}

        {savedPdfs.length ? (
          <section className="stack" style={{ marginTop: 22 }}>
            <h2>Saved original PDFs</h2>
            {savedPdfs.map((pdf) => (
              <div className="bookrow" key={pdf.id}>
                <div
                  className="card"
                  role="button"
                  tabIndex={0}
                  aria-label={`Read ${pdf.filename}; double-click to open in Nightiex`}
                  aria-busy={openingPdf === pdf.id}
                  onDoubleClick={() => void openSavedPdf(pdf)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      void openSavedPdf(pdf);
                    }
                  }}
                  style={{ paddingRight: 12, cursor: "pointer" }}
                  title="Double-click to read this saved PDF"
                >
                  <h3>{pdf.filename}</h3>
                  <div className="meta">
                    <span>Original PDF</span>
                    <span>·</span>
                    <span>{formatBytes(pdf.sizeBytes)}</span>
                    <span>·</span>
                    <span>{when(pdf.createdAt)}</span>
                    <span>·</span>
                    <span>{openingPdf === pdf.id ? "Opening…" : "Double-click to read"}</span>
                  </div>
                </div>
                <button className="btn primary" onClick={() => void openSavedPdf(pdf)} disabled={openingPdf !== null}>
                  {openingPdf === pdf.id ? "Opening…" : "Read"}
                </button>
                <a className="btn" href={`/api/saved-pdfs/${pdf.id}`}>
                  Download
                </a>
                <button
                  className="btn icon"
                  aria-label={`Delete ${pdf.filename}`}
                  onClick={() => void removeSavedPdf(pdf)}
                >
                  ×
                </button>
              </div>
            ))}
          </section>
        ) : null}

        {continueBook ? (
          <Link
            href={`/read/${continueBook.id}`}
            className="card"
            style={{ borderColor: "#33465a", background: "#141b22" }}
          >
            <div className="meta" style={{ marginBottom: 6 }}>
              <span className="badge" style={{ color: "#8ecbff", borderColor: "#33465a" }}>
                Continue reading
              </span>
            </div>
            <h3>{continueBook.title}</h3>
            <div className="meta">
              <span>{continueBook.kind === "comic" ? "Comic" : "Book"}</span>
              <span>·</span>
              <span>
                {continueBook.position ? `Page ${continueBook.position.p}` : "New"} of{" "}
                {continueBook.pageCount}
              </span>
              {continueBook.lastOpenedAt ? <span>· {when(continueBook.lastOpenedAt)}</span> : null}
            </div>
            <div className="progress">
              <i style={{ width: `${percent(continueBook)}%` }} />
            </div>
          </Link>
        ) : null}

        <div className="seg" role="tablist" aria-label="Library sections" style={{ margin: "16px 0 12px" }}>
          <button
            role="tab"
            aria-selected={tab === "text"}
            onClick={() => setTab("text")}
          >
            Books ({texts.length})
          </button>
          <button
            role="tab"
            aria-selected={tab === "comic"}
            onClick={() => setTab("comic")}
          >
            Comics ({comics.length})
          </button>
        </div>

        {shown.length ? (
          shown.map((book) => (
            <div className="bookrow" key={book.id}>
              <Link href={`/read/${book.id}`} className="card" style={{ paddingRight: 56 }}>
                <h3>{book.title}</h3>
                <div className="meta">
                  <span>{book.kind === "comic" ? "Comic" : "Book"}</span>
                  <span>·</span>
                  <span>{book.pageCount} pages</span>
                  {book.lastOpenedAt ? <span>· {when(book.lastOpenedAt)}</span> : <span>· new</span>}
                </div>
                <div className="progress">
                  <i style={{ width: `${percent(book)}%` }} />
                </div>
              </Link>
              <button
                className="btn icon bookmenu"
                aria-label={`Rename or delete ${book.title}`}
                onClick={() => openManage(book)}
              >
                ⋯
              </button>
            </div>
          ))
        ) : (
          <div className="empty">
            <b>{tab === "text" ? "No books yet" : "No comics yet"}</b>
            <span className="small">
              {tab === "text"
                ? "Scan a PDF as Book (text) to see it here."
                : "Scan a comic PDF or a set of images to see it here."}
            </span>
            <button className="btn" onClick={() => setScan(true)}>
              Scan something
            </button>
          </div>
        )}
      </main>

      <BottomNav active="home" />

      {manage ? (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setManage(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Book options">
            <div className="sheet-head">
              <span className="sheet-title">{manage.title}</span>
              <button className="btn" onClick={() => setManage(null)}>
                Close
              </button>
            </div>

            <label className="field">
              <span>Title</span>
              <input
                className="input"
                value={rename}
                onChange={(e) => setRename(e.target.value)}
                maxLength={300}
              />
            </label>
            <button className="btn primary block" onClick={saveTitle} disabled={busy}>
              Save title
            </button>

            <button
              className="btn danger block"
              style={{ marginTop: 18 }}
              onClick={removeBook}
              disabled={busy}
            >
              {confirmDelete ? "Tap again to delete for good" : "Delete this book and its data"}
            </button>
            <p className="small muted">
              This removes the scanned pages, images and bookmarks of this book only.
            </p>
            {message ? (
              <p className="note error small" role="alert">
                {message}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {scan ? (
        <ScanSheet
          key={`${scanFile?.name ?? "empty"}:${scanMode}`}
          initialFiles={scanFile ? [scanFile] : undefined}
          initialMode={scanFile ? scanMode : undefined}
          onClose={() => {
            setScan(false);
            setScanFile(null);
            setScanMode("pdf");
          }}
          onSaved={() => {
            void refresh();
          }}
        />
      ) : null}

      {viewFile ? (
        <PdfViewer
          file={viewFile}
          onClose={() => setViewFile(null)}
          onScan={(file) => {
            setViewFile(null);
            setScanFile(file);
            setScanMode("text");
            setScan(true);
          }}
          onSavePdf={(file) => {
            setViewFile(null);
            setScanFile(file);
            setScanMode("pdf");
            setScan(true);
          }}
        />
      ) : null}
    </>
  );
}
