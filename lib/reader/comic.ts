// Port of the prototype's cpaint(): darkens speech bubbles and panel gaps.
// It runs on the client at render time, so the settings stay adjustable.

export interface ComicSettings {
  cb: boolean;
  cd: boolean;
  ct: number;
}

export function comicKey(settings: ComicSettings): string {
  return [settings.cb, settings.cd, settings.ct].join();
}

export function paintComic(canvas: HTMLCanvasElement, settings: ComicSettings): void {
  if (!settings.cb && !settings.cd) return;
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.getImageData(0, 0, W, H);
  const d = image.data;
  const N = W * H;
  const th = settings.ct;
  const lab = new Int32Array(N);
  const stack = new Int32Array(N);

  interface Comp {
    n: number;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    edge: boolean;
    g?: number;
  }
  const comps: Comp[] = [{ n: 0, x0: 0, x1: 0, y0: 0, y1: 0, edge: false }];

  const white = (p: number) => {
    const j = p * 4;
    return d[j] >= th && d[j + 1] >= th && d[j + 2] >= th;
  };

  for (let s = 0; s < N; s++) {
    if (lab[s] || !white(s)) continue;
    const id = comps.length;
    let sp = 0;
    let n = 0;
    let x0 = W;
    let x1 = 0;
    let y0 = H;
    let y1 = 0;
    let edge = false;
    stack[sp++] = s;
    lab[s] = id;

    while (sp) {
      const p = stack[--sp];
      const x = p % W;
      const y = (p - x) / W;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (!x || !y || x === W - 1 || y === H - 1) edge = true;
      if (x > 0 && !lab[p - 1] && white(p - 1)) {
        lab[p - 1] = id;
        stack[sp++] = p - 1;
      }
      if (x < W - 1 && !lab[p + 1] && white(p + 1)) {
        lab[p + 1] = id;
        stack[sp++] = p + 1;
      }
      if (y > 0 && !lab[p - W] && white(p - W)) {
        lab[p - W] = id;
        stack[sp++] = p - W;
      }
      if (y < H - 1 && !lab[p + W] && white(p + W)) {
        lab[p + W] = id;
        stack[sp++] = p + W;
      }
    }
    comps.push({ n, x0, x1, y0, y1, edge });
  }

  const mask = new Uint8Array(N);

  const bubble = (o: Comp, id: number): boolean => {
    const bw = o.x1 - o.x0 + 1;
    const bh = o.y1 - o.y0 + 1;
    const out = new Uint8Array(bw * bh);
    const queue = new Int32Array(bw * bh);
    let sp = 0;
    const put = (x: number, y: number) => {
      const j = y * bw + x;
      if (!out[j] && lab[(y + o.y0) * W + x + o.x0] !== id) {
        out[j] = 1;
        queue[sp++] = j;
      }
    };
    for (let x = 0; x < bw; x++) {
      put(x, 0);
      put(x, bh - 1);
    }
    for (let y = 0; y < bh; y++) {
      put(0, y);
      put(bw - 1, y);
    }
    while (sp) {
      const j = queue[--sp];
      const x = j % bw;
      const y = (j - x) / bw;
      if (x > 0) put(x - 1, y);
      if (x < bw - 1) put(x + 1, y);
      if (y > 0) put(x, y - 1);
      if (y < bh - 1) put(x, y + 1);
    }
    let holes = 0;
    for (let j = 0; j < out.length; j++) {
      if (!out[j]) {
        const x = j % bw;
        const y = (j - x) / bw;
        if (lab[(y + o.y0) * W + x + o.x0] !== id) holes++;
      }
    }
    if (holes < o.n * 0.01 || holes > o.n * 0.8) return false;
    for (let j = 0; j < out.length; j++) {
      if (!out[j]) {
        const x = j % bw;
        const y = (j - x) / bw;
        mask[(y + o.y0) * W + x + o.x0] = 1;
      }
    }
    return true;
  };

  for (let k = 1; k < comps.length; k++) {
    const o = comps[k];
    const large =
      o.edge && (o.x1 - o.x0 > W * 0.85 || o.y1 - o.y0 > H * 0.85 || o.n > N * 0.12);
    if (!large && settings.cb && o.n >= N * 0.002 && o.n <= N * 0.3 && bubble(o, k)) continue;
    if (o.edge && settings.cd && o.n > N * 0.004) o.g = 1;
  }

  for (let s = 0; s < N; s++) {
    const k = lab[s];
    if (k && comps[k].g) mask[s] = 1;
  }
  for (let s = W; s < N - W; s++) {
    if (!mask[s] && d[s * 4] > 110 && (mask[s - 1] === 1 || mask[s + 1] === 1 || mask[s - W] === 1 || mask[s + W] === 1)) {
      mask[s] = 2;
    }
  }
  for (let s = 0; s < N; s++) {
    if (mask[s]) {
      const j = s * 4;
      d[j] = 24 + (255 - d[j]) * 0.9;
      d[j + 1] = 24 + (255 - d[j + 1]) * 0.9;
      d[j + 2] = 27 + (255 - d[j + 2]) * 0.9;
    }
  }
  ctx.putImageData(image, 0, 0);
}
