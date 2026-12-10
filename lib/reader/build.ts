import type { RawLine, RawRun, TextPageData } from "@/lib/types";
import type { Settings } from "@/lib/settings";

// Faithful port of the prototype's build(): it turns raw PDF lines into
// paragraphs, headings, tables and figures at render time.

export interface Segment {
  t: string;
  r: RawRun[];
  p: number;
  l: number;
}

export type ParaKind = "p" | "h1" | "h2" | "h3" | "c" | "none";

export interface TextBlock {
  type: "text";
  k: ParaKind;
  ctr: boolean;
  sb: boolean;
  spans: Segment[];
  p: number;
  l: number;
}

export interface ImageBlock {
  type: "img";
  assetId: string;
  w: number;
  h: number;
  p: number;
}

export interface TableBlock {
  type: "table";
  rows: string[][];
  p: number;
}

export type Block = TextBlock | ImageBlock | TableBlock;

export interface PageLike {
  pageNo: number;
  data: TextPageData;
}

export interface Stats {
  bs: number;
  useB: boolean;
}

export function analyzePages(pages: PageLike[]): Stats {
  const counts: Record<number, number> = {};
  let bold = 0;
  let total = 0;

  for (const page of pages) {
    for (const line of page.data.lines ?? []) {
      const key = Math.round((line.h || 0) * 2) / 2;
      counts[key] = (counts[key] || 0) + line.t.length;
      total++;
      if (line.r && line.r.every((run) => run[1] & 1)) bold++;
    }
  }

  const keys = Object.keys(counts).sort((a, b) => counts[Number(b)] - counts[Number(a)]);
  const bs = Number(keys[0]) || 10;
  return { bs, useB: bold < total * 0.35 };
}

const END = /[.!?।:;"”’)\]]$/;

function runsOf(line: RawLine): RawRun[] {
  return (line.r || [[line.t, 0]]).map((run) => [run[0], run[1]] as RawRun);
}

function segmentOf(line: RawLine, pageNo: number): Segment {
  return { t: line.t, r: runsOf(line), p: pageNo, l: line.i };
}

function kindOf(
  line: RawLine,
  left: number,
  right: number,
  stats: Stats,
): { k: ParaKind; ctr: boolean } {
  const ratio = (line.h || stats.bs) / stats.bs;
  const width = right - left;
  const n = line.t.length;
  const ctr =
    line.x0 != null &&
    width > 0 &&
    Math.abs((line.x0 + line.x1) / 2 - (left + right) / 2) < width * 0.03 &&
    line.x0 > left + width * 0.06;

  let k: ParaKind = "p";
  if (n >= 3 && ratio >= 1.6) k = "h1";
  else if (n >= 3 && ratio >= 1.3) k = "h2";
  else if (
    (n >= 3 && ratio >= 1.12) ||
    (stats.useB &&
      n >= 3 &&
      n < 80 &&
      !!line.r &&
      line.r.every((run) => run[1] & 1) &&
      !/[.,;:]$/.test(line.t))
  ) {
    k = "h3";
  }

  if (k === "p" && ctr && n < 70) k = "c";
  return { k, ctr };
}

export function buildBlocks(pages: PageLike[], settings: Settings, stats: Stats): Block[] {
  const blocks: Block[] = [];
  let current: TextBlock | TableBlock | null = null;

  const push = () => {
    if (current) blocks.push(current);
    current = null;
  };

  const add = (line: RawLine, pageNo: number) => {
    if (current && current.type === "table") push();
    if (!current) {
      current = {
        type: "text",
        k: "none",
        ctr: false,
        sb: false,
        spans: [segmentOf(line, pageNo)],
        p: pageNo,
        l: line.i,
      };
      return;
    }

    const para = current as TextBlock;
    const last = para.spans[para.spans.length - 1];
    if (settings.hyph && /[\p{L}]-$/u.test(last.t) && /^\p{Ll}/u.test(line.t)) {
      last.t = last.t.slice(0, -1);
      const run = last.r[last.r.length - 1];
      if (run) run[0] = run[0].slice(0, -1);
    } else {
      last.t += " ";
      const run = last.r[last.r.length - 1];
      if (run) run[0] += " ";
    }
    para.spans.push(segmentOf(line, pageNo));
  };

  for (const page of pages) {
    const pageNo = page.pageNo;
    const source = page.data.lines ?? [];
    const lines = settings.nums
      ? source.filter((line) => !/^[-–\s]*\d{1,4}[-–\s]*$/.test(line.t))
      : source;

    const gaps: number[] = [];
    for (let i = 1; i < lines.length; i++) {
      const gap = lines[i - 1].y - lines[i].y;
      if (gap > 0) gaps.push(gap);
    }
    gaps.sort((a, b) => a - b);
    const median = gaps.length ? gaps[gaps.length >> 1] : 0;

    let left = 1e9;
    let right = -1e9;
    for (const line of lines) {
      if (line.x0 != null) {
        left = Math.min(left, line.x0);
        right = Math.max(right, line.x1);
      }
    }

    const rights = lines.filter((l) => l.x1 != null).map((l) => l.x1).sort((a, b) => a - b);
    const r9 = rights[Math.floor(rights.length * 0.9)] || right;
    const x0s = lines.filter((l) => l.x0 != null).map((l) => l.x0 as number).sort((a, b) => a - b);
    const mx = x0s[x0s.length >> 1];
    const justified = rights.filter((v) => Math.abs(v - r9) < stats.bs * 0.6).length > rights.length * 0.45;

    const figures = (page.data.images ?? []).slice().sort((a, b) => a.a - b.a);
    const putImage = (image: (typeof figures)[number]) => {
      push();
      blocks.push({
        type: "img",
        assetId: image.assetId,
        w: image.w,
        h: image.h,
        p: pageNo,
      });
    };
    let pending = 0;

    lines.forEach((line, i) => {
      while (pending < figures.length && figures[pending].a < line.i) putImage(figures[pending++]);

      if (line.cs) {
        if (!(current && current.type === "table")) {
          push();
          current = { type: "table", rows: [], p: pageNo };
        }
        (current as TableBlock).rows.push(line.cs);
        return;
      }

      const { k, ctr } = kindOf(line, left, right, stats);

      if (k !== "p") {
        if (current && current.type === "text") {
          const sameHeading =
            current.k === k && k[0] === "h" && i > 0 && lines[i - 1].y - line.y < line.h * 2.2;
          if (!sameHeading) push();
        } else {
          push();
        }
        add(line, pageNo);
        if (current && current.type === "text") {
          current.k = k;
          current.ctr = ctr;
        }
        return;
      }

      if (!settings.reflow) {
        push();
        add(line, pageNo);
        return;
      }

      if (i === 0) {
        const prev = current as TextBlock | null;
        if (prev && prev.type === "text" && prev.k === "none") {
          const lastSpan = prev.spans[prev.spans.length - 1];
          if (!lastSpan || END.test(lastSpan.t)) push();
        } else {
          push();
        }
        add(line, pageNo);
        return;
      }

      const prevLine = lines[i - 1];
      const dy = prevLine.y - line.y;
      const ended = line.x0 != null && prevLine.x0 != null && END.test(prevLine.t);
      const shift = justified ? line.h * 2.5 : (right - left) * 0.3;
      const quoteShift = justified ? line.h * 1.2 : (right - left) * 0.15;
      const inHeading = !!(current && current.type === "text" && current.k !== "none");

      const brk =
        inHeading ||
        !!(median && dy > median * 1.15) ||
        !!(
          ended &&
          (line.x0! > mx + line.h * 0.7 ||
            prevLine.x1 < r9 - shift ||
            (/^[\u201c"\u2018\u00ab]/.test(line.t) && prevLine.x1 < r9 - quoteShift))
        );

      if (brk) push();
      add(line, pageNo);
      if (brk && !inHeading && median && dy > median * 2.2) {
        if (current && current.type === "text") current.sb = true;
      }
    });

    while (pending < figures.length) putImage(figures[pending++]);
  }

  push();
  return blocks;
}

/** Plain text of every block, used by search. */
export function blocksToText(blocks: Block[]): string[] {
  return blocks.map((block) => {
    if (block.type === "text") return block.spans.map((span) => span.t).join(" ");
    if (block.type === "table") return block.rows.map((row) => row.join(" ")).join(" ");
    return "";
  });
}
