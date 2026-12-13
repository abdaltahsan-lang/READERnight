"use client";
import { useRef, useState } from "react";
import { api, langs, msg } from "./client";

export default function Import({ refresh, notify }) {
  const [treatment, setTreatment] = useState("auto");
  const [lang, setLang] = useState("eng");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState([]);
  const input = useRef(null);

  function line(value) {
    setLog(old => [...old.slice(-18), value]);
  }

  async function packImages(files) {
    const images = files.filter(f => /\.(png|jpe?g|webp)$/i.test(f.name));
    if (images.length <= 1) return files;
    const total = images.reduce((n, f) => n + f.size, 0);
    if (total > 96 * 1024 * 1024) {
      line("Loose images exceed 96 MiB; import fewer at once.");
      return files.filter(f => !images.includes(f));
    }
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    for (const [i, f] of images.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).entries()) {
      zip.file(`${String(i + 1).padStart(5, "0")}.${f.name.split(".").pop()}`, f);
    }
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    const name = images[0].name.replace(/\.[^.]+$/, "") + ".cbz";
    return [...files.filter(f => !images.includes(f)), new File([blob], name, { type: "application/zip" })];
  }

  async function run(list) {
    let files = [...list];
    if (!files.length || busy) return;
    setBusy(true);
    setLog([]);
    try {
      files = await packImages(files);
      for (const file of files) {
        try {
          const fmt = file.name.split(".").pop().toLowerCase();
          if (!["pdf", "cbz", "png", "jpg", "jpeg", "webp"].includes(fmt)) throw new Error("Unsupported format. Use PDF, CBZ, PNG, JPEG or WebP.");
          line(`Uploading ${file.name}…`);
          const job = await api("new", { fmt, treatment, lang, title: file.name.replace(/\.[^.]+$/, ""), size: file.size });
          const form = new FormData();
          Object.entries(job.form.fields).forEach(([k, v]) => form.append(k, v));
          form.append("file", file);
          const uploaded = await fetch(job.form.url, { method: "POST", body: form });
          if (!uploaded.ok) throw new Error("Storage rejected the upload. Check bucket CORS and credentials.");
          await api("uploaded", { id: job.id });
          line(`${file.name}: queued for processing.`);
          await refresh();
        } catch (e) {
          line(`${file.name}: ${msg(e)}`);
        }
      }
    } catch (e) {
      notify(msg(e));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  return (
    <section className="panel">
      <p className="eyebrow">Import</p>
      <h2>Add books, documents and comics</h2>
      <p>Supported: PDF, CBZ, PNG, JPEG and WebP. EPUB and CBR are rejected honestly instead of being pretended to work.</p>
      <div className="tools">
        <label>Interpretation<select value={treatment} disabled={busy} onChange={e => setTreatment(e.target.value)}><option value="auto">Auto detect</option><option value="text">Document</option><option value="comic">Comic or manga</option></select></label>
        <label>OCR language<select value={lang} disabled={busy} onChange={e => setLang(e.target.value)}>{langs.map(([v, s]) => <option key={v} value={v}>{s}</option>)}</select></label>
      </div>
      <button className="drop" disabled={busy} onClick={() => input.current.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); run(e.dataTransfer.files); }}>
        {busy ? "Working…" : "Choose files or drop them here"}
      </button>
      <input hidden ref={input} multiple type="file" accept=".pdf,.cbz,.png,.jpg,.jpeg,.webp" onChange={e => { run(e.target.files); e.target.value = ""; }} />
      {log.length > 0 && <ul className="log" aria-live="polite">{log.map((x, i) => <li key={i}>{x}</li>)}</ul>}
    </section>
  );
}