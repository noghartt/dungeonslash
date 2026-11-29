import { PixelBuffer } from '../../pixel/buffer';
import { PAL, rampOf } from '../../pixel/palette';
import { M, orb } from '../../icons/art/kit';
const { steel: s, rust: r, bone: b, gold: a, night: k, blood: d } = PAL;
/** Half-visible accessory hardware (nail heads, studs, split rings and dog clasps).
 * Markings above large uninterrupted panels: they don't encroach upon negative space. */
export function fittings(g: PixelBuffer, id: string) {
  if (id === 'wooden_buckler') {
    for (let i = 0; i < 12; i++) {
      const phi = (i * Math.PI) / 6,
        x = Math.round(24 + Math.cos(phi) * 17),
        y = Math.round(24 + Math.sin(phi) * 17);
      g.set(x, y, s[i < 6 ? 4 : 6]!);
      g.set(x + 1, y + 1, r[1]!);
    }
    g.strokeEllipse(16, 16, 17, 17, s[2]!);
    g.line(18, 20, 21, 18, s[6]!);
    g.line(30, 31, 35, 37, r[2]!);
    g.line(12, 22, 9, 32, r[1]!);
    g.line(10, 30, 10, 33, r[4]!);
    g.set(32, 35, d[4]!);
  } else if (id === 'kite_shield') {
    for (const dir of [-1, 1])
      for (let i = 0; i < 6; i++) {
        const x = 24 + dir * (17 - Math.max(0, i - 2) * 3),
          y = 11 + i * 8;
        g.set(x, y, s[6]!);
        g.set(x + 1, y + 1, s[2]!);
      }
    // Protective escutcheon has a black shadow bevel, burnished steel boss and a brass collar.
    g.fillPolygon(
      [
        [24, 17],
        [29, 21],
        [27, 28],
        [24, 31],
        [20, 27],
        [19, 21],
      ],
      a[2]!,
    );
    orb(g, 24, 23, 3, 4, M.steel);
    g.set(23, 21, s[7]!);
  } else if (id === 'flintlock_pistol' || id === 'blunderbuss') {
    const left = id === 'flintlock_pistol';
    for (const x of left ? [7, 17] : [40, 55]) {
      g.vline(x, 6, 10, a[3]!);
      g.set(x, 6, a[5]!);
    }
    if (left) {
      g.line(11, 13, 25, 13, r[4]!);
      g.set(8, 13, a[4]!);
      g.set(35, 9, s[6]!);
      g.line(38, 13, 42, 17, r[5]!);
    }
  } else if (id === 'lantern') {
    g.strokeEllipse(9, 1, 7, 6, s[4]!);
    g.line(6, 15, 11, 23, a[3]!);
    g.line(13, 24, 18, 31, r[2]!);
    for (const x of [7, 16]) {
      g.set(x, 12, s[7]!);
      g.set(x, 36, s[5]!);
    }
    g.set(9, 22, b[6]!);
  } else if (id === 'grimoire_catalyst' || id.startsWith('tome_')) {
    const e = g.clone();
    for (let y = 5; y < 38; y++)
      for (const x of [9, 33]) {
        const col = e.get(x, y),
          m = rampOf(col);
        if (m?.ramp === 'blood' || m?.ramp === 'violet' || m?.ramp === 'teal') {
          g.set(x, y, a[y % 4 === 0 ? 4 : 2]!);
          if (y % 8 === 0) g.set(x + 1, y + 1, r[4]!);
        }
      }
    for (let x = 12; x <= 32; x += 5) {
      g.line(x, 8, x + 2, 6, a[3]!);
      g.line(x + 2, 6, x + 4, 8, a[2]!);
    }
  } else if (
    id === 'rucksack' ||
    id === 'satchel' ||
    id === 'bandolier' ||
    id === 'gravedigger_pack' ||
    id === 'pilgrim_reliquary'
  ) {
    // Stained and scuffed grain follows a curved, saddle-stitched pocket seam.
    for (let x = 6; x < g.w - 6; x++) {
      const y = Math.round(g.h * 0.58 + Math.sin((x / g.w) * Math.PI) * 3);
      const col = rampOf(g.get(x, y));
      if (col?.ramp === 'rust') {
        g.set(x, y, r[2]!);
        if (x % 4 < 2) g.set(x, y - 1, r[5]!);
      }
    }
    for (const [u, v] of [
      [0.3, 0.66],
      [0.69, 0.33],
    ] as const) {
      const x = Math.floor(g.w * u),
        y = Math.floor(g.h * v);
      if (rampOf(g.get(x, y))?.ramp === 'rust') {
        g.strokeRect(x, y, 5, 4, s[4]!);
        g.set(x, y, s[6]!);
        g.set(x + 2, y + 1, k[2]!);
      }
    }
  }
}
