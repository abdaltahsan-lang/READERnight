/**
 * Darken only near-white regions connected to the outer edge of the full comic page.
 * Enclosed white speech bubbles are not edge-connected, so they remain white.
 * This runs on a temporary display canvas; the stored source artwork is never changed.
 */
export function darkenOuterGutters(canvas, cutoff = 235) {
  if (!canvas || !canvas.width || !canvas.height) return false;

  const width = canvas.width;
  const height = canvas.height;
  const scale = Math.min(1, 1200 / Math.max(width, height));
  const sampleWidth = Math.max(1, Math.round(width * scale));
  const sampleHeight = Math.max(1, Math.round(height * scale));
  const sample = document.createElement("canvas");
  sample.width = sampleWidth;
  sample.height = sampleHeight;

  const sampleContext = sample.getContext("2d", { willReadFrequently: true });
  if (!sampleContext) return false;
  sampleContext.drawImage(canvas, 0, 0, sampleWidth, sampleHeight);

  let pixels;
  try {
    pixels = sampleContext.getImageData(0, 0, sampleWidth, sampleHeight);
  } catch {
    return false;
  }

  const data = pixels.data;
  const total = sampleWidth * sampleHeight;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const overlay = sampleContext.createImageData(sampleWidth, sampleHeight);
  const out = overlay.data;
  const minArea = Math.max(8, Math.floor(total * 0.002));
  const maxArea = Math.floor(total * 0.88);

  const isWhite = (index) => {
    const offset = index * 4;
    return data[offset] >= cutoff && data[offset + 1] >= cutoff && data[offset + 2] >= cutoff;
  };

  function flood(start) {
    if (visited[start] || !isWhite(start)) return;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    while (head < tail) {
      const index = queue[head++];
      const x = index % sampleWidth;
      const y = Math.floor(index / sampleWidth);
      const neighbors = [];
      if (x > 0) neighbors.push(index - 1);
      if (x + 1 < sampleWidth) neighbors.push(index + 1);
      if (y > 0) neighbors.push(index - sampleWidth);
      if (y + 1 < sampleHeight) neighbors.push(index + sampleWidth);

      for (const next of neighbors) {
        if (!visited[next] && isWhite(next)) {
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
    }

    if (tail < minArea || tail > maxArea) return;
    for (let i = 0; i < tail; i++) {
      const offset = queue[i] * 4;
      out[offset] = 19;
      out[offset + 1] = 21;
      out[offset + 2] = 24;
      out[offset + 3] = 255;
    }
  }

  for (let x = 0; x < sampleWidth; x++) {
    flood(x);
    flood((sampleHeight - 1) * sampleWidth + x);
  }
  for (let y = 1; y + 1 < sampleHeight; y++) {
    flood(y * sampleWidth);
    flood(y * sampleWidth + sampleWidth - 1);
  }

  const any = out.some((value, index) => index % 4 === 3 && value > 0);
  if (!any) return false;

  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = sampleWidth;
  overlayCanvas.height = sampleHeight;
  const overlayContext = overlayCanvas.getContext("2d");
  if (!overlayContext) return false;
  overlayContext.putImageData(overlay, 0, 0);

  const targetContext = canvas.getContext("2d");
  if (!targetContext) return false;
  targetContext.save();
  targetContext.imageSmoothingEnabled = true;
  targetContext.drawImage(overlayCanvas, 0, 0, width, height);
  targetContext.restore();
  sample.width = sample.height = 1;
  overlayCanvas.width = overlayCanvas.height = 1;
  return true;
}
