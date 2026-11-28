// Pixel helpers over RGBA buffers: stats, scaling, drawing, colour helpers.

export const hexToRgb = (hex) => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
/** Rec. 709 relative luma of an sRGB colour on 0..1 (gamma-encoded values, not linearised: perceptual enough). */
export const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/**
 * Statistics of an RGBA image.
 * - opaque / transparent / semi: pixel counts by alpha (0 = transparent, 255 = opaque)
 * - colors: number of distinct RGB values among pixels with alpha > 0; top: most frequent (hex, count)
 * - meanLuma, p5Luma, p95Luma, contrast (= p95 - p5), maxLuma: over visible pixels (alpha > 0)
 */
export function imageStats(data, opts = {}) {
  const n = data.length / 4;
  let transparent = 0, semi = 0, opaque = 0;
  const counts = new Map();
  const hist = new Uint32Array(256);
  let lumaSum = 0, visible = 0;
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3];
    if (a === 0) { transparent++; continue; }
    if (a === 255) opaque++; else semi++;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const key = (r << 16) | (g << 8) | b;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const l = luma(r, g, b);
    hist[Math.min(255, Math.round(l * 255))]++;
    lumaSum += l;
    visible++;
  }
  const pct = (p) => {
    if (!visible) return 0;
    let acc = 0;
    const target = p * visible;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= target) return i / 255; }
    return 1;
  };
  let maxLuma = 0;
  for (let i = 255; i >= 0; i--) if (hist[i]) { maxLuma = i / 255; break; }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, opts.top ?? 8)
    .map(([k, c]) => ({ color: rgbToHex(k >> 16, (k >> 8) & 255, k & 255), count: c }));
  const p5 = pct(0.05), p95 = pct(0.95);
  return {
    width: opts.width, height: opts.height, pixels: n,
    transparent, semi, opaque, visible,
    colors: counts.size, top, colorMap: counts,
    meanLuma: visible ? lumaSum / visible : 0, p5Luma: p5, p95Luma: p95, maxLuma, contrast: p95 - p5,
  };
}

/** Nearest-neighbour integer upscale. */
export function scaleNearest(data, w, h, k) {
  const out = Buffer.alloc(w * k * h * k * 4);
  for (let y = 0; y < h * k; y++) {
    const sy = Math.floor(y / k);
    for (let x = 0; x < w * k; x++) {
      const so = (sy * w + Math.floor(x / k)) * 4;
      const o = (y * w * k + x) * 4;
      out[o] = data[so]; out[o + 1] = data[so + 1]; out[o + 2] = data[so + 2]; out[o + 3] = data[so + 3];
    }
  }
  return { width: w * k, height: h * k, data: out };
}

export class Canvas {
  constructor(width, height, fill = [0, 0, 0, 255]) {
    this.width = width; this.height = height;
    this.data = Buffer.alloc(width * height * 4);
    this.fill(fill);
  }
  fill([r, g, b, a = 255]) {
    for (let i = 0; i < this.data.length; i += 4) { this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = a; }
  }
  set(x, y, [r, g, b, a = 255]) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const o = (y * this.width + x) * 4;
    this.data[o] = r; this.data[o + 1] = g; this.data[o + 2] = b; this.data[o + 3] = a;
  }
  rect(x, y, w, h, color) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, color);
  }
  vline(x, y0, y1, color) { for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.set(x, y, color); }
  hline(y, x0, x1, color) { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, color); }
}
