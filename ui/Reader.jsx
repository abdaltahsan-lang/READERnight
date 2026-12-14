"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, art, cache, cached, langs, msg } from "./client";
import { initialPosition, orderedPanels, pageNumber } from "../lib/position.mjs";
import Modal from "./Modal";
import { fontCss } from "./reading-settings";
import { darkenOuterGutters } from "./comic-gutters";

const modeLabels = { text: "Text", page: "Original page", strip: "Continuous", panel: "Panels" };
const clamp = n => Math.max(0, Math.min(1, n || 0));

function PageImage({ id, name, n, width, height, gutters = false }) {
  const src = art(id, name);
  const wrapper = useRef(null);
  const canvasRef = useRef(null);
  const [near, setNear] = useState(false);
  const [processed, setProcessed] = useState(false);

  useEffect(() => {
    if (!gutters) {
      setNear(false);
      setProcessed(false);
      return;
    }
    const node = wrapper.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => setNear(entry.isIntersecting)),
      { rootMargin: "900px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [gutters]);

  useEffect(() => {
    if (!gutters || !near) {
      setProcessed(false);
      if (canvasRef.current) {
        canvasRef.current.width = 1;
        canvasRef.current.height = 1;
      }
      return;
    }

    let cancelled = false;
    setProcessed(false);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (cancelled || !canvasRef.current) return;
      const canvas = canvasRef.current;
      canvas.width = image.naturalWidth || width;
      canvas.height = image.naturalHeight || height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      try {
        darkenOuterGutters(canvas);
        if (!cancelled) setProcessed(true);
      } catch {
        if (!cancelled) setProcessed(false);
      }
    };
    image.onerror = () => {
      if (!cancelled) setProcessed(false);
    };
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [gutters, near, src, width, height]);

  if (!gutters) {
    return <img src={src} alt={`Page ${n}`} width={width} height={height} loading="lazy" draggable="false" />;
  }

  return (
    <div ref={wrapper} className="comic-art" style={{ width: "100%", aspectRatio: `${width} / ${height}` }}>
      <img
        src={src}
        alt={`Page ${n}`}
        width={width}
        height={height}
        loading="lazy"
        draggable="false"
        style={{ display: processed ? "none" : "block" }}
      />
      <canvas
        ref={canvasRef}
        aria-label={`Comic page ${n} with gutters darkened`}
        style={{ display: processed ? "block" : "none", width: "100%", height: "auto" }}
      />
    </div>
  );
}

export default function Reader({ id, target, user, prefs, notify, openSettings }) {
  const [book, setBook] = useState(null);
  const [geo, setGeo] = useState([]);
  const [page, setPage] = useState(null);
  const [pos, setPos] = useState(initialPosition());
  const [marks, setMarks] = useState([]);
  const [sheet, setSheet] = useState("");
  const [input, setInput] = useState("");
  const [inline, setInline] = useState("");
  const [focus, setFocus] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const [lang, setLang] = useState("eng");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState(null);
  const [sync, setSync] = useState("");
  const [rev, setRev] = useState(0);

  const scroller = useRef(null);
  const current = useRef(initialPosition());
  const writer = useRef("");
  const seq = useRef(0);
  const timer = useRef(null);
  const pending = useRef(null);
  const wanted = useRef(0);
  const ready = useRef(false);
  const restore = useRef(null);
  const live = useRef(true);
  const touch = useRef(null);
  const cacheKey = `nr.position.${user.id}.${id}`;

  function publish(value) {
    current.current = value;
    setPos(value);
  }

  function checkpoint(value) {
    if (!writer.current) return;
    const entry = { writer: writer.current, seq: ++seq.current, pos: value };
    pending.current = entry;
    cache(cacheKey, entry);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 320);
  }

  function flush() {
    const entry = pending.current;
    if (!entry) return Promise.resolve();
    return api("save", { id, ...entry }, { keepalive: true }).then(r => {
      if (pending.current === entry) {
        pending.current = null;
        const disk = cached(cacheKey);
        if (disk?.writer === entry.writer && disk?.seq === entry.seq) cache(cacheKey, null);
        if (live.current) setSync(r.applied ? "" : "A newer reader session is active.");
      }
    }).catch(() => {
      if (live.current) setSync("Saved on this device; server sync pending.");
    });
  }

  async function move(next, saving = true) {
    const turn = ++wanted.current;
    ready.current = false;
    setLoading(true);
    setFailure("");
    setSheet("");
    try {
      const row = await api("page", { id, n: next.n });
      if (turn !== wanted.current || !live.current) return;
      const value = { ...next };
      if (value.mode === "panel" && row.panels.length && !row.panels.some(p => p.id === value.panel)) value.panel = row.panels[0].id;
      restore.current = value;
      setPage(row);
      publish(value);
      setRev(v => v + 1);
      setLoading(false);
      if (saving) checkpoint(value);
    } catch (e) {
      if (turn === wanted.current) {
        setFailure(msg(e));
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    live.current = true;
    let alive = true;
    (async () => {
      try {
        const r = await api("open", { id, pending: cached(cacheKey) });
        if (!alive) return;
        setBook(r.book);
        setGeo(r.pages);
        setMarks(r.marks);
        writer.current = r.writer;
        seq.current = 0;
        pending.current = null;
        cache(cacheKey, null);
        setLang(r.book.lang);
        const start = target && pageNumber(target, r.book.total) ? { ...r.position, n: target, panel: 0, block: 0, offset: 0 } : r.position;
        await move(start, Boolean(target));
      } catch (e) {
        if (alive) {
          setFailure(msg(e));
          setLoading(false);
        }
      }
    })();

    const hidden = () => { if (document.hidden) flush(); };
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      alive = false;
      live.current = false;
      wanted.current++;
      clearTimeout(timer.current);
      flush();
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [id]);

  function elem(name, value) {
    return scroller.current?.querySelector(`[data-${name}="${Number(value)}"]`);
  }

  function restoreScroll(value) {
    const el = scroller.current;
    if (!el) return;
    if (value.mode === "strip") {
      const node = elem("page", value.n);
      if (node) el.scrollTop = node.offsetTop + value.offset * node.offsetHeight;
      return;
    }
    if (value.mode === "text") {
      const node = elem("block", value.block);
      if (node) el.scrollTop = node.offsetTop + value.offset * node.offsetHeight;
      else el.scrollTop = 0;
      return;
    }
    el.scrollTop = value.offset * Math.max(1, el.scrollHeight - el.clientHeight);
  }

  useLayoutEffect(() => {
    if (!scroller.current || loading || !page) return;
    ready.current = false;
    restoreScroll(restore.current || current.current);
    restore.current = null;
    const frame = requestAnimationFrame(() => { ready.current = true; });
    return () => cancelAnimationFrame(frame);
  }, [rev, prefs.size, prefs.line, prefs.width, prefs.font, prefs.align, focus]);

  function topNode(nodes, top) {
    if (!nodes.length) return null;
    let best = nodes[0];
    for (const node of nodes) {
      if (node.offsetTop <= top + 2) best = node;
      else break;
    }
    return best;
  }

  function onScroll() {
    if (!ready.current || !book || !scroller.current) return;
    const el = scroller.current;
    const top = el.scrollTop;
    let value = { ...current.current };
    if (value.mode === "strip") {
      const node = topNode([...el.querySelectorAll("[data-page]")], top);
      if (node) {
        value.n = Number(node.dataset.page);
        value.offset = clamp((top - node.offsetTop) / Math.max(1, node.offsetHeight));
        value.block = 0;
      }
    } else if (value.mode === "text") {
      const node = topNode([...el.querySelectorAll("[data-block]")], top);
      if (node) {
        value.block = Number(node.dataset.block);
        value.offset = clamp((top - node.offsetTop) / Math.max(1, node.offsetHeight));
      }
    } else {
      value.offset = clamp(top / Math.max(1, el.scrollHeight - el.clientHeight));
    }
    current.current = value;
    setPos(value);
    checkpoint(value);
  }

  function go(n, extra = {}) {
    if (!book || !pageNumber(n, book.total)) return;
    move({ ...current.current, n, offset: 0, block: 0, panel: 0, ...extra });
  }

  const panels = orderedPanels(page?.panels || [], pos.dir);
  const panelIndex = panels.findIndex(p => p.id === pos.panel);
  const panel = panels[panelIndex];

  async function step(delta) {
    if (loading || !book) return;
    if (pos.mode === "panel" && panels[panelIndex + delta]) return go(pos.n, { panel: panels[panelIndex + delta].id });
    const n = pos.n + delta;
    if (!pageNumber(n, book.total)) return;
    if (pos.mode === "panel") {
      try {
        const row = await api("page", { id, n });
        const ordered = orderedPanels(row.panels, pos.dir);
        go(n, { panel: delta < 0 ? ordered.at(-1)?.id || 0 : ordered[0]?.id || 0 });
      } catch (e) { notify(msg(e)); }
    } else {
      go(n);
    }
  }

  async function bookmark(remove) {
    try {
      const r = await api("mark", { id, remove, pos: current.current, label: `Page ${current.current.n}${current.current.mode === "panel" ? ` · panel ${panelIndex + 1}` : ""}` });
      setMarks(r.marks);
      notify(remove ? "Bookmark removed." : "Bookmark saved.");
    } catch (e) { notify(msg(e)); }
  }

  async function fullSearch(e) {
    e.preventDefault();
    if (!query.trim()) return;
    try { setHits((await api("search", { id, q: query.trim() })).hits); } catch (x) { notify(msg(x)); }
  }

  async function reanalyze() {
    if (!page || loading) return;
    let worker;
    let bitmap;
    let canvas;
    try {
      notify("Loading page for browser OCR…");
      const response = await fetch(art(id, page.art), { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load the page image for OCR.");
      bitmap = await createImageBitmap(await response.blob());
      canvas = document.createElement("canvas");
      const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Canvas is unavailable.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const { createWorker } = await import("tesseract.js");
      worker = await createWorker(String(lang || "eng").split("+").filter(Boolean), 1, {
        logger: message => {
          if (message.status === "recognizing text") setSync(`OCR ${Math.round((message.progress || 0) * 100)}%`);
        }
      });
      const result = await worker.recognize(canvas);
      const data = result.data || {};
      const body = String(data.text || "").replace(/\0/g, "").slice(0, 12000);
      const blocks = (data.lines || []).map(line => String(line.text || "").trim()).filter(Boolean).slice(0,40).map(t => ({t:t.slice(0,250),role:"p"}));
      const words = (data.words || []).slice(0,50).map(word => ({
        t:String(word.text || "").slice(0,120),
        confidence:Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : 0,
        box:[Math.max(0,Math.round(word.bbox?.x0||0)),Math.max(0,Math.round(word.bbox?.y0||0)),Math.max(0,Math.round(word.bbox?.x1||0)),Math.max(0,Math.round(word.bbox?.y1||0))]
      })).filter(word => word.t);
      await api("updatePageText", { id, n: page.n, body, blocks, words });
      setPage(await api("page", { id, n: page.n }));
      setSync("");
      notify(body ? "Page OCR updated." : "No readable text was found. The page image is unchanged.");
    } catch (e) {
      setSync("");
      notify(msg(e));
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      bitmap?.close?.();
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    }
  }

  const back = () => { flush(); location.hash = ""; };

  return (
    <section className={`reader ${focus ? "focused" : ""}`}>
      <header className="readerTop">
        <button onClick={back}>Library</button>
        <strong>{book?.title || "Opening…"}</strong>
        <button onClick={() => setFocus(!focus)}>{focus ? "Exit focus" : "Focus"}</button>
      </header>

      {!focus && book && (
        <nav className="readerTools">
          <select aria-label="Reader mode" value={pos.mode} disabled={loading} onChange={e => go(pos.n, { mode: e.target.value })}>
            {Object.entries(modeLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select aria-label="Reading direction" value={pos.dir} onChange={e => { const next = { ...pos, dir: e.target.value }; publish(next); checkpoint(next); }}>
            <option value="ltr">Left to right</option>
            <option value="rtl">Right to left</option>
          </select>
          <button onClick={() => { setInput(""); setInline(""); setSheet("Go to page"); }}>Go to page</button>
          <button onClick={() => setSheet("Contents")}>Contents</button>
          <button onClick={() => setSheet("Bookmarks")}>Bookmarks ({marks.length})</button>
          <button onClick={openSettings}>Appearance</button>
        </nav>
      )}

      {failure ? (
        <main className="empty"><p role="alert">{failure}</p><button onClick={() => location.reload()}>Retry</button></main>
      ) : (
        <main className="viewport" ref={scroller} onScroll={onScroll} aria-busy={loading}
          onTouchStart={e => {
            if (e.touches.length !== 1 || e.target.closest("button,input,select,textarea,a") || pos.mode === "strip") { touch.current = null; return; }
            touch.current = [e.touches[0].clientX, e.touches[0].clientY];
          }}
          onTouchEnd={e => {
            if (!touch.current) return;
            const [x, y] = touch.current;
            touch.current = null;
            const dx = e.changedTouches[0].clientX - x;
            const dy = e.changedTouches[0].clientY - y;
            if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8 && !window.getSelection()?.toString()) {
              step((dx < 0 ? 1 : -1) * (pos.dir === "rtl" ? -1 : 1));
            }
          }}>
          {loading ? <p className="empty">Loading the requested page…</p> : page && (
            pos.mode === "strip" ? (
              <div className="strip">
                {geo.map(g => (
                  <div key={g.n} data-page={g.n} style={{ aspectRatio: `${g.w}/${g.h}` }}>
                    {Math.abs(g.n - pos.n) <= 3 && <PageImage id={id} name={g.art} n={g.n} width={g.w} height={g.h} gutters={book?.treatment === "comic"} />}
                  </div>
                ))}
              </div>
            ) : pos.mode === "text" ? (
              <article
                className={`paper${prefs.indent ? " indented" : ""}`}
                style={{
                  fontFamily: fontCss(prefs.font),
                  fontSize: prefs.size,
                  fontWeight: prefs.weight ?? 400,
                  fontStyle: prefs.italic ? "italic" : "normal",
                  fontVariant: prefs.smallCaps ? "small-caps" : "normal",
                  textTransform: prefs.uppercase ? "uppercase" : "none",
                  textDecoration: prefs.underline ? "underline" : "none",
                  lineHeight: prefs.line,
                  letterSpacing: `${prefs.letterSpacing ?? 0}px`,
                  wordSpacing: `${prefs.wordSpacing ?? 0}px`,
                  paddingLeft: `${prefs.sideMargin ?? 20}px`,
                  paddingRight: `${prefs.sideMargin ?? 20}px`,
                  maxWidth: `${prefs.width}ch`,
                  textAlign: prefs.align,
                  "--paragraph-gap": `${prefs.paragraphGap ?? 0.7}em`,
                }}
              >
                <p className="eyebrow">Page {page.n} · {page.kind === "embedded" ? "Embedded text" : "OCR text"}</p>
                {page.blocks.length ? page.blocks.map((b, i) => b.role === "h" ? <h2 data-block={i} key={i}>{b.t}</h2> : <p data-block={i} key={i}>{b.t}</p>) : <p>No text was extracted from this page.</p>}
                {page.warning && <small>{page.warning}</small>}
                <p><button onClick={() => go(pos.n, { mode: "page" })}>View original page</button></p>
              </article>
            ) : pos.mode === "panel" && panel ? (
              <div className="panelRead">
                <div className="panelImage"><PageImage id={id} name={panel.art} n={page.n} width={panel.box[2] - panel.box[0]} height={panel.box[3] - panel.box[1]} /></div>
                <aside>
                  <p className="eyebrow">Page {page.n} · panel {panelIndex + 1}/{panels.length}</p>
                  <h2>Extracted text</h2>
                  <p>{panel.text || "No dialogue identified in this panel."}</p>
                  {panel.confidence != null && <small>Mean OCR confidence: {panel.confidence}/100</small>}
                  <button onClick={() => go(pos.n, { mode: "page" })}>Original full page</button>
                </aside>
              </div>
            ) : (
              <div className="facsimile">
                {pos.mode === "panel" && <p>No confident panels on this page. Showing the original page.</p>}
                <PageImage id={id} name={page.art} n={page.n} width={page.w} height={page.h} gutters={book?.treatment === "comic"} />
              </div>
            )
          )}
        </main>
      )}

      {book && (
        <footer className="readerFoot">
          <button disabled={loading || (pos.n <= 1 && !(pos.mode === "panel" && panelIndex > 0))} onClick={() => step(-1)}>Previous</button>
          <button onClick={() => { setInput(String(pos.n)); setInline(""); setSheet("Go to page"); }}>Page {pos.n} / {book.total}</button>
          <button disabled={loading || (pos.n >= book.total && !(pos.mode === "panel" && panelIndex < panels.length - 1))} onClick={() => step(1)}>Next</button>
          {!focus && <button onClick={() => setSheet("Page tools")}>Page tools</button>}
        </footer>
      )}
      {sync && <small className="sync" role="status">{sync}</small>}

      {sheet && (
        <Modal title={sheet} close={() => setSheet("")}>
          {sheet === "Go to page" && (
            <form onSubmit={e => {
              e.preventDefault();
              const n = pageNumber(input, book.total);
              if (!n) setInline(`Enter a whole page number from 1 to ${book.total}.`);
              else go(n);
            }}>
              <label>Page number<input autoFocus inputMode="numeric" value={input} onChange={e => setInput(e.target.value)} placeholder={`1-${book.total}`} /></label>
              {inline && <p role="alert">{inline}</p>}
              <button className="primary">Go</button>
            </form>
          )}
          {sheet === "Contents" && (
            <>
              <h3>Table of contents</h3>
              {book.toc.length ? <div className="results">{book.toc.map((t, i) => <button key={i} onClick={() => go(t.n)}>{t.title} · p. {t.n}</button>)}</div> : <p>No reliable chapter outline was identified. Use page navigation instead.</p>}
              <h3>Search this book</h3>
              <form className="search" onSubmit={fullSearch}><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search extracted text" /><button>Search</button></form>
              {hits && <div className="results">{hits.map(h => <button key={h.book + h.n} onClick={() => go(h.n)}><strong>Page {h.n}</strong><span>{h.snippet}</span></button>)}</div>}
            </>
          )}
          {sheet === "Bookmarks" && (
            <>
              <button className="primary" onClick={() => bookmark()}>Bookmark this position</button>
              {marks.length ? marks.map(m => <div className="row" key={m.id}><button onClick={() => move(m.pos)}>{m.label}</button><button onClick={() => bookmark(m.id)}>Remove</button></div>) : <p>No bookmarks in this item yet.</p>}
            </>
          )}
          {sheet === "Page tools" && (
            <>
              <label>OCR language<select value={lang} onChange={e => setLang(e.target.value)}>{langs.map(([v, s]) => <option key={v} value={v}>{s}</option>)}</select></label>
              <button onClick={reanalyze}>Reprocess this page</button>
              <button onClick={() => go(pos.n, { mode: pos.mode === "panel" ? "page" : "panel" })}>{pos.mode === "panel" ? "Full-page view" : "Panel view"}</button>
              {book?.treatment === "comic" && <p className="small muted">Only outer-edge white gutter regions are darkened for reading. Speech bubbles remain white, and the saved comic artwork is never changed.</p>}
              {page?.warning && <p>{page.warning}</p>}
            </>
          )}
        </Modal>
      )}
    </section>
  );
}