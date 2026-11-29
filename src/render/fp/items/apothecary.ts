import { PixelBuffer } from '../../pixel/buffer';
import { PAL, INK, ramp, type RampName } from '../../pixel/palette';
import { outline } from '../../pixel/post';
const { bone: b, steel: s, blood: d, rust: r, gold: a, night: k } = PAL;
interface Flask {
  liquid: RampName;
  profile: readonly (readonly [y: number, radius: number])[];
  neck: number;
  fill: number;
  label: 'cross' | 'scribble' | 'wax' | 'thread';
}
/** Historical silhouettes: apothecary squat, ampoule, square tincture, long-necked holy-water cruet. */
const FLASKS: Record<string, Flask> = {
  blood_vial: {
    liquid: 'blood',
    profile: [
      [7, 2],
      [9, 2],
      [12, 5],
      [15, 6],
      [20, 5],
      [21, 3],
    ],
    neck: 7,
    fill: 13,
    label: 'thread',
  },
  greater_blood_vial: {
    liquid: 'blood',
    profile: [
      [6, 3],
      [8, 3],
      [10, 7],
      [13, 8],
      [18, 8],
      [21, 6],
    ],
    neck: 6,
    fill: 12,
    label: 'wax',
  },
  antidote: {
    liquid: 'sick',
    profile: [
      [6, 2],
      [10, 2],
      [14, 4],
      [18, 8],
      [20, 8],
      [21, 6],
    ],
    neck: 6,
    fill: 15,
    label: 'scribble',
  },
  holy_water: {
    liquid: 'teal',
    profile: [
      [8, 2],
      [10, 2],
      [12, 4],
      [14, 6],
      [18, 6],
      [21, 4],
    ],
    neck: 8,
    fill: 15,
    label: 'cross',
  },
  laudanum: {
    liquid: 'rust',
    profile: [
      [7, 2],
      [9, 2],
      [10, 6],
      [12, 6],
      [20, 6],
      [21, 4],
    ],
    neck: 7,
    fill: 13,
    label: 'scribble',
  },
  smelling_salts: {
    liquid: 'bone',
    profile: [
      [8, 3],
      [10, 4],
      [11, 6],
      [18, 6],
      [20, 4],
    ],
    neck: 8,
    fill: 14,
    label: 'wax',
  },
  lethe_water: {
    liquid: 'teal',
    profile: [
      [7, 3],
      [9, 3],
      [11, 7],
      [14, 8],
      [19, 6],
      [21, 3],
    ],
    neck: 7,
    fill: 13,
    label: 'thread',
  },
};
export function apothecary(g: PixelBuffer, id: string) {
  const spec = FLASKS[id];
  if (!spec) {
    if (id === 'field_surgery_kit') {
      // Ampoule clasps and stitching inside the velvet instrument roll.
      for (let x = 4; x < g.w - 3; x += 4) g.set(x, 6, r[5]!);
      for (const x of [9, 21, 34, 40]) {
        g.hline(x, x + 4, 27, r[2]!);
        g.set(x + 1, 27, a[4]!);
      }
    } else if (id === 'bandage') {
      for (let i = 0; i < 3; i++) {
        g.line(5 + i * 3, 10 - i, 6 + i * 3, 8 - i, b[5]!);
      }
      g.set(18, 18, d[4]!);
    } else if (id === 'splint') {
      for (const y of [13, 25, 38]) {
        g.line(7, y, 15, y - 2, b[6]!);
        g.set(15, y - 1, r[3]!);
      }
    } else if (id === 'ration') {
      g.line(7, 16, 16, 10, b[4]!);
      g.line(8, 17, 17, 11, b[2]!);
      g.set(14, 10, b[6]!);
    }
    return;
  }
  const f = new PixelBuffer(g.w, g.h),
    { profile, neck, fill, liquid, label } = spec,
    cx = 12;
  for (let i = 1; i < profile.length; i++) {
    const [y0, r0] = profile[i - 1]!,
      [y1, r1] = profile[i]!;
    for (let y = y0; y <= y1; y++) {
      const radius = Math.round(r0 + ((r1 - r0) * (y - y0)) / (y1 - y0));
      for (let x = cx - radius; x <= cx + radius; x++) {
        const u = (x - cx) / radius,
          edge = Math.abs(x - cx) === radius,
          meniscus = fill + (u < -0.3 ? -1 : 0);
        if (y < meniscus) f.set(x, y, edge ? s[u < 0 ? 5 : 3]! : k[u < -0.3 ? 3 : 1]!);
        else if (y === meniscus) f.set(x, y, ramp(liquid, edge ? 3 : u < 0.35 ? 6 : 4));
        else if (edge) f.set(x, y, u < 0 ? k[6]! : k[3]!);
        else f.set(x, y, ramp(liquid, Math.abs(u + 0.45) < 0.19 ? 5 : u < -0.6 ? 3 : u > 0.54 ? 2 : y > 19 ? 4 : 3));
      }
    }
  }
  // Cork grain, the crimped lip and curled keeper around the stopper.
  for (let y = neck - 4; y < neck; y++)
    for (let x = 10; x <= 14; x++) f.set(x, y, x < 12 ? (y === neck - 4 ? r[6]! : r[4]!) : r[3]!);
  f.hline(cx - 3, cx + 3, neck, a[label === 'cross' ? 4 : 2]!);
  f.hline(cx - 3, cx - 1, neck, s[6]!);
  if (label === 'cross') {
    f.vline(13, 3, 6, a[5]!);
    f.hline(11, 15, 4, a[5]!);
    f.vline(16, 13, 18, a[4]!);
    f.hline(14, 18, 15, a[4]!);
  }
  if (label === 'wax') {
    f.line(13, neck + 1, 17, 12, a[3]!);
    f.fillCircle(17, 14, 2, d[3]!);
    f.line(16, 13, 17, 12, d[6]!);
    f.set(17, 14, d[1]!);
  }
  if (label === 'scribble') {
    f.fillPolygon(
      [
        [12, 14],
        [17, 13],
        [17, 17],
        [12, 18],
      ],
      b[4]!,
    );
    f.line(13, 16, 15, 15, r[3]!);
    f.set(16, 16, b[2]!);
  }
  if (label === 'thread') {
    f.line(10, neck + 1, 15, neck + 2, r[4]!);
    f.line(14, neck + 2, 17, 12, r[4]!);
    f.set(17, 13, b[5]!);
  }
  // Specular and transmitted caustic, never a white contour around the whole vessel.
  f.set(9, 12, s[7]!);
  f.set(8, 13, s[6]!);
  f.hline(10, 12, 20, ramp(liquid, 5));
  g.clear(0);
  g.blit(outline(f), 0, 0);
}
