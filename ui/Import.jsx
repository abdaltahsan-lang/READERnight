"use client";

import { useRef, useState } from "react";
import { api, langs, msg } from "./client";

const MAX_FILE_BYTES = 96 * 1024 * 1024;
const MAX_PAGES = 1000;
const SUPPORTED = new Set(["pdf", "cbz", "png", "jpg", "jpeg", "webp"]);

function extension(file) {
  return String(file.name || "").split(".").pop().toLowerCase();
}

function baseName(name) {
  return name.replace(/\.[^.]+$/, "").trim() || "Untitled";
}

function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

async function groupLooseImages(files) {
  const images = files.filter(file => ["png", "jpg", "jpeg", "webp"].includes(extension(file)));
  if (images.length < 2) return files;
  if (images.length > MAX_PAGES) throw new Error("A comic can contain up to " + MAX_PAGES + " pages.");
  const size = images.reduce((total, file) => total + file.size, 0);
  if (size > MAX_FILE_BYTES) throw new Error("The selected images exceed the 96 MiB comic limit.");

  const JSZip = (await import("jszip")).default;
  const archive = new JSZip();
  images.sort((a, b) => naturalCompare(a.name, b.name));
  images.forEach((file, index) => {
    const suffix = extension(file);
    archive.file(String(index + 1).padStart(5, "0") + "." + suffix, file);
  });
  const blob = await archive.generateAsync({ type: "blob", compression: "STORE" });
  if (blob.size > MAX_FILE_BYTES) throw new Error("The combined comic exceeds the 96 MiB upload limit.");
  const title = baseName(images[0].name) + (images.length > 1 ? " + " + (images.length - 1) + " more" : "");
  const comic = new File([blob], title + ".cbz", { type: "application/zip" });
  return files.filter(file => !images.includes(file)).concat(comic);
}

export default function Import({ refresh, notify }) {
  const [treatment, setTreatment] = useState("auto");
  const [lang, setLang] = useState("eng");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState([]);
  const input = useRef(null);
  const running = useRef(false);

  function line(value) {
    setLog(old => [...old.slice(-14), value]);
  }

  async function queueFile(file) {
    const fmt = extension(file);
    if (!SUPPORTED.has(fmt)) throw new Error("Use PDF, CBZ, PNG, JPEG or WebP.");
    if (!file.size || file.size > MAX_FILE_BYTES) throw new Error("Files must be between 1 byte and 96 MiB.");

    const selectedLang = lang === "eng" && /bangla|বাংলা/i.test(file.name) ? "ben" : lang;
    const job = await api("new", {
      fmt,
      treatment,
      lang: selectedLang,
      title: baseName(file.name),
      size: file.size
    });

    try {
      line("Uploading " + file.name + " to private storage…");
      const form = new FormData();
      Object.entries(job.form.fields || {}).forEach(([key, value]) => form.append(key, value));
      form.append("file", file, file.name);

      const response = await fetch(job.form.url, { method: "POST", body: form });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error("Private storage rejected the upload (" + response.status + "). " + detail.slice(0, 180));
      }

      await api("uploaded", { id: job.id });
      line(file.name + ": queued for server-side OCR and page processing.");
    } catch (error) {
      try { await api("delete", { id: job.id }); } catch {}
      throw error;
    }
  }

  async function run(list) {
    const selected = Array.from(list || []);
    if (!selected.length || running.current) return;

    running.current = true;
    setBusy(true);
    setLog([]);

    try {
      const accepted = [];
      for (const file of selected) {
        if (!SUPPORTED.has(extension(file))) {
          line(file.name + ": unsupported format. Use PDF, CBZ, PNG, JPEG or WebP.");
        } else if (file.size > MAX_FILE_BYTES) {
          line(file.name + ": exceeds the 96 MiB file limit.");
        } else {
          accepted.push(file);
        }
      }

      const files = await groupLooseImages(accepted);
      for (const file of files) {
        try {
          await queueFile(file);
        } catch (error) {
          line(file.name + ": " + msg(error));
        }
        await refresh();
      }
    } catch (error) {
      notify(msg(error));
    } finally {
      running.current = false;
      setBusy(false);
      await refresh();
    }
  }

  return (
    <section className="panel">
      <p className="eyebrow">Import</p>
      <h2>Add books, documents and comics</h2>
      <p>PDFs, CBZ archives and images are uploaded to private temporary storage. The Nightiex OCR worker extracts text, recognizes scanned pages and comic dialogue, then saves the processed pages. The original PDF is removed after processing.</p>
      <div className="tools">
        <label>
          Interpretation
          <select value={treatment} disabled={busy} onChange={event => setTreatment(event.target.value)}>
            <option value="auto">Auto detect</option>
            <option value="text">Document</option>
            <option value="comic">Comic or manga</option>
          </select>
        </label>
        <label>
          OCR language
          <select value={lang} disabled={busy} onChange={event => setLang(event.target.value)}>
            {langs.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <button
        className="drop"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); run(event.dataTransfer.files); }}
      >
        {busy ? "Uploading to the OCR queue…" : "Choose files or drop them here"}
      </button>
      <input
        hidden
        ref={input}
        multiple
        type="file"
        accept=".pdf,.cbz,.png,.jpg,.jpeg,.webp"
        onChange={event => { run(event.target.files); event.target.value = ""; }}
      />
      {log.length > 0 && <ul className="log" aria-live="polite">{log.map((entry, index) => <li key={index}>{entry}</li>)}</ul>}
    </section>
  );
}
