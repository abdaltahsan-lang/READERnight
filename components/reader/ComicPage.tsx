"use client";

import { useEffect, useRef, useState } from "react";
import { comicKey, paintComic, type ComicSettings } from "@/lib/reader/comic";

/**
 * One comic page. Loads only near the viewport and darkens page-edge gaps,
 * and releases the canvas when it scrolls far away (like the prototype).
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
      { rootMargin: "1500px 0px" },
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
      return;
    }

    let cancelled = false;
    const target = canvas.current;
    if (!target) return;

    const draw = () => {
      const img = source.current;
      if (!img || cancelled || !target) return;
      target.width = img.naturalWidth;
      target.height = img.naturalHeight;
      const ctx = target.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      paintComic(target, settings);
    };

    if (!source.current) {
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      img.onload = () => {
        source.current = img;
        draw();
      };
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
    </div>
  );
}
