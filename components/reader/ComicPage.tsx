"use client";

import { useState } from "react";

/**
 * Display private comic files as native images.
 *
 * The asset endpoint authenticates the reader, then redirects the image request
 * to a short-lived private-storage URL. Native <img> can display that image
 * cross-origin without canvas/CORS restrictions, and avoids an extra full-size
 * copy of every page in browser memory.
 */
export default function ComicPage({
  src,
  width,
  height,
  active,
}: {
  src: string;
  width: number;
  height: number;
  settings?: { cd: boolean; ct: number };
  active?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className="comic-page"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {failed ? (
        <p className="muted small" role="status" style={{ padding: 16, textAlign: "center" }}>
          This page image could not load. Reopen the book to retry.
        </p>
      ) : (
        <img
          src={src}
          alt="Comic page"
          loading={active ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={active ? "high" : "auto"}
          onLoad={() => setFailed(false)}
          onError={() => setFailed(true)}
          draggable={false}
        />
      )}
    </div>
  );
}
