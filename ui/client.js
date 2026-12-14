export const defaults = { theme: "dark", font: "serif", size: 20, line: 1.65, width: 70, align: "left", dimmer: 0, warm: 0, weight: 400, letterSpacing: 0, wordSpacing: 0, sideMargin: 20, paragraphGap: 0.7, italic: false, underline: false, smallCaps: false, uppercase: false, indent: true };
export const langs = [["eng","English"],["ben","বাংলা"],["jpn","日本語"],["eng+ben","English + বাংলা"],["eng+jpn","English + 日本語"]];

export async function api(op, data = {}, options = {}) {
  const res = await fetch("/api/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...data }),
    cache: "no-store",
    ...options
  });
  const json = await res.json().catch(() => ({ error: "Unexpected server response." }));
  if (!res.ok) throw new Error(json.error || "Request failed.");
  return json;
}

export function art(book, name) {
  return `/api/asset/${encodeURIComponent(book)}/${encodeURIComponent(name)}`;
}

export function msg(e) {
  return e instanceof Error ? e.message : String(e);
}

export function bytes(v) {
  v = Number(v || 0);
  if (v < 1024) return `${v} B`;
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KiB`;
  return `${(v / 1048576).toFixed(1)} MiB`;
}

export function cache(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function cached(key) {
  try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
}