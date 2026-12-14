"use client";

import { useRef, useState } from "react";
import { api, langs, msg } from "./client";

const MAX_FILE_BYTES = 96 * 1024 * 1024;
const MAX_PAGES = 1000;
const MAX_ASSET_BYTES = 1024 * 1024;
const OCR_MAX_SIDE = 2600;
const PDFJS_VERSION = "3.11.174";
let pdfJsPromise = null;

function loadPdfJs() {
  if (typeof window !== "undefined" && window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
    return Promise.resolve(window.pdfjsLib);
  }
  if (!pdfJsPromise) {
    pdfJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.onload = () => {
        if (!window.pdfjsLib) {
          pdfJsPromise = null;
          reject(new Error("PDF.js did not initialize."));
          return;
        }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
        resolve(window.pdfjsLib);
      };
      script.onerror = () => {
        pdfJsPromise = null;
        reject(new Error("Could not load the PDF reader. Check your connection and retry."));
      };
      document.head.appendChild(script);
    });
  }
  return pdfJsPromise;
}

function extension(file) {
  return file.name.split(".").pop().toLowerCase();
}

function baseName(name) {
  return name.replace(/\.[^.]+$/, "").trim() || "Untitled";
}

function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function canvasBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not encode this page.")), mime, quality);
  });
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function encodePage(source) {
  const scale = Math.min(1, 2200 / Math.max(source.width, source.height));
  let width = Math.max(1, Math.round(source.width * scale));
  let height = Math.max(1, Math.round(source.height * scale));
  let canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  let ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);

  const mime = (() => {
    try { return canvas.toDataURL("image/webp").startsWith("data:image/webp") ? "image/webp" : "image/jpeg"; }
    catch { return "image/jpeg"; }
  })();

  let blob = await canvasBlob(canvas, mime, 0.82);
  for (const quality of [0.74, 0.66, 0.58]) {
    if (blob.size <= MAX_ASSET_BYTES) break;
    blob = await canvasBlob(canvas, mime, quality);
  }

  while (blob.size > MAX_ASSET_BYTES && width > 520) {
    const nextWidth = Math.max(520, Math.round(width * 0.82));
    const nextHeight = Math.max(520, Math.round(height * nextWidth / width));
    const smaller = document.createElement("canvas");
    smaller.width = nextWidth;
    smaller.height = nextHeight;
    const smallContext = smaller.getContext("2d", { alpha: false });
    if (!smallContext) break;
    smallContext.fillStyle = "#fff";
    smallContext.fillRect(0, 0, nextWidth, nextHeight);
    smallContext.imageSmoothingQuality = "high";
    smallContext.drawImage(canvas, 0, 0, nextWidth, nextHeight);
    canvas.width = 0;
    canvas.height = 0;
    canvas = smaller;
    width = nextWidth;
    height = nextHeight;
    blob = await canvasBlob(canvas, mime, 0.65);
  }

  if (blob.size > MAX_ASSET_BYTES) throw new Error("This page is too detailed to compress below 1 MiB.");
  const actualMime = blob.type || mime;
  const suffix = actualMime === "image/webp" ? "webp" : actualMime === "image/png" ? "png" : "jpg";
  return { blob, mime: actualMime, width, height, suffix };
}

async function assetName(blob, suffix) {
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  const hex = [...new Uint8Array(hash)].map(v => v.toString(16).padStart(2, "0")).join("");
  return `${hex}.${suffix}`;
}

function textFromPdfItems(items) {
  const parts = [];
  for (const item of items || []) {
    if (typeof item.str !== "string" || !item.str.trim()) continue;
    const t = item.transform || [];
    const fontSize = Math.max(1, Math.hypot(Number(t[0]) || 0, Number(t[1]) || 0, Number(t[2]) || 0, Number(t[3]) || 0));
    parts.push({
      x: Number(t[4]) || 0,
      y: Number(t[5]) || 0,
      width: Math.max(0, Number(item.width) || 0),
      fontSize,
      text: item.str,
      hasEOL: item.hasEOL === true
    });
  }
  parts.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const part of parts) {
    const tolerance = Math.max(1.5, part.fontSize * 0.28);
    let row = rows.find(candidate => Math.abs(candidate.y - part.y) <= tolerance);
    if (!row) {
      row = { y: part.y, parts: [] };
      rows.push(row);
    }
    row.parts.push(part);
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map(row => {
      const line = row.parts.sort((a, b) => a.x - b.x);
      let output = "";
      let previous = null;
      for (const part of line) {
        if (previous) {
          const gap = part.x - (previous.x + previous.width);
          const threshold = Math.max(1, Math.min(previous.fontSize, part.fontSize) * 0.16);
          if (previous.hasEOL || gap > threshold || /\s$/.test(previous.text)) output += " ";
        }
        output += part.text;
        previous = part;
      }
      return output.replace(/[\t ]+/g, " ").trim();
    })
    .filter(Boolean);
}
function ocrPayload(data) {
  const lines = (data?.lines || []).map(line => String(line.text || "").trim()).filter(Boolean).slice(0, 80);
  const text = String(data?.text || lines.join("\n")).replace(/\0/g, "").slice(0, 12000);
  const words = (data?.words || []).slice(0, 300).map(word => ({
    t: String(word.text || "").slice(0, 120),
    confidence: Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : 0,
    box: [
      Math.max(0, Math.round(word.bbox?.x0 || 0)),
      Math.max(0, Math.round(word.bbox?.y0 || 0)),
      Math.max(0, Math.round(word.bbox?.x1 || 0)),
      Math.max(0, Math.round(word.bbox?.y1 || 0))
    ]
  })).filter(word => word.t);
  return {
    text,
    blocks: lines.map(t => ({ t, role: "p" })),
    words,
    confidence: Number.isFinite(Number(data?.confidence)) ? Number(data.confidence) : 0
  };
}

function textQuality(value) {
  const text = String(value || "").replace(/\0/g, "").trim();
  if (!text) return 0;
  const visible = [...text].filter(char => !/\s/u.test(char)).length || 1;
  const useful = (text.match(/[\p{L}\p{N}]/gu) || []).length;
  const tokens = text.split(/\s+/u).filter(Boolean);
  const wordlike = tokens.filter(token => /[\p{L}\p{N}]/u.test(token)).length;
  const replacement = (text.match(/\uFFFD/g) || []).length;
  return (useful / visible) * 60 + (wordlike / Math.max(1, tokens.length)) * 25
    + Math.min(tokens.length, 40) * 0.35 - replacement * 20;
}

function shouldOcrEmbeddedText(value, treatment) {
  if (treatment === "comic") return true;
  const text = String(value || "").trim();
  if (text.length < 40 || text.includes("\uFFFD")) return true;
  const visible = [...text].filter(char => !/\s/u.test(char)).length || 1;
  const useful = (text.match(/[\p{L}\p{N}]/gu) || []).length;
  return useful / visible < 0.48;
}

function importConcurrency() {
  if (typeof navigator === "undefined") return 1;
  const cores = Number(navigator.hardwareConcurrency) || 4;
  const memory = Number(navigator.deviceMemory) || 4;
  if (cores <= 2 || memory <= 2) return 1;
  if (cores >= 8 && memory >= 8) return 3;
  return 2;
}

async function makeOcrPool(language, count, onProgress) {
  const { createWorker } = await import("tesseract.js");
  const languages = String(language || "eng").split("+").filter(Boolean);
  return Promise.all(Array.from({ length: count }, async () => {
    const state = { page: null };
    const worker = await createWorker(languages, 1, {
      logger: message => {
        if (message.status === "recognizing text" && state.page != null) onProgress?.(state.page, message.progress || 0);
      }
    });
    await worker.setParameters({ tessedit_pageseg_mode: "3", preserve_interword_spaces: "1" });
    return { worker, state };
  }));
}

async function recognizeWithWorker(slot, canvas, pageNo) {
  if (slot.disabled || !slot.worker) {
    return { text: "", blocks: [], words: [], confidence: 0, skipped: true };
  }
  slot.state.page = pageNo;
  try {
    const result = await withTimeout(
      slot.worker.recognize(canvas),
      90000,
      "OCR timed out on page " + pageNo
    );
    return ocrPayload(result.data);
  } catch (error) {
    slot.disabled = true;
    const worker = slot.worker;
    slot.worker = null;
    if (worker) await worker.terminate().catch(() => {});
    return {
      text: "",
      blocks: [],
      words: [],
      confidence: 0,
      skipped: true,
      warning: error instanceof Error ? error.message : "OCR could not finish."
    };
  } finally {
    slot.state.page = null;
  }
}
async function uploadPage(bookId, pageNo, canvas, pageText, notifyProgress) {
  const encoded = await encodePage(canvas);
  const name = await assetName(encoded.blob, encoded.suffix);
  const form = new FormData();
  form.append("id", bookId);
  form.append("n", String(pageNo));
  form.append("name", name);
  form.append("w", String(encoded.width));
  form.append("h", String(encoded.height));
  form.append("meta", JSON.stringify({
    kind: pageText.kind,
    body: pageText.body,
    blocks: pageText.blocks,
    words: pageText.words || [],
    panels: [],
    warning: pageText.warning || ""
  }));
  form.append("file", encoded.blob, name);
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch("/api/page-upload", {
        method: "POST",
        body: form,
        signal: controller.signal
      });
      if (response.ok) {
        notifyProgress?.(pageNo);
        return;
      }
      const error = await response.json().catch(() => ({}));
      const message = error.error || ("Page " + pageNo + " upload failed (" + response.status + ").");
      if (![408, 425, 429, 500, 502, 503, 504].includes(response.status) || attempt === 3) {
        throw new Error(message);
      }
      lastError = new Error(message);
    } catch (error) {
      lastError = error;
      if (attempt === 3) {
        const detail = error?.name === "AbortError" ? "Upload timed out" : msg(error);
        throw new Error("Page " + pageNo + " could not be uploaded after 3 attempts: " + detail);
      }
    } finally {
      clearTimeout(timer);
    }
    await wait(700 * attempt);
  }
  throw lastError || new Error("Page " + pageNo + " upload failed.");
}
async function scanPdf(file, options) {
  if (file.size > MAX_FILE_BYTES) throw new Error("PDFs must be 96 MiB or smaller.");
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  const pdf = await task.promise;
  const total = pdf.numPages;
  if (!total || total > MAX_PAGES) {
    await pdf.destroy();
    throw new Error("Supported range: 1-" + MAX_PAGES + " pages.");
  }

  const book = await api("beginImport", {
    fmt: "pdf",
    title: baseName(file.name),
    treatment: options.treatment,
    lang: options.lang,
    total
  });
  options.onBook?.(book.id);

  const concurrency = importConcurrency();
  let ocrPool = null;
  let ocrUnavailable = false;
  let saved = 0;
  try {
    async function renderPage(n) {
      options.onProgress?.(n, total, "Rendering");
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, OCR_MAX_SIDE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        page.cleanup?.();
        throw new Error("Canvas is unavailable in this browser.");
      }
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      try {
        const renderTask = page.render({ canvasContext: context, viewport });
        try {
          await withTimeout(
            renderTask.promise,
            60000,
            "Rendering timed out on page " + n
          );
        } catch (error) {
          renderTask.cancel();
          throw error;
        }

        let extracted = [];
        let extractionWarning = "";
        try {
          const content = await withTimeout(
            page.getTextContent(),
            30000,
            "PDF text extraction timed out on page " + n
          );
          extracted = textFromPdfItems(content.items);
        } catch {
          extractionWarning = "Embedded text extraction timed out; OCR was used where available.";
        }
        const embeddedText = extracted.join("\n").slice(0, 12000);
        return {
          n, page, canvas, embeddedText,
          needsOcr: shouldOcrEmbeddedText(embeddedText, options.treatment),
          pageText: {
            kind: embeddedText.trim() ? "embedded" : "ocr",
            body: embeddedText,
            blocks: extracted.slice(0, 80).map(t => ({ t: t.slice(0, 300), role: "p" })),
            words: [],
            warning: extractionWarning
          }
        };
      } catch (error) {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup?.();
        throw error;
      }
    }

    for (let first = 1; first <= total; first += concurrency) {
      const nums = Array.from({ length: Math.min(concurrency, total - first + 1) }, (_, index) => first + index);
      const renderResults = await Promise.allSettled(nums.map(renderPage));
      const rendered = renderResults.filter(result => result.status === "fulfilled").map(result => result.value);
      const renderFailure = renderResults.find(result => result.status === "rejected");
      if (renderFailure) {
        for (const item of rendered) {
          item.canvas.width = 0;
          item.canvas.height = 0;
          item.page.cleanup?.();
        }
        throw renderFailure.reason;
      }

      if (rendered.some(item => item.needsOcr) && !ocrPool && !ocrUnavailable) {
        options.onProgress?.(rendered[0].n, total, "Loading OCR language data");
        const pendingPool = makeOcrPool(options.lang, concurrency, (pageNo, progress) => {
          options.onProgress?.(pageNo, total, "OCR " + Math.round(progress * 100) + "%");
        });
        try {
          ocrPool = await withTimeout(pendingPool, 90000, "OCR engine loading timed out.");
        } catch {
          ocrUnavailable = true;
          pendingPool.then(pool => Promise.all(pool.map(slot => slot.worker.terminate().catch(() => {})))).catch(() => {});
        }
      }

      let workerIndex = 0;
      const pageResults = await Promise.allSettled(rendered.map(async item => {
        try {
          let pageText = item.pageText;
          if (item.needsOcr && ocrPool) {
            const slot = ocrPool[workerIndex++ % ocrPool.length];
            const payload = await recognizeWithWorker(slot, item.canvas, item.n);
            if (payload.text) {
              if (options.treatment === "comic") {
                pageText = {
                  kind: "ocr",
                  body: [item.embeddedText, payload.text].filter(Boolean).join("\n\n").slice(0, 12000),
                  blocks: [...pageText.blocks, ...payload.blocks].slice(0, 80),
                  words: payload.words,
                  warning: ""
                };
              } else {
                const preferOcr = !item.embeddedText.trim()
                  || (payload.confidence >= 60 && textQuality(payload.text) >= textQuality(item.embeddedText) + 4);
                if (preferOcr) {
                  pageText = {
                    kind: "ocr",
                    body: payload.text,
                    blocks: payload.blocks,
                    words: payload.words,
                    warning: ""
                  };
                }
              }
            } else if (!item.embeddedText) {
              pageText.warning = payload.warning || "OCR did not find readable text. The original page image is still available.";
            }
          } else if (item.needsOcr && !item.embeddedText) {
            pageText.warning = "OCR could not be initialized. The original page image is still available.";
          }
          options.onProgress?.(item.n, total, "Uploading");
          await uploadPage(book.id, item.n, item.canvas, pageText);
          saved += 1;
          options.onProgress?.(item.n, total, "Saved · " + saved + "/" + total);
        } finally {
          item.canvas.width = 0;
          item.canvas.height = 0;
          item.page.cleanup?.();
        }
      }));
      const failure = pageResults.find(result => result.status === "rejected");
      if (failure) throw failure.reason;
    }

    await api("finishImport", { id: book.id });
    return { id: book.id, total, saved };
  } catch (error) {
    try { await api("finishImport", { id: book.id, error: msg(error) }); } catch {}
    throw error;
  } finally {
    if (ocrPool) await Promise.all(ocrPool.map(slot => slot.worker.terminate().catch(() => {})));
    await pdf.destroy().catch(() => {});
  }
}
async function canvasFromImage(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas is unavailable in this browser.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas;
}

async function scanImages(files, title, options, fmt = "cbz") {
  if (!files.length || files.length > MAX_PAGES) throw new Error("Choose between 1 and " + MAX_PAGES + " pages.");
  const book = await api("beginImport", {
    fmt,
    title,
    treatment: "comic",
    lang: options.lang,
    total: files.length
  });

  const concurrency = importConcurrency();
  let saved = 0;
  let ocrPool = null;
  let ocrUnavailable = false;
  try {
    options.onProgress?.(1, files.length, "Loading OCR language data");
    const pendingPool = makeOcrPool(options.lang, concurrency, (pageNo, progress) => {
      options.onProgress?.(pageNo, files.length, "OCR " + Math.round(progress * 100) + "%");
    });
    try {
      ocrPool = await withTimeout(pendingPool, 90000, "OCR engine loading timed out.");
    } catch {
      ocrUnavailable = true;
      pendingPool.then(pool => Promise.all(pool.map(slot => slot.worker.terminate().catch(() => {})))).catch(() => {});
    }

    for (let first = 0; first < files.length; first += concurrency) {
      const batch = files.slice(first, first + concurrency);
      const canvasResults = await Promise.allSettled(batch.map(canvasFromImage));
      const canvases = canvasResults.filter(result => result.status === "fulfilled").map(result => result.value);
      const canvasFailure = canvasResults.find(result => result.status === "rejected");
      if (canvasFailure) {
        canvases.forEach(canvas => { canvas.width = 0; canvas.height = 0; });
        throw canvasFailure.reason;
      }

      const results = await Promise.allSettled(canvases.map(async (canvas, index) => {
        const pageNo = first + index + 1;
        try {
          options.onProgress?.(pageNo, files.length, ocrUnavailable ? "OCR unavailable · saving page image" : "OCR");
          const payload = ocrPool
            ? await recognizeWithWorker(ocrPool[index % ocrPool.length], canvas, pageNo)
            : { text: "", blocks: [], words: [], warning: "OCR engine could not be initialized." };
          const pageText = {
            kind: "ocr",
            body: payload.text,
            blocks: payload.blocks,
            words: payload.words,
            warning: payload.text ? "" : (payload.warning || "OCR did not find readable text. The original page image is still available.")
          };
          options.onProgress?.(pageNo, files.length, "Uploading");
          await uploadPage(book.id, pageNo, canvas, pageText);
          saved += 1;
          options.onProgress?.(pageNo, files.length, "Saved · " + saved + "/" + files.length);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      }));
      const failure = results.find(result => result.status === "rejected");
      if (failure) throw failure.reason;
    }

    await api("finishImport", { id: book.id });
    return { id: book.id, total: files.length, saved };
  } catch (error) {
    try { await api("finishImport", { id: book.id, error: msg(error) }); } catch {}
    throw error;
  } finally {
    if (ocrPool) await Promise.all(ocrPool.map(slot => slot.worker.terminate().catch(() => {})));
  }
}
async function getImageFilesFromCbz(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error("CBZ files must be 96 MiB or smaller.");
  const JSZip = (await import("jszip")).default;
  const archive = await JSZip.loadAsync(file, { checkCRC32: false });
  const entries = Object.values(archive.files)
    .filter(entry => !entry.dir && /\.(jpe?g|png|webp)$/i.test(entry.name) && !entry.name.split("/").some(part => part.startsWith(".") || part === "__MACOSX"))
    .sort((a,b) => naturalCompare(a.name,b.name));
  if (!entries.length) throw new Error("This CBZ contains no supported page images.");
  if (entries.length > MAX_PAGES) throw new Error(`A comic can contain up to ${MAX_PAGES} pages.`);
  const files = [];
  for (const entry of entries) {
    const blob = await entry.async("blob");
    if (blob.size > 32 * 1024 * 1024) throw new Error(`Comic page is too large: ${entry.name}`);
    files.push(blob);
  }
  return files;
}

export default function Import({ refresh, notify }) {
  const [treatment, setTreatment] = useState("auto");
  const [lang, setLang] = useState("eng");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState([]);
  const [progress, setProgress] = useState(null);
  const input = useRef(null);
  const running = useRef(false);

  function line(value) {
    setLog(old => [...old.slice(-14), value]);
  }

  async function run(list) {
    const selected = Array.from(list || []);
    if (!selected.length || running.current) return;
    running.current = true;
    setBusy(true);
    setLog([]);
    setProgress(null);
    try {
      const pdfs = [];
      const comics = [];
      const looseImages = [];
      for (const file of selected) {
        if (file.size > MAX_FILE_BYTES) {
          line(`${file.name}: file exceeds the 96 MiB limit.`);
          continue;
        }
        const ext = extension(file);
        if (ext === "pdf" || file.type === "application/pdf") pdfs.push(file);
        else if (ext === "cbz") comics.push(file);
        else if (["png","jpg","jpeg","webp"].includes(ext) || file.type.startsWith("image/")) looseImages.push(file);
        else line(`${file.name}: unsupported format. Use PDF, CBZ, PNG, JPEG or WebP.`);
      }

      const filesToProcess = [
        ...pdfs.map(file => ({ kind: "pdf", file })),
        ...comics.map(file => ({ kind: "cbz", file }))
      ];
      if (looseImages.length) {
        looseImages.sort((a,b) => naturalCompare(a.name,b.name));
        filesToProcess.push({ kind: "images", files: looseImages, title: looseImages.length === 1 ? baseName(looseImages[0].name) : `${baseName(looseImages[0].name)} + ${looseImages.length - 1} more` });
      }

      for (const item of filesToProcess) {
        const fileName = item.file?.name || item.title;
        const selectedLang = lang === "eng" && /bangla|বাংলা/i.test(fileName || "") ? "ben" : lang;
        try {
          if (item.kind === "pdf") {
            line(`Reading ${fileName} locally — the original PDF is not uploaded.`);
            const result = await scanPdf(item.file, {
              treatment,
              lang: selectedLang,
              onProgress: (page,total,stage) => setProgress({ title:fileName, page, total, stage })
            });
            line(`${fileName}: saved ${result.saved}/${result.total} pages.`);
          } else if (item.kind === "cbz") {
            line(`Opening ${fileName} locally…`);
            const pages = await getImageFilesFromCbz(item.file);
            const result = await scanImages(pages, baseName(fileName), {
              lang: selectedLang,
              onProgress: (page,total,stage) => setProgress({ title:fileName, page, total, stage })
            }, "cbz");
            line(`${fileName}: saved ${result.saved}/${result.total} comic pages.`);
          } else {
            line(`Reading ${item.files.length} image(s) locally…`);
            const result = await scanImages(item.files, item.title, {
              lang: selectedLang,
              onProgress: (page,total,stage) => setProgress({ title:item.title, page, total, stage })
            }, "cbz");
            line(`${item.title}: saved ${result.saved}/${result.total} comic pages.`);
          }
        } catch (error) {
          line(`${fileName}: ${msg(error)}`);
        }
        await refresh();
      }
    } catch (error) {
      notify(msg(error));
    } finally {
      running.current = false;
      setBusy(false);
      setProgress(null);
      await refresh();
    }
  }

  return (
    <section className="panel">
      <p className="eyebrow">Import</p>
      <h2>Add books, documents and comics</h2>
      <p>PDFs are processed on this device. Only compressed page images and extracted text are saved. Selectable PDF text is extracted directly; scanned pages and comic pages receive OCR.</p>
      <div className="tools">
        <label>Interpretation<select value={treatment} disabled={busy} onChange={e => setTreatment(e.target.value)}><option value="auto">Auto detect</option><option value="text">Document</option><option value="comic">Comic or manga</option></select></label>
        <label>OCR language<select value={lang} disabled={busy} onChange={e => setLang(e.target.value)}>{langs.map(([v, s]) => <option key={v} value={v}>{s}</option>)}</select></label>
      </div>
      <button className="drop" disabled={busy} onClick={() => input.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); run(e.dataTransfer.files); }}>
        {busy ? "Processing on this device…" : "Choose files or drop them here"}
      </button>
      <input hidden ref={input} multiple type="file" accept=".pdf,.cbz,.png,.jpg,.jpeg,.webp" onChange={e => { run(e.target.files); e.target.value = ""; }} />
      {progress && (
        <div className="log" aria-live="polite">
          <b>{progress.title}</b>
          <div>{progress.stage} · page {progress.page}/{progress.total}</div>
          <progress max={progress.total} value={progress.page} />
        </div>
      )}
      {log.length > 0 && <ul className="log" aria-live="polite">{log.map((x, i) => <li key={i}>{x}</li>)}</ul>}
    </section>
  );
}
