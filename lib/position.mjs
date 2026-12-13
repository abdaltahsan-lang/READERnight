export const MODES = ["text", "page", "strip", "panel"];

export function pageNumber(value, total) {
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n <= total ? n : null;
}

export function cleanPosition(p, total) {
  if (!p || !pageNumber(p.n, total) || !MODES.includes(p.mode)) return null;
  if (!Number.isInteger(p.panel) || p.panel < 0 || p.panel > 9999) return null;
  if (!Number.isInteger(p.block) || p.block < 0 || p.block > 100000) return null;
  if (!Number.isFinite(p.offset) || p.offset < 0 || p.offset > 1) return null;
  if (!["ltr", "rtl"].includes(p.dir)) return null;
  return {
    n: Number(p.n),
    mode: p.mode,
    panel: p.panel,
    block: p.block,
    offset: Math.round(p.offset * 100000) / 100000,
    dir: p.dir
  };
}

export function orderedPanels(panels, dir = "ltr") {
  return [...panels].sort((a, b) => {
    const row = (a.row ?? 0) - (b.row ?? 0);
    if (row) return row;
    const ax = a.box?.[0] ?? 0;
    const bx = b.box?.[0] ?? 0;
    return dir === "rtl" ? bx - ax : ax - bx;
  });
}

export function initialPosition(mode = "text") {
  return { n: 1, mode, panel: 0, block: 0, offset: 0, dir: "ltr" };
}