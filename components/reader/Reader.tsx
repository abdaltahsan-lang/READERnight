"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ComicPage from "@/components/reader/ComicPage";
import SettingsSheet from "@/components/reader/SettingsSheet";
import { loadFont } from "@/lib/fonts";
import { analyzePages, buildBlocks, type Block, type Stats } from "@/lib/reader/build";
import {
  readLocalSettings,
  settingsVars,
  writeLocalSettings,
  type Settings,
} from "@/lib/settings";
import type { Book, Bookmark, ComicPageData, Position, TextPageData } from "@/lib/types";

const CHUNK = 8;
const POS_KEY = (id: string) => `nightiex.pos.${id}`;
const TOP = 62;

type PageRow = { pageNo: number; data: TextPageData | ComicPageData };
type SheetKind = null | "menu" | "settings" | "bookmarks" | "contents" | "search" | "goto";
type TextBlock = Extract<Block, { type: "text" }>;

function isTextData(data: TextPageData | ComicPageData): data is TextPageData {
  return Array.isArray((data as TextPageData).lines);
}

function samePosition(a: Position, b: Position): boolean {
  return a.p === b.p && a.l === b.l;
}

function SheetFrame({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <span className="sheet-title">{title}</span>
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Reader({
  book,
  initialSettings,
}: {
  book: Book;
  initialSettings: Settings;
}) {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [live, setLive] = useState<Settings | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [loadedTo, setLoadedTo] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [mode, setMode] = useState<"scroll" | "swipe">("scroll");
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(book.bookmarks);
  const [position, setPosition] = useState<Position>(book.position ?? { p: 1, l: 0 });
  const [pct, setPct] = useState(0);
  const [toast, setToast] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [swipePages, setSwipePages] = useState<Block[][]>([]);
  const [swipeIndex, setSwipeIndex] = useState(0);
  const [comicIndex, setComicIndex] = useState(Math.max(1, book.position?.p ?? 1));
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<
    Array<{ index: number; text: string; page: number }>
  >([]);
  const [allLoading, setAllLoading] = useState(false);
  const [gotoValue, setGotoValue] = useState("");
  const [pendingGoto, setPendingGoto] = useState<Position | null>(null);

  const gotoInputRef = useRef<HTMLInputElement>(null);
  const blockEls = useRef(new Map<number, HTMLElement>());
  const comicEls = useRef(new Map<number, HTMLElement>());
  const comicDataRef = useRef<Array<{ pageNo: number; data: ComicPageData }>>([]);
  const measureRef = useRef<HTMLDivElement>(null);
  const requested = useRef(new Set<number>());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const positionRef = useRef<Position>(position);
  const scrollTick = useRef(false);
  const restored = useRef(false);
  const statsLoaded = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const isText = book.kind === "text";
  const overlay = live ?? settings;
  const lastPage = Math.max(1, book.pageCount);

  const note = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 1900);
  }, []);

  // ---------- pages ----------

  const mergePages = useCallback((incoming: PageRow[]) => {
    setPages((prev) => {
      const map = new Map(prev.map((row) => [row.pageNo, row]));
      for (const row of incoming) map.set(row.pageNo, row);
      return [...map.values()].sort((a, b) => a.pageNo - b.pageNo);
    });
  }, []);

  const loadRange = useCallback(
    async (from: number, to: number): Promise<PageRow[]> => {
      if (from > to) return [];
      const key = from * 10000 + to;
      if (requested.current.has(key)) return [];
      requested.current.add(key);
      setLoading(true);
      try {
        const res = await fetch(`/api/books/${book.id}/pages?from=${from}&to=${to}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Could not load pages.");
        const data = (await res.json()) as { pages?: PageRow[] };
        const rows = Array.isArray(data.pages) ? data.pages : [];
        if (rows.length) {
          mergePages(rows);
          setLoadedTo((prev) => Math.max(prev, ...rows.map((row) => row.pageNo)));
        } else {
          setLoadedTo((prev) => Math.max(prev, to));
        }
        setError("");
        return rows;
      } catch {
        setError("Some pages could not load. Check your connection and try again.");
        return [];
      } finally {
        requested.current.delete(key);
        setLoading(false);
      }
    },
    [book.id, mergePages],
  );

  useEffect(() => {
    void loadRange(1, Math.min(lastPage, CHUNK));
  }, [loadRange, lastPage]);

  const textPages = useMemo(
    () =>
      pages
        .filter((row): row is { pageNo: number; data: TextPageData } => isTextData(row.data))
        .map((row) => ({ pageNo: row.pageNo, data: row.data })),
    [pages],
  );

  useEffect(() => {
    if (!isText || statsLoaded.current || !textPages.length) return;
    statsLoaded.current = true;
    setStats(analyzePages(textPages));
  }, [isText, textPages]);

  const blocks = useMemo(() => {
    if (!isText || !stats) return [];
    return buildBlocks(textPages, settings, stats);
  }, [isText, stats, textPages, settings]);

  const headings = useMemo(
    () =>
      blocks
        .map((block, index) => ({ block, index }))
        .filter(
          (item) =>
            item.block.type === "text" &&
            item.block.k !== "none" &&
            item.block.k !== "p" &&
            item.block.k !== "c",
        )
        .map((item) => {
          const block = item.block as TextBlock;
          return {
            index: item.index,
            page: block.spans[0]?.p ?? 1,
            level: block.k,
            text: block.spans.map((s) => s.t).join(" "),
          };
        }),
    [blocks],
  );

  const bookmarkSet = useMemo(() => {
    const set = new Set<string>();
    for (const mark of bookmarks) set.add(`${mark.p}:${mark.l}`);
    return set;
  }, [bookmarks]);

  // ---------- position ----------

  const savePosition = useCallback(
    (next: Position) => {
      try {
        localStorage.setItem(POS_KEY(book.id), JSON.stringify(next));
      } catch {
        // Storage can be full or blocked. The database still saves.
      }
      void fetch(`/api/books/${book.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position: next }),
        keepalive: true,
      }).catch(() => undefined);
    },
    [book.id],
  );

  const scheduleSave = useCallback(
    (next: Position) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => savePosition(next), 800);
    },
    [savePosition],
  );

  const updatePosition = useCallback(
    (next: Position) => {
      const clamped: Position = {
        p: Math.max(1, Math.min(lastPage, next.p)),
        l: Math.max(0, next.l),
      };
      if (samePosition(positionRef.current, clamped)) return;
      positionRef.current = clamped;
      setPosition(clamped);
      scheduleSave(clamped);
    },
    [lastPage, scheduleSave],
  );

  useEffect(() => {
    void fetch(`/api/books/${book.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lastOpenedAt: true }),
    }).catch(() => undefined);
  }, [book.id]);

  useEffect(() => {
    const onHide = () => {
      if (document.hidden) {
        if (saveTimer.current) {
          clearTimeout(saveTimer.current);
          savePosition(positionRef.current);
        }
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [savePosition]);

  useEffect(() => {
    if (book.position) return;
    try {
      const raw = localStorage.getItem(POS_KEY(book.id));
      if (!raw) return;
      const parsed = JSON.parse(raw) as Position;
      if (typeof parsed.p === "number") {
        const next = { p: parsed.p, l: parsed.l || 0 };
        positionRef.current = next;
        setPosition(next);
      }
    } catch {
      // Ignore.
    }
  }, [book.id, book.position]);

  // ---------- settings ----------

  useEffect(() => {
    loadFont(settings.font);
  }, [settings.font]);

  useEffect(() => {
    const local = readLocalSettings();
    if (local.font !== initialSettings.font || local.fs !== initialSettings.fs) {
      setSettings(local);
    }
  }, [initialSettings.font, initialSettings.fs]);

  const applySettings = useCallback(
    (next: Settings) => {
      setSettings(next);
      setLive(null);
      setSheet(null);
      writeLocalSettings(next);
      void fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: next }),
      }).catch(() => undefined);
      note("Settings saved");
    },
    [note],
  );

  // ---------- navigation ----------

  const jumpToBlock = useCallback((index: number, smooth = false) => {
    const el = blockEls.current.get(index);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - TOP;
    window.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  }, []);

  const jumpToPosition = useCallback(
    (target: Position, smooth = false) => {
      if (!blocks.length) return;
      const index = blocks.findIndex(
        (block) =>
          block.type === "text" &&
          (block.spans[0].p > target.p ||
            (block.spans[0].p === target.p && block.spans[0].l >= target.l)),
      );
      jumpToBlock(index < 0 ? 0 : index, smooth);
    },
    [blocks, jumpToBlock],
  );

  // Wait until the requested page's chunk has rendered before scrolling.
  // This keeps page jumps to unloaded chunks from falling back to page one.
  useEffect(() => {
    if (!pendingGoto || !isText || !blocks.length) return;
    const hasTarget = blocks.some(
      (block) =>
        block.type === "text" &&
        (block.spans[0].p > pendingGoto.p ||
          (block.spans[0].p === pendingGoto.p && block.spans[0].l >= pendingGoto.l)),
    );
    if (!hasTarget) return;
    jumpToPosition(pendingGoto);
    updatePosition(pendingGoto);
    setPendingGoto(null);
  }, [blocks, isText, jumpToPosition, pendingGoto, updatePosition]);

  // Restore once, after the first chunk is built.
  useEffect(() => {
    if (!isText || !blocks.length || restored.current) return;
    restored.current = true;
    const go = () => jumpToPosition(positionRef.current);
    go();
    loadFont(settings.font, go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks.length, isText]);

  // After Done, keep the same reading spot in the new typography.
  const settingsSignature = JSON.stringify(settings);
  useEffect(() => {
    if (!restored.current || !isText || mode !== "scroll") return;
    jumpToPosition(positionRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSignature]);

  useEffect(() => {
    if (mode !== "scroll" || !isText || !restored.current) return;
    requestAnimationFrame(() => jumpToPosition(positionRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const onScroll = useCallback(() => {
    if (mode !== "scroll") return;
    if (scrollTick.current) return;
    scrollTick.current = true;
    requestAnimationFrame(() => {
      scrollTick.current = false;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      setPct(max > 0 ? Math.min(100, Math.round((window.scrollY / max) * 100)) : 0);

      if (!isText) {
        for (let i = 0; i < comicDataRef.current.length; i++) {
          const row = comicDataRef.current[i];
          const el = comicEls.current.get(row.pageNo);
          if (!el) continue;
          if (el.getBoundingClientRect().bottom > TOP) {
            updatePosition({ p: row.pageNo, l: 0 });
            break;
          }
        }
        if (loadedTo < lastPage && max - window.scrollY < 900) {
          void loadRange(loadedTo + 1, Math.min(lastPage, loadedTo + CHUNK));
        }
        return;
      }

      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (block.type !== "text") continue;
        const el = blockEls.current.get(i);
        if (!el) continue;
        if (el.getBoundingClientRect().bottom > TOP) {
          const found = { p: block.spans[0].p, l: block.spans[0].l };
          updatePosition(found);
          if (found.p >= loadedTo - 2 && loadedTo < lastPage) {
            void loadRange(loadedTo + 1, Math.min(lastPage, loadedTo + CHUNK));
          }
          break;
        }
      }
    });
  }, [blocks, isText, lastPage, loadRange, loadedTo, mode, updatePosition]);

  useEffect(() => {
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [onScroll]);

  // ---------- swipe ----------

  useEffect(() => {
    if (mode !== "swipe" || !isText) return;
    const el = measureRef.current;
    if (!el || !blocks.length) return;
    const children = Array.from(el.children) as HTMLElement[];
    const avail = Math.max(200, window.innerHeight - 52 - 84 - 24);
    const out: Block[][] = [];
    let current: Block[] = [];
    let used = 0;

    children.forEach((child, index) => {
      const style = getComputedStyle(child);
      const height =
        child.getBoundingClientRect().height +
        (parseFloat(style.marginTop) || 0) +
        (parseFloat(style.marginBottom) || 0);
      if (current.length && used + height > avail) {
        out.push(current);
        current = [];
        used = 0;
      }
      current.push(blocks[index]);
      used += height;
    });
    if (current.length) out.push(current);
    setSwipePages(out);
  }, [mode, isText, blocks]);

  useEffect(() => {
    if (!isText || mode !== "swipe" || !swipePages.length) return;
    const target = positionRef.current;
    let index = swipePages.findIndex((page) =>
      page.some(
        (block) =>
          block.type === "text" &&
          (block.spans[0].p > target.p ||
            (block.spans[0].p === target.p && block.spans[0].l >= target.l)),
      ),
    );
    if (index < 0) index = 0;
    setSwipeIndex(index);
    // Only when the pagination changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swipePages.length]);

  useEffect(() => {
    if (mode !== "swipe") return;
    if (isText) {
      if (
        loadedTo < lastPage &&
        swipePages.length > 0 &&
        swipeIndex >= swipePages.length - 2
      ) {
        void loadRange(loadedTo + 1, Math.min(lastPage, loadedTo + CHUNK));
      }
      return;
    }
    if (comicIndex + 1 > loadedTo) {
      void loadRange(comicIndex, Math.min(lastPage, comicIndex + CHUNK));
    }
  }, [comicIndex, isText, lastPage, loadRange, loadedTo, mode, swipeIndex, swipePages.length]);

  const goSwipe = useCallback(
    (delta: number) => {
      if (isText) {
        setSwipeIndex((current) => {
          const next = Math.max(0, Math.min(swipePages.length - 1, current + delta));
          const target = swipePages[next]?.find((block) => block.type === "text") as
            | TextBlock
            | undefined;
          if (target) updatePosition({ p: target.spans[0].p, l: target.spans[0].l });
          return next;
        });
        return;
      }
      setComicIndex((current) => {
        const next = Math.max(1, Math.min(lastPage, current + delta));
        updatePosition({ p: next, l: 0 });
        return next;
      });
    },
    [isText, lastPage, swipePages, updatePosition],
  );

  useEffect(() => {
    if (mode !== "swipe") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") goSwipe(1);
      if (event.key === "ArrowLeft") goSwipe(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goSwipe, mode]);

  // ---------- bookmarks ----------

  const bookmarkHere = bookmarks.find((b) => b.p === position.p && b.l === position.l) ?? null;

  const currentExcerpt = useCallback(
    (target: Position) => {
      const block = blocks.find(
        (b) => b.type === "text" && b.spans.some((s) => s.p === target.p && s.l === target.l),
      );
      if (!block || block.type !== "text") return "";
      return block.spans.map((s) => s.t).join(" ").slice(0, 90);
    },
    [blocks],
  );

  const addBookmark = useCallback(async () => {
    const target = positionRef.current;
    try {
      const res = await fetch(`/api/books/${book.id}/bookmarks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ p: target.p, l: target.l, s: currentExcerpt(target) }),
      });
      if (!res.ok) throw new Error("failed");
      const data = (await res.json()) as { bookmarks?: Bookmark[] };
      setBookmarks(data.bookmarks ?? []);
      note(`Bookmarked, page ${target.p}`);
    } catch {
      note("Could not save the bookmark.");
    }
  }, [book.id, currentExcerpt, note]);

  const removeBookmark = useCallback(
    async (mark: Bookmark) => {
      setBookmarks((list) => list.filter((b) => !(b.p === mark.p && b.l === mark.l)));
      try {
        const res = await fetch(`/api/books/${book.id}/bookmarks?p=${mark.p}&l=${mark.l}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error("failed");
        const data = (await res.json()) as { bookmarks?: Bookmark[] };
        setBookmarks(data.bookmarks ?? []);
        note("Bookmark removed");
      } catch {
        note("Could not remove the bookmark.");
      }
    },
    [book.id, note],
  );

  // ---------- search and contents ----------

  const ensureAll = useCallback(async () => {
    if (loadedTo >= lastPage || allLoading) return;
    setAllLoading(true);
    let from = loadedTo + 1;
    let guard = 0;
    while (from <= lastPage && guard < 200) {
      guard += 1;
      const to = Math.min(lastPage, from + CHUNK - 1);
      await loadRange(from, to);
      from = to + 1;
    }
    setAllLoading(false);
  }, [allLoading, lastPage, loadRange, loadedTo]);

  useEffect(() => {
    const query = searchQuery.trim().toLowerCase();
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      const out: Array<{ index: number; text: string; page: number }> = [];
      for (let i = 0; i < blocks.length && out.length < 200; i++) {
        const block = blocks[i];
        if (block.type !== "text") continue;
        const text = block.spans.map((s) => s.t).join(" ");
        const at = text.toLowerCase().indexOf(query);
        if (at >= 0) {
          out.push({
            index: i,
            page: block.spans[0].p,
            text: text.slice(Math.max(0, at - 30), at + 90),
          });
        }
      }
      setSearchResults(out);
    }, 250);
    return () => clearTimeout(timer);
  }, [blocks, searchQuery]);

  const gotoPage = useCallback(async () => {
    const raw = gotoValue.trim();
    const page = Number(raw);
    if (!raw || !Number.isSafeInteger(page) || page < 1 || page > lastPage) {
      note(raw ? `Enter a page from 1 to ${lastPage}.` : "Enter a page number first.");
      gotoInputRef.current?.focus();
      gotoInputRef.current?.select();
      return;
    }

    const target = { p: page, l: 0 };
    if (isText) setPendingGoto(target);

    if (!pages.some((row) => row.pageNo === page)) {
      const from = Math.max(1, page - 1);
      const rows = await loadRange(from, Math.min(lastPage, from + CHUNK - 1));
      const loaded = rows.some((row) => row.pageNo === page) ||
        pages.some((row) => row.pageNo === page);
      if (!loaded) {
        setPendingGoto(null);
        note(`Could not load page ${page}. Check your connection and try again.`);
        return;
      }
    }

    updatePosition(target);
    if (!isText) setComicIndex(page);
    setSheet(null);
    setGotoValue("");
    note(`Page ${page}`);
  }, [gotoValue, isText, lastPage, loadRange, note, pages, updatePosition]);

  useEffect(() => {
    if (sheet !== "goto") return;
    const frame = window.requestAnimationFrame(() => {
      gotoInputRef.current?.focus();
      gotoInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [sheet]);

  // ---------- render helpers ----------

  const assetUrl = (assetId: string) => `/api/books/${book.id}/assets/${assetId}`;

  function renderBlock(block: Block, index: number) {
    if (block.type === "img") {
      return (
        <figure key={`img${index}`}>
          <img
            src={assetUrl(block.assetId)}
            alt=""
            loading="lazy"
            style={{
              width: block.w || undefined,
              maxWidth: "100%",
              aspectRatio: block.w && block.h ? `${block.w} / ${block.h}` : undefined,
            }}
          />
        </figure>
      );
    }
    if (block.type === "table") {
      if (block.rows.length < 2) {
        return (
          <p key={`tb${index}`}>
            {block.rows.map((row) => row.join(" ")).join(" ")}
          </p>
        );
      }
      return (
        <div className="tw" key={`tb${index}`}>
          <table>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    const marked = block.spans.some((s) => bookmarkSet.has(`${s.p}:${s.l}`));
    const cls =
      (block.k === "none" ? "" : block.k + (block.ctr || block.k === "h1" || block.k === "c" ? " ctr" : "")) +
      (block.sb ? " sb" : "") +
      (marked ? " bm" : "");

    return (
      <p
        key={`p${index}`}
        className={cls.trim() || undefined}
        ref={(el) => {
          if (el) blockEls.current.set(index, el);
          else blockEls.current.delete(index);
        }}
      >
        {block.spans.map((span, si) => (
          <span key={si}>
            {span.r.map(([text, flags], ri) => {
              let node: React.ReactNode = text;
              if (flags & 2) node = <i>{node}</i>;
              if (flags & 1) node = <b>{node}</b>;
              return <Fragment key={ri}>{node}</Fragment>;
            })}
          </span>
        ))}
      </p>
    );
  }

  const comicData = pages
    .filter((row) => !isTextData(row.data))
    .map((row) => ({ pageNo: row.pageNo, data: row.data as ComicPageData }));

  comicDataRef.current = comicData;

  const currentComic = comicData.find((row) => row.pageNo === comicIndex);

  const currentPage = isText ? position.p : comicIndex;

  // ---------- view ----------

  const measureWidth = typeof window === "undefined" ? 375 : window.innerWidth;

  return (
    <div className="reader-shell" style={settingsVars(settings)}>
      <div className="rbar">
        <Link className="btn icon" href="/home" aria-label="Back to library">
          ‹
        </Link>
        <span className="title">{book.title}</span>
        <button
          className="btn icon"
          aria-label={bookmarkHere ? "Remove bookmark" : "Bookmark this spot"}
          aria-pressed={Boolean(bookmarkHere)}
          onClick={() => (bookmarkHere ? removeBookmark(bookmarkHere) : addBookmark())}
        >
          {bookmarkHere ? "★" : "☆"}
        </button>
        <button className="btn labelled" onClick={() => setSheet("settings")}>
          Aa
        </button>
        <button className="btn icon" aria-label="Menu" onClick={() => setSheet("menu")}>
          ⋯
        </button>
      </div>

      {mode === "scroll" && isText ? (
        <div className="rprogress">
          <i style={{ width: `${pct}%` }} />
        </div>
      ) : null}

      {error ? (
        <p className="note error" style={{ margin: 12 }} role="alert">
          {error}
        </p>
      ) : null}

      {isText ? (
        mode === "scroll" ? (
          <div className={`rtext${settings.ind ? " ind" : ""}`}>
            {blocks.length ? (
              blocks.map((block, index) => renderBlock(block, index))
            ) : (
              <p className="muted">{loading ? "Loading…" : "This book has no saved text."}</p>
            )}
            {loading ? <p className="muted">Loading…</p> : null}
          </div>
        ) : (
          <>
            <div
              className="swipe"
              style={{ top: "calc(52px + var(--safe-t))" }}
              onTouchStart={(e) => {
                touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
              }}
              onTouchEnd={(e) => {
                const start = touch.current;
                touch.current = null;
                if (!start) return;
                const dx = e.changedTouches[0].clientX - start.x;
                const dy = e.changedTouches[0].clientY - start.y;
                if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) goSwipe(dx < 0 ? 1 : -1);
              }}
            >
              <div className="swipe-body">
                <div className="swipe-page">
                  {swipePages[swipeIndex]?.length
                    ? swipePages[swipeIndex].map((block, index) => renderBlock(block, index))
                    : null}
                </div>
              </div>
              <div className="swipe-count">
                {swipeIndex + 1} / {swipePages.length || 1} · page {position.p}
              </div>
              <div className="swipe-nav">
                <button
                  className="btn"
                  onClick={() => goSwipe(-1)}
                  disabled={swipeIndex <= 0}
                >
                  Previous
                </button>
                <button
                  className="btn primary"
                  onClick={() => goSwipe(1)}
                  disabled={swipeIndex >= swipePages.length - 1}
                >
                  Next
                </button>
              </div>
            </div>

            {/* Off-screen copy used only to measure page heights. */}
            <div
              ref={measureRef}
              className="swipe-page"
              aria-hidden="true"
              style={{
                position: "fixed",
                left: -99999,
                top: 0,
                width: measureWidth,
                height: "auto",
                paddingTop: 0,
                paddingBottom: 0,
                visibility: "hidden",
              }}
            >
              {blocks.map((block, index) => renderBlock(block, index))}
            </div>
          </>
        )
      ) : mode === "scroll" ? (
        <div style={{ padding: "10px 0 40px" }}>
          {comicData.map((row) =>
            row.data.assetId ? (
              <div
                key={row.pageNo}
                ref={(el) => {
                  if (el) comicEls.current.set(row.pageNo, el);
                  else comicEls.current.delete(row.pageNo);
                }}
              >
                <ComicPage
                  src={assetUrl(row.data.assetId)}
                  width={row.data.w || 800}
                  height={row.data.h || 1200}
                  settings={settings}
                  active={row.pageNo === position.p}
                />
              </div>
            ) : null,
          )}
          {loading ? <p className="muted" style={{ textAlign: "center" }}>Loading…</p> : null}
        </div>
      ) : (
        <div
          className="swipe"
          style={{ top: "calc(52px + var(--safe-t))" }}
          onTouchStart={(e) => {
            touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          }}
          onTouchEnd={(e) => {
            const start = touch.current;
            touch.current = null;
            if (!start) return;
            const dx = e.changedTouches[0].clientX - start.x;
            const dy = e.changedTouches[0].clientY - start.y;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) goSwipe(dx < 0 ? 1 : -1);
          }}
        >
          <div
            className="swipe-body"
            style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 8 }}
          >
            {currentComic?.data.assetId ? (
              <ComicPage
                key={currentComic.pageNo}
                src={assetUrl(currentComic.data.assetId)}
                width={currentComic.data.w || 800}
                height={currentComic.data.h || 1200}
                settings={settings}
                active
              />
            ) : (
              <p className="muted">{loading ? "Loading…" : "Page not saved."}</p>
            )}
          </div>
          <div className="swipe-count">
            {comicIndex} / {lastPage}
          </div>
          <div className="swipe-nav">
            <button className="btn" onClick={() => goSwipe(-1)} disabled={comicIndex <= 1}>
              Previous
            </button>
            <button className="btn primary" onClick={() => goSwipe(1)} disabled={comicIndex >= lastPage}>
              Next
            </button>
          </div>
        </div>
      )}

      {settings.foot && isText && mode === "scroll" ? (
        <div className="rfoot">
          <span>
            Page {currentPage} of {lastPage}
          </span>
          <span>{pct}%</span>
        </div>
      ) : null}

      <div className="dim" style={{ opacity: overlay.dim / 100 }} />
      <div className="warm" style={{ opacity: overlay.wm / 100 }} />

      {sheet === "settings" ? (
        <SettingsSheet
          settings={settings}
          kind={book.kind}
          onLive={setLive}
          onApply={applySettings}
          onCancel={() => {
            setLive(null);
            setSheet(null);
          }}
        />
      ) : null}

      {sheet === "menu" ? (
        <SheetFrame title="Menu" onClose={() => setSheet(null)}>
          <div className="seg" style={{ margin: "4px 0 14px" }} role="group" aria-label="Reading mode">
            <button aria-selected={mode === "scroll"} onClick={() => setMode("scroll")}>
              Scroll
            </button>
            <button aria-selected={mode === "swipe"} onClick={() => setMode("swipe")}>
              Swipe
            </button>
          </div>
          {[
            ["Bookmarks", "bookmarks"],
            ["Contents", "contents"],
            ["Search", "search"],
            ["Go to page", "goto"],
          ].map(([label, target]) => (
            <button
              key={target}
              className="listgo"
              style={{ marginBottom: 8 }}
              onClick={() => setSheet(target as SheetKind)}
            >
              <small>{label}</small>
              <span>{target === "goto" ? `Page ${currentPage} of ${lastPage}` : ""}</span>
            </button>
          ))}
          <p className="small muted">
            {isText ? `Page ${currentPage} of ${lastPage}` : `Page ${comicIndex} of ${lastPage}`} ·{" "}
            {pct}% read
          </p>
        </SheetFrame>
      ) : null}

      {sheet === "bookmarks" ? (
        <SheetFrame title="Bookmarks" onClose={() => setSheet(null)}>
          <button className="btn block" onClick={() => (bookmarkHere ? removeBookmark(bookmarkHere) : addBookmark())}>
            {bookmarkHere ? "Remove bookmark at this spot" : `Bookmark this spot, page ${position.p}`}
          </button>
          <div style={{ marginTop: 12 }}>
            {bookmarks.length ? (
              bookmarks.map((mark) => (
                <div className="listrow" key={`${mark.p}:${mark.l}`}>
                  <button
                    className="listgo"
                    onClick={() => {
                      setSheet(null);
                      if (isText) {
                        updatePosition({ p: mark.p, l: mark.l });
                        jumpToPosition({ p: mark.p, l: mark.l });
                        if (mode === "swipe") {
                          const index = swipePages.findIndex((page) =>
                            page.some(
                              (b) =>
                                b.type === "text" &&
                                (b.spans[0].p > mark.p ||
                                  (b.spans[0].p === mark.p && b.spans[0].l >= mark.l)),
                            ),
                          );
                          if (index >= 0) setSwipeIndex(index);
                        }
                      } else {
                        setComicIndex(mark.p);
                        updatePosition({ p: mark.p, l: 0 });
                      }
                    }}
                  >
                    <small>Page {mark.p}</small>
                    <span>{mark.s || "Bookmark"}</span>
                  </button>
                  <button
                    className="btn icon"
                    aria-label={`Delete bookmark on page ${mark.p}`}
                    onClick={() => removeBookmark(mark)}
                  >
                    ×
                  </button>
                </div>
              ))
            ) : (
              <p className="small muted">
                No bookmarks yet. Your position is saved automatically, so you can close this tab
                and pick up where you stopped.
              </p>
            )}
          </div>
        </SheetFrame>
      ) : null}

      {sheet === "contents" ? (
        <SheetFrame title="Contents" onClose={() => setSheet(null)}>
          {headings.length ? (
            headings.map((heading) => (
              <button
                key={heading.index}
                className="listgo"
                style={{
                  marginBottom: 8,
                  paddingLeft: heading.level === "h1" ? 12 : heading.level === "h2" ? 24 : 36,
                }}
                onClick={() => {
                  setSheet(null);
                  if (mode === "swipe") {
                    const index = swipePages.findIndex((page) =>
                      page.some(
                        (b) =>
                          b.type === "text" &&
                          (b.spans[0].p > heading.page ||
                            (b.spans[0].p === heading.page && b.spans[0].l >= 0)),
                      ),
                    );
                    if (index >= 0) setSwipeIndex(index);
                  } else {
                    jumpToBlock(heading.index, true);
                  }
                  updatePosition({ p: heading.page, l: 0 });
                }}
              >
                <small>Page {heading.page}</small>
                <span>{heading.text}</span>
              </button>
            ))
          ) : (
            <p className="small muted">
              {loading || allLoading ? "Loading pages…" : "No headings found in this book."}
            </p>
          )}
          {loadedTo < lastPage ? (
            <button
              className="btn block ghost"
              onClick={() => void ensureAll()}
              disabled={allLoading}
            >
              {allLoading ? "Loading all pages…" : "Load all pages"}
            </button>
          ) : null}
        </SheetFrame>
      ) : null}

      {sheet === "search" ? (
        <SheetFrame title="Search" onClose={() => setSheet(null)}>
          <input
            className="input"
            type="search"
            placeholder="Search the text"
            autoComplete="off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <p className="small muted">
            {searchQuery.trim().length > 1
              ? searchResults.length >= 200
                ? "200+ matches"
                : `${searchResults.length} matches`
              : "Type at least 2 letters"}
          </p>
          {loadedTo < lastPage ? (
            <button className="btn block ghost" onClick={() => void ensureAll()} disabled={allLoading}>
              {allLoading ? "Loading all pages…" : "Search the whole book"}
            </button>
          ) : null}
          <div style={{ marginTop: 8 }}>
            {searchResults.map((result) => (
              <button
                key={result.index}
                className="listgo"
                style={{ marginBottom: 8 }}
                onClick={() => {
                  setSheet(null);
                  if (mode === "swipe") {
                    const index = swipePages.findIndex((page) =>
                      page.some(
                        (b) =>
                          b.type === "text" &&
                          (b.spans[0].p > result.page ||
                            (b.spans[0].p === result.page && b.spans[0].l >= 0)),
                      ),
                    );
                    if (index >= 0) setSwipeIndex(index);
                  } else {
                    jumpToBlock(result.index, true);
                  }
                  updatePosition({ p: result.page, l: 0 });
                }}
              >
                <small>Page {result.page}</small>
                <span>{result.text}</span>
              </button>
            ))}
          </div>
        </SheetFrame>
      ) : null}

      {sheet === "goto" ? (
        <SheetFrame title="Go to page" onClose={() => setSheet(null)}>
          <p className="small muted">This book has {lastPage} pages.</p>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void gotoPage();
            }}
          >
            <input
              ref={gotoInputRef}
              className="input"
              type="text"
              inputMode="numeric"
              enterKeyHint="go"
              pattern="[0-9]*"
              autoComplete="off"
              spellCheck={false}
              maxLength={10}
              aria-label="Page number"
              placeholder="Enter page number"
              value={gotoValue}
              onChange={(e) => setGotoValue(e.target.value.replace(/[^0-9]/g, ""))}
            />
            <button className="btn primary" type="submit">
              Go
            </button>
          </form>
        </SheetFrame>
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
