// Fur and beast parts shared by the beast hound and the Vicar-beast: shaggy limbs with tufts breaking the
// silhouette, a mane, a wolf's head seen from the front with the muzzle foreshortened toward the viewer.

import { noise3 } from '../../../pixel/prng';
import type { HeadMarks } from './human';
import { K, M } from './mats';
import { add, along, dir, type Mat, type Painter, type Pt } from './paint';

/** Tufts of fur along a→b on the side `side` (+1 = left normal), pointing out and down. */
export function tufts(p: Painter, a: Pt, b: Pt, r: number, side: number, o: { mat?: Mat; n?: number; len?: number; seed?: number; mid?: number } = {}): void {
  const d = dir(a, b);
  const n = o.n ?? Math.max(3, Math.round(d.len / (r * 0.9)));
  const m = o.mat ?? M.fur;
  const len = o.len ?? r * 1.1;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const q = along(a, b, t, side * r * 0.85);
    const j = noise3(i, o.seed ?? 1, 3);
    const l = len * (0.6 + j * 0.8);
    const tip = add(q, d.nx * side * l * 0.7 + d.dx * l * 0.4, d.ny * side * l * 0.7 + d.dy * l * 0.4 + l * 0.35);
    // a clump: dark root, mid body, a lit pointed tip
    const mid = o.mid ?? 3;
    const half = along(q, tip, 0.45);
    p.limb(m, q, half, r * 0.34, r * 0.22, { mid: mid - 1, bounce: false });
    p.limb(m, half, tip, r * 0.22, r * 0.03, { mid: mid + (j > 0.5 ? 1 : 0) });
    if (p.detail >= 2 && j > 0.35) p.line(m[Math.min(m.length - 1, mid + 2)]!, along(q, tip, 0.55, -r * 0.05), along(q, tip, 0.92));
  }
}

/** A furred limb: shaded cylinder plus tufts on both sides. */
export function furLimb(p: Painter, a: Pt, b: Pt, ra: number, rb: number, o: { mat?: Mat; mid?: number; seed?: number } = {}): void {
  const m = o.mat ?? M.fur;
  p.limb(m, a, b, ra, rb, { mid: o.mid ?? 3 });
  if (p.detail >= 1) {
    tufts(p, a, b, (ra + rb) / 2, 1, { mat: m, seed: o.seed ?? 1, mid: o.mid ?? 3 });
    tufts(p, a, b, (ra + rb) / 2, -1, { mat: m, seed: (o.seed ?? 1) + 7, mid: (o.mid ?? 3) - 1 });
  }
}

/** Shaggy mane: a ring of long tufts around `c` (rx, ry), longer at the bottom. */
export function mane(p: Painter, c: Pt, rx: number, ry: number, m: Mat, seed = 3): void {
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const j = noise3(i, seed, 1);
    const base: Pt = [c[0] + Math.cos(a) * rx * 0.7, c[1] + Math.sin(a) * ry * 0.7];
    const down = Math.max(0, Math.sin(a));
    const l = (0.5 + j * 0.6 + down * 0.8) * Math.min(rx, ry) * 0.7;
    const tip: Pt = [base[0] + Math.cos(a) * l, base[1] + Math.sin(a) * l * 0.8 + l * 0.45];
    const w = Math.min(rx, ry);
    const mid = 3 + (j > 0.55 ? 1 : 0) - (down > 0.5 ? 1 : 0);
    const half = along(base, tip, 0.5);
    p.limb(m, base, half, w * 0.32, w * 0.2, { mid: mid - 1, bounce: false });
    p.limb(m, half, tip, w * 0.2, w * 0.03, { mid });
    if (p.detail >= 2) p.line(m[Math.min(m.length - 1, mid + 2)]!, along(base, tip, 0.55), along(base, tip, 0.9));
  }
}

export interface WolfHead {
  /** fur of the head */
  fur: Mat;
  /** eye colour (emissive) */
  eye: number;
  /** jaw opening 0..1 */
  jaw: number;
  /** muzzle length toward the viewer (foreshortened), × head width */
  snout?: number;
  /** torn ear (index 0 / 1) */
  torn?: number;
}

/**
 * Wolf head from the front, centre (x, y), half width w: broad skull, ears, deep-set glowing eyes under a heavy
 * brow, the muzzle coming at the viewer (nose pad at the centre), lips peeled off the fangs, jaw hanging open.
 */
export function wolfHead(p: Painter, x: number, y: number, w: number, o: WolfHead, eyesState: readonly string[]): HeadMarks {
  const f = o.fur;
  const h = w * 1.15;
  // ears
  for (const s of [-1, 1]) {
    const base: Pt = [x + s * w * 0.62, y - h * 0.45];
    const tip: Pt = [x + s * w * 1.05, y - h * 1.25];
    const torn = o.torn !== undefined && (s < 0 ? 0 : 1) === o.torn;
    p.fill(f[2]!, [add(base, -w * 0.3, 0), torn ? add(tip, -s * w * 0.15, h * 0.35) : tip, add(base, w * 0.3, h * 0.1)]);
    p.fill(M.meat[2]!, [add(base, -w * 0.14, -h * 0.05), torn ? add(tip, -s * w * 0.15, h * 0.45) : add(tip, -s * w * 0.06, h * 0.18), add(base, w * 0.14, 0)]);
  }
  // skull
  p.ball(f, x, y - h * 0.1, w, h * 0.62, { mid: 4 });
  // cheek ruffs
  for (const s of [-1, 1]) p.limb(f, [x + s * w * 0.75, y - h * 0.1], [x + s * w * 1.15, y + h * 0.45], w * 0.32, w * 0.05, { mid: 3 });
  // brow ridge and the sockets under it
  const ey = y - h * 0.1;
  const eyes: [Pt, Pt] = [
    [x - w * 0.42, ey],
    [x + w * 0.42, ey],
  ];
  const er = w * 0.17;
  for (const [i, e] of eyes.entries()) {
    p.fill(K.void, [add(e, -er * 1.6, -er * 0.4), add(e, er * 1.4, -er * 1.0), add(e, er * 1.2, er * 0.8), add(e, -er * 1.3, er * 0.7)]);
    if (eyesState[i] === 'intact') p.glow(() => {
      p.disc(o.eye, e[0], e[1], er * 0.7, er * 0.45);
      p.dot(K.emberHot, e[0] - er * 0.2, e[1] - er * 0.1);
    });
  }
  p.line(f[5]!, [x - w * 0.85, ey - er * 1.3], [x - w * 0.2, ey - er * 2.2]);
  p.line(f[4]!, [x + w * 0.2, ey - er * 2.2], [x + w * 0.75, ey - er * 1.4]);
  // muzzle: a foreshortened block toward the viewer, nose pad on top, flews
  const sn = o.snout ?? 0.62;
  const my = y + h * 0.32;
  const jaw = o.jaw;
  // lower jaw (hangs open)
  const jy = my + h * 0.15 + jaw * h * 0.5;
  p.ball(f, x, jy, w * sn * 0.75, h * 0.2, { mid: 2 });
  if (jaw > 0.1) {
    // the mouth: dark gullet, tongue, lower fangs
    p.fill(K.void, [[x - w * sn * 0.85, my], [x + w * sn * 0.85, my], [x + w * sn * 0.6, jy], [x - w * sn * 0.6, jy]]);
    p.ball(M.gut, x + w * 0.05, jy - h * 0.06, w * sn * 0.45, h * 0.1, { mid: 3 });
    for (const s of [-1, 1]) p.limb(M.bone, [x + s * w * sn * 0.55, jy - h * 0.05], [x + s * w * sn * 0.5, jy - h * 0.05 - jaw * h * 0.3], w * 0.09, w * 0.02, { mid: 6 });
  }
  // upper muzzle with the nose pad
  p.ball(f, x, my - h * 0.02, w * sn, h * 0.26, { mid: 4, flat: 0.4 });
  p.ball(M.black, x, my - h * 0.12, w * sn * 0.42, h * 0.1, { mid: 4, gloss: true });
  p.dot(K.void, x - w * 0.1, my - h * 0.08);
  p.dot(K.void, x + w * 0.1, my - h * 0.08);
  // upper fangs and incisors under the flews
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * 2;
    const fang = i === 0 || i === n - 1;
    p.limb(M.bone, [x + t * w * sn * 0.75, my + h * 0.15], [x + t * w * sn * 0.72, my + h * 0.15 + (fang ? h * 0.32 : h * 0.1)], w * (fang ? 0.09 : 0.05), w * 0.02, { mid: 6 });
  }
  // gums and slaver
  p.line(M.meat[4]!, [x - w * sn * 0.85, my + h * 0.14], [x + w * sn * 0.85, my + h * 0.14]);
  if (p.detail >= 2) {
    p.line(M.linen[4]!, [x - w * sn * 0.4, my + h * 0.2], [x - w * sn * 0.42, my + h * 0.2 + jaw * h * 0.3]);
    for (let k = 0; k < 6; k++) p.dot(f[5]!, x - w * 0.6 + k * w * 0.24, y - h * 0.55 + noise3(k, 4, 2) * h * 0.2);
  }
  return { eyes, er, mouth: [x, my + h * 0.14], mw: w * sn, mh: h * 1.6 };
}
