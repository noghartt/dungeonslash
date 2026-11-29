// Burin work for inspection distance. All coordinates are portrait pixels, not enlarged icon pixels.
import type { ItemBaseId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL, ramp, rampOf, type RampName } from '../../pixel/palette';

/** Incised foliate scroll, built from a spiral stem and individually pointed leaves. */
function acanthus(g: PixelBuffer, x: number, y: number, r: number, dir: number, light: number, shade: number): void {
  let px = x,
    py = y;
  for (let i = 1; i <= 28; i++) {
    const a = i * 0.19,
      rad = r * (1 - i / 32),
      xx = x + dir * (r - Math.cos(a) * rad),
      yy = y - Math.sin(a) * rad;
    g.line(px, py + 1, xx, yy + 1, shade);
    g.line(px, py, xx, yy, light);
    if (i === 4 || i === 9) {
      g.fillPolygon(
        [
          [xx, yy],
          [xx - dir * 4, yy - 4],
          [xx - dir * 2, yy],
        ],
        light,
      );
    }
    px = xx;
    py = yy;
  }
}
function lancet(g: PixelBuffer, x: number, y: number, w: number, h: number, c: number): void {
  g.line(x - w, y, x - w, y - h * 0.5, c);
  g.line(x - w, y - h * 0.5, x - w * 0.67, y - h * 0.78, c);
  g.line(x - w * 0.67, y - h * 0.78, x, y - h, c);
  g.line(x, y - h, x + w * 0.67, y - h * 0.78, c);
  g.line(x + w * 0.67, y - h * 0.78, x + w, y - h * 0.5, c);
  g.line(x + w, y - h * 0.5, x + w, y, c);
}

export function engrave(g: PixelBuffer, id: ItemBaseId): void {
  const src = g.clone(),
    layer = new PixelBuffer(g.w, g.h);
  const book = id.startsWith('tome_') || id === 'grimoire_catalyst',
    scroll = id.startsWith('scroll_');
  if (book) {
    // Blind tooling on the binding. Buttressed corner mounts, small ogival arcades and
    // four heart-shaped corner leaves frame (rather than overwrite) the existing device.
    const l = 34,
      r = 143,
      t = 29,
      b = 144;
    for (let i = 0; i < 2; i++) layer.strokeRect(l + i * 3, t + i * 3, r - l - 6 * i, b - t - 6 * i, PAL.gold[i ? 2 : 4]!);
    for (let x = l + 7; x <= r - 6; x += 11) {
      lancet(layer, x, t + 16, 5, 10, PAL.gold[3]!);
      lancet(layer, x, b - 4, 4, 8, PAL.gold[2]!);
    }
    for (const x of [l + 7, r - 7])
      for (const y of [t + 29, b - 21]) acanthus(layer, x, y, 9, x < 80 ? 1 : -1, PAL.gold[4]!, PAL.gold[1]!);
    for (let y = t + 21; y < b - 15; y += 6)
      for (const x of [l + 1, r - 2]) {
        layer.fillRect(x, y, 2, 2, PAL.gold[4]!);
        layer.set(x, y, PAL.bone[5]!);
      }
  } else if (scroll) {
    for (let y = 44; y < 142; y += 10)
      for (let x = 34; x < 59; x += 5) {
        const h = ((y * x) % 7) + 2;
        layer.line(x, y, x + 2, y - h, PAL.rust[2]!);
        layer.line(x + 2, y - h, x + 3, y - 1, PAL.rust[3]!);
      }
  } else if (id === 'iron_sallet') {
    for (const [x, y, r] of [
      [69, 49, 10],
      [99, 43, 12],
      [115, 65, 7],
      [62, 115, 8],
      [104, 117, 10],
    ])
      acanthus(layer, x!, y!, r!, 1, PAL.steel[5]!, PAL.steel[2]!);
    for (let i = 0; i < 7; i++) {
      const x = 49 + i * 10,
        y = 77 - Math.round(4 * Math.sin(i * 0.57));
      layer.fillCircle(x, y, 2, PAL.steel[2]!);
      layer.set(x - 1, y - 1, PAL.steel[7]!);
    }
    for (let x = 52; x < 105; x += 7) {
      layer.line(x, 148, x + 4, 141, PAL.steel[2]!);
      layer.set(x + 4, 140, PAL.steel[5]!);
    }
  } else if (id.includes('ring') || id.includes('medallion') || id === 'iron_band') {
    // Acanthus shoulders and chased bead edge. Inset stones retain a clear table facet.
    for (const d of [-1, 1]) {
      acanthus(layer, 48 + d * 28, 53, 8, -d, PAL.gold[5]!, PAL.gold[1]!);
      acanthus(layer, 48 + d * 20, 72, 7, -d, PAL.gold[4]!, PAL.gold[2]!);
    }
  } else if (id.includes('pistol') || id.includes('blunderbuss')) {
    acanthus(layer, 148, 55, 5, 1, PAL.rust[5]!, PAL.rust[2]!);
    layer.line(24, 25, 97, 25, PAL.steel[7]!);
  }
  for (let y = 2; y < g.h - 2; y++)
    for (let x = 2; x < g.w - 2; x++) {
      const c = src.get(x, y);
      if (!c || c === INK) continue;
      const m = rampOf(c);
      if (!m) continue;
      // Directional lines cut across *flat visible material islands*, never across rivets,
      // adjoining faces, buckles or contour ink. Glass gets a long reflected lancet window.
      const same = (dx: number, dy: number) => src.get(x + dx, y + dy) === c;
      const line = layer.get(x, y);
      if (line && m.ramp !== 'blood' && (!book || m.ramp !== 'bone') && same(0, 1)) g.set(x, y, line);
      else if (m.ramp === 'steel' && m.index >= 3 && same(2, 0) && same(-2, 0) && same(0, 2)) {
        const k = (x + Math.floor(4 * Math.sin(y / 8) + 0.24 * y)) % 22,
          leaf = (y + (x >> 3) * 3) % 18;
        if (k === 1 || (k === 2 && leaf < 9) || (k >= 3 && k < 7 && leaf + k === 11))
          g.set(x, y, ramp('steel', m.index + (k === 2 ? 1 : -1)));
      } else if (
        ['teal', 'blood', 'sick'].includes(m.ramp) &&
        (id.includes('vial') || id === 'holy_water' || id === 'antidote' || id === 'laudanum')
      ) {
        const dx = x - 41,
          dy = y - 60,
          d = Math.hypot(dx / 26, dy / 29);
        if (d > 0.77 && d < 0.84 && dx < 4 && dy < 10) g.set(x, y, ramp(m.ramp as RampName, Math.min(7, m.index + 2)));
        else if (d > 1 && dy > 12 && m.index >= 2) g.set(x, y, ramp(m.ramp, m.index - 1));
      }
    }
}
