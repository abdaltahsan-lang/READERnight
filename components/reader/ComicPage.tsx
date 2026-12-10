"use client";

import { useEffect, useRef, useState } from "react";
import { comicKey, paintComic, type ComicSettings } from "@/lib/reader/comic";

const MAX_RENDER_WIDTH = 1200;

/**
 * Loads one page near the viewport. The stored image stays full quality;
 * only the display canvas is sized to the reader, keeping pixel processing light.
 */
export default function ComicPage({
  src,
  width,
  height,
  settings,
  active,
}: {
  src: string;
  width: number;
  height: number;
  settings: ComicSettings;
  active?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useRef<HTMLImageElement | null>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const key = comicKey(settings);

  useEffect(() => {
    if (active) {
      setNear(true);
      return;
    }
    const el = wrap.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => setNear(entry.isIntersecting)),
      { rootMargin: "500px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);

  useEffect(() => {
    if (!near) {
      const el = canvas.current;
      if (el) {
        el.width = 1;
        el.height = 1;
      }
      source.current = null;
      setFailed(false);
      return;
    }

    let cancelled = false;
    const target = canvas.current;
    if (!target) return;

    const draw = () => {
      const img = source.current;
      if (!img || cancelled || !target) return;

      const displayWidth = wrap.current?.clientWidth || MAX_RENDER_WIDTH;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      const renderWidth = Math.max(
        1,
        Math.min(
          img.naturalWidth,
          MAX_RENDER_WIDTH,
          Math.round(displayWidth * pixelRatio),
        ),
      );
      const renderHeight = Math.max(
        1,
        Math.round((renderWidth * img.naturalHeight) / img.naturalWidth),
      );

      target.width = renderWidth;
      target.height = renderHeight;
      const ctx = target.getContext("2d");
      if (!ctx) {
        setFailed(true);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, renderWidth, renderHeight);

      // Keep the original page visible even if optional edge processing fails.
      try {
        paintComic(target, settings);
      } catch {
        // Pixel processing can be unavailable on some browsers/devices.
      }
      setFailed(false);
    };

    if (!source.current) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (cancelled) return;
        source.current = img;
        draw();
      };
      img.onerror = () => {
        if (!cancelled) setFailed(true);
      };
      img.src = src;
    } else {
      draw();
    }

    return () => {
      cancelled = true;
    };
    // settings fields are captured through comicKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, src, key]);

  return (
    <div
      ref={wrap}
      className="comic-page"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <canvas ref={canvas} aria-label="Comic page" />
      {failed ? (
        <p className="muted small" role="status" style={{ padding: 16, textAlign: "center" }}>
          This page image could not load. Reopen the book to retry.
        </p>
      ) : null}
    </div>
  );
}
