// Gore of the cathedral cast (STYLE RULES v2 §15): stumps with a bone tip, a dark blood ring and flesh fibres;
// the neck stump of a beheading; gouged and swollen eyes; a torn-off jaw; an opened belly with the bowel hanging
// out; arterial spurts that pump in pulses (3 beats ~120 ms apart, then a pause); drips and floor pools.
// Bodies are drawn in `paint` (outlined); spurts, drips and pools in the overlay (no ink outline).

import { noise3 } from '../../../pixel/prng';
import { K, M } from './mats';
import { add, along, dir, type Mat, type Painter, type Pt } from './paint';

const G = 0.00049; // gravity, design units / ms²

/**
 * A cut surface at `end` of a limb coming from `from`: torn cloth / skin collar, meat ring, bone and marrow,
 * clotted rim, and a run of blood down from the lower lip of the cut.
 */
export function stump(p: Painter, from: Pt, end: Pt, r: number, o: { sleeve?: Mat; skin?: Mat; undead?: boolean; seed?: number; bone?: boolean } = {}): void {
  const d = dir(from, end);
  const seed = o.seed ?? 1;
  // limb up to the cut
  const skin = o.skin ?? M.skin;
  p.limb(skin, from, end, r * 1.02, r * 0.96);
  if (o.sleeve) {
    // ragged sleeve: a cuff stopping short of the cut, with torn tongues hanging past it
    const cuff = along(from, end, 0.62);
    p.limb(o.sleeve, from, cuff, r * 1.25, r * 1.18);
    const tongues = 4;
    for (let i = 0; i < tongues; i++) {
      const off = (i / (tongues - 1) - 0.5) * 2 * r * 1.1;
      const len = r * (0.5 + noise3(i, seed, 7) * 0.9);
      const a = add(cuff, d.nx * off, d.ny * off);
      const b = add(a, d.dx * len + d.nx * off * 0.15, d.dy * len + d.ny * off * 0.15);
      p.limb(o.sleeve, a, b, r * 0.3, r * 0.08, { shift: -1 });
    }
  }
  // the cut: an ellipse across the limb axis, seen a little from below-front
  const ang = Math.atan2(d.dy, d.dx) + Math.PI / 2;
  p.ball(M.meat, end[0], end[1], r * 1.05, r * 0.62, { rot: ang, mid: 3 });
  p.ball(o.undead ? M.blood : M.blood, end[0] + d.dx * r * 0.08, end[1] + d.dy * r * 0.08, r * 0.78, r * 0.42, { rot: ang, mid: o.undead ? 1 : 2, bounce: false });
  if (o.bone !== false) {
    // bone end: a white nub with a marrow dot, standing a little proud of the meat
    const bp = add(end, d.dx * r * 0.35, d.dy * r * 0.35);
    p.limb(M.bone, add(end, -d.dx * r * 0.2, -d.dy * r * 0.2), bp, r * 0.34, r * 0.3, { mid: 5 });
    p.disc(K.boneTip, bp[0] - r * 0.12, bp[1] - r * 0.12, r * 0.16, r * 0.14);
    p.disc(K.dried, bp[0] + r * 0.05, bp[1] + r * 0.02, r * 0.1, r * 0.08);
  }
  // fibres (detail ≥ 2): short flesh strands around the rim
  if (p.detail >= 2) {
    for (let i = 0; i < 5; i++) {
      const t = (i / 4 - 0.5) * 2;
      const a = add(end, d.nx * t * r * 0.9, d.ny * t * r * 0.9);
      const b = add(a, d.dx * r * (0.25 + noise3(i, seed, 3) * 0.35), d.dy * r * (0.25 + noise3(i, seed, 3) * 0.35));
      p.line(i % 2 ? K.fibre : c4(), a, b);
    }
  }
  // wet glint on the lit lip
  p.dot(K.glint, end[0] - d.nx * r * 0.55 - r * 0.1, end[1] - d.ny * r * 0.55 - r * 0.1);
}
const c4 = () => M.meat[4]!;

/** Blood running down from a point along gravity: a few uneven trickles with a bead at the end. */
export function trickle(p: Painter, at: Pt, len: number, o: { n?: number; spread?: number; seed?: number; dark?: boolean; w?: number } = {}): void {
  const n = o.n ?? 3;
  const spread = o.spread ?? 1.5;
  const seed = o.seed ?? 0;
  for (let i = 0; i < n; i++) {
    const x = at[0] + (i - (n - 1) / 2) * spread + (noise3(i, seed, 1) - 0.5) * spread;
    const l = len * (0.45 + noise3(i, seed, 2) * 0.55);
    const w = (o.w ?? 0.45) * (0.7 + noise3(i, seed, 4) * 0.6);
    const wob = (noise3(i, seed, 5) - 0.5) * 1.2;
    const mid: Pt = [x + wob, at[1] + l * 0.5];
    const end: Pt = [x + wob * 0.4, at[1] + l];
    p.limb(M.blood, [x, at[1]], mid, w, w * 0.85, { mid: o.dark ? 1 : 3, bounce: false });
    p.limb(M.blood, mid, end, w * 0.85, w * 0.7, { mid: o.dark ? 1 : 3, bounce: false });
    p.ball(M.blood, end[0], end[1] + w * 0.4, w * 1.15, w * 1.3, { mid: o.dark ? 2 : 4 });
  }
}

/**
 * Arterial spurt from `at` along `aim` (unit-ish vector, design units): three pulses ~120 ms apart every 900 ms,
 * each a stream of elongated droplets on a ballistic arc. `tMs` is absolute time (loops). Overlay layer.
 */
export function spurt(p: Painter, at: Pt, aim: Pt, tMs: number, o: { power?: number; seed?: number; period?: number; undead?: boolean } = {}): void {
  const power = o.power ?? 1;
  const period = o.period ?? 900;
  const seed = o.seed ?? 0;
  const t = ((tMs % period) + period) % period;
  const pulses = [0, 120, 240];
  const len = Math.hypot(aim[0], aim[1]) || 1;
  const ax = aim[0] / len;
  const ay = aim[1] / len;
  const hot = o.undead ? K.dried : K.arterial;
  const core = o.undead ? K.clot : K.fresh;
  for (const [pi, t0] of pulses.entries()) {
    const strength = power * (1 - pi * 0.22);
    for (let k = 0; k < 9; k++) {
      // droplet emitted at t0 + k·9 ms within the pulse
      const te = t0 + k * 9;
      const tau = t - te;
      if (tau <= 0 || tau > 420) continue;
      const v = (0.07 + noise3(k, pi, seed) * 0.03) * strength;
      const jx = (noise3(k, pi, seed + 9) - 0.5) * 0.25;
      const vx = (ax + jx) * v;
      const vy = (ay + jx * 0.5) * v;
      const x = at[0] + vx * tau;
      const y = at[1] + vy * tau + 0.5 * G * tau * tau;
      if (y > 0) continue;
      const tx = vx;
      const ty = vy + G * tau;
      const tl = Math.hypot(tx, ty) || 1;
      const tail = Math.min(3.2, 1 + tau * 0.006) * power;
      const size = (k < 3 ? 0.8 : 0.55) * power;
      p.stroke(k % 3 === 0 ? hot : core, size * 0.5, [x - (tx / tl) * tail, y - (ty / tl) * tail], [x, y]);
      if (k % 4 === 1) p.dot(K.glint, x, y);
    }
  }
  // a steady dribble between pulses
  p.stroke(core, 0.45 * power, at, [at[0] + ax * 1.2, at[1] + ay * 1.2 + 1.5]);
}

/** Drops falling from `at` to the floor (y = 0), looping every `period` ms. Overlay layer. */
export function drips(p: Painter, at: Pt, tMs: number, o: { n?: number; period?: number; seed?: number; dark?: boolean } = {}): void {
  const n = o.n ?? 2;
  const period = o.period ?? 700;
  for (let i = 0; i < n; i++) {
    const ph = noise3(i, o.seed ?? 0, 11) * period;
    const tau = (((tMs + ph) % period) + period) % period;
    const fallT = Math.sqrt((2 * Math.max(0, -at[1])) / G);
    if (tau > fallT) continue;
    const y = at[1] + 0.5 * G * tau * tau;
    const x = at[0] + (noise3(i, o.seed ?? 0, 12) - 0.5) * 1.5;
    const v = G * tau;
    p.stroke(o.dark ? K.dried : K.fresh, 0.32, [x, y - Math.min(2.4, v * 25)], [x, y]);
  }
}

/** A floor pool (squashed for the floor), coagulated rim, wet glints on the near (lit) lip. Underlay layer. */
export function pool(p: Painter, cx: number, rx: number, ry: number, o: { seed?: number; undead?: boolean } = {}): void {
  const seed = o.seed ?? 0;
  const pts: Pt[] = [];
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.72 + noise3(i, seed, 21) * 0.38 + (i % 5 === 0 ? 0.18 : 0);
    pts.push([cx + Math.cos(a) * rx * k, Math.sin(a) * ry * k - ry * 0.1]);
  }
  p.fill(o.undead ? K.void : K.clot, pts);
  const inner = pts.map((q) => [cx + (q[0] - cx) * 0.78, q[1] * 0.74 - ry * 0.05] as const);
  p.fill(o.undead ? K.clot : K.dried, inner);
  const core = pts.map((q) => [cx + (q[0] - cx) * 0.5, q[1] * 0.45 - ry * 0.12] as const);
  p.fill(o.undead ? K.dried : K.pool, core);
  // broken specular arcs
  p.line(o.undead ? K.pool : K.fresh, [cx - rx * 0.42, -ry * 0.28], [cx - rx * 0.2, -ry * 0.38]);
  p.dot(K.glint, cx - rx * 0.3, -ry * 0.34);
  p.line(o.undead ? K.dried : K.blood, [cx + rx * 0.2, ry * 0.2], [cx + rx * 0.42, ry * 0.12]);
}

/** Squashed contact shadow on the floor (darkest step, never ink). Underlay layer. */
export function contact(p: Painter, cx: number, rx: number, ry: number): void {
  p.disc(M.black[2]!, cx, 0.2, rx, ry);
  p.disc(M.black[1]!, cx, 0.2, rx * 0.72, ry * 0.68);
}

/** Gouged eye: an emptied socket, torn lid, blood welling and running down the cheek. */
export function eyeLost(p: Painter, x: number, y: number, r: number, run: number, seed = 0): void {
  p.ball(M.meat, x, y, r * 1.25, r * 1.0, { mid: 2 });
  p.disc(K.void, x, y + r * 0.08, r * 0.82, r * 0.66);
  p.disc(K.clot, x + r * 0.1, y + r * 0.28, r * 0.5, r * 0.32);
  p.dot(K.glint, x - r * 0.45, y - r * 0.5);
  // torn lid tag
  p.line(M.skin[3]!, [x - r * 0.9, y - r * 0.55], [x - r * 0.2, y - r * 0.85], [x + r * 0.5, y - r * 0.7]);
  trickle(p, [x + r * 0.1, y + r * 0.7], run, { n: 2, spread: r * 0.7, seed, w: Math.max(0.35, r * 0.28) });
}

/** Injured eye: swollen bruised lids, a bloodshot slit, a red tear. */
export function eyeHurt(p: Painter, x: number, y: number, r: number, seed = 0): void {
  p.ball(M.meat, x, y, r * 1.3, r * 1.05, { mid: 3 });
  p.ball(M.bruise, x, y - r * 0.15, r * 1.15, r * 0.75, { mid: 3 });
  p.line(K.void, [x - r * 0.6, y + r * 0.1], [x + r * 0.6, y + r * 0.05]);
  p.dot(K.arterial, x, y + r * 0.1);
  trickle(p, [x + r * 0.2, y + r * 0.5], r * 3, { n: 1, seed, w: Math.max(0.3, r * 0.22) });
}

/**
 * Torn-off jaw below `mouth` (the head's mouth line): the upper teeth bared over an open throat, the tongue
 * hanging, a sheet of blood down the neck. `w` = half width of the mouth.
 */
export function jawTorn(p: Painter, mouth: Pt, w: number, h: number, o: { teeth?: Mat; fangs?: boolean; seed?: number } = {}): void {
  const [x, y] = mouth;
  // ragged hole where the jaw was
  p.fill(K.void, [
    [x - w * 1.1, y - h * 0.05],
    [x + w * 1.1, y - h * 0.05],
    [x + w * 0.9, y + h * 0.5],
    [x + w * 0.4, y + h * 0.9],
    [x - w * 0.3, y + h * 0.95],
    [x - w * 0.95, y + h * 0.45],
  ]);
  // meat walls
  p.limb(M.meat, [x - w * 1.0, y], [x - w * 0.7, y + h * 0.9], w * 0.32, w * 0.22, { mid: 3 });
  p.limb(M.meat, [x + w * 1.0, y], [x + w * 0.7, y + h * 0.9], w * 0.32, w * 0.22, { mid: 2 });
  // tongue hanging out of the throat
  p.limb(M.gut, [x - w * 0.05, y + h * 0.2], [x + w * 0.1, y + h * 1.25], w * 0.38, w * 0.3, { mid: 4 });
  p.ball(M.gut, x + w * 0.12, y + h * 1.3, w * 0.32, w * 0.28, { mid: 4 });
  // upper teeth row
  const teeth = o.teeth ?? M.bone;
  const n = Math.max(3, Math.round(w * p.s * 0.9));
  for (let i = 0; i < n; i++) {
    const tx = x - w * 0.85 + (i + 0.5) * ((w * 1.7) / n);
    const fang = o.fangs && (i === 1 || i === n - 2);
    p.limb(teeth, [tx, y - h * 0.05], [tx, y + h * (fang ? 0.42 : 0.18)], Math.max(0.35, (w * 0.7) / n), fang ? 0.2 : 0.3, { mid: 5 });
  }
  // blood sheet down the neck
  trickle(p, [x, y + h * 0.9], h * 3.2, { n: 4, spread: w * 0.45, seed: o.seed ?? 3, w: w * 0.18 });
}

/**
 * Opened belly between `top` (y of the lowest ribs) and `bottom` (navel / belt), centred on `cx` with half width
 * `w`: a dark cavity with meat lips, broken rib ends, and the bowel spilling out in loops down to `hang`.
 */
export function disembowel(p: Painter, cx: number, top: number, bottom: number, w: number, hang: number, o: { seed?: number; undead?: boolean } = {}): void {
  const seed = o.seed ?? 5;
  const h = bottom - top;
  const hole: Pt[] = [
    [cx - w * 0.9, top + h * 0.15],
    [cx - w * 0.4, top],
    [cx + w * 0.3, top + h * 0.05],
    [cx + w * 0.95, top + h * 0.25],
    [cx + w * 0.8, bottom - h * 0.1],
    [cx + w * 0.2, bottom + h * 0.05],
    [cx - w * 0.6, bottom],
    [cx - w * 1.0, bottom - h * 0.3],
  ];
  p.fill(K.void, hole);
  // meat lips: thick shaded rims around the cavity
  for (let i = 0; i < hole.length; i++) {
    const a = hole[i]!;
    const b = hole[(i + 1) % hole.length]!;
    p.limb(M.meat, a, b, w * 0.13, w * 0.11, { mid: i < 4 ? 4 : 3 });
  }
  p.fill(K.clot, hole.map((q) => [cx + (q[0] - cx) * 0.7, top + h * 0.5 + (q[1] - top - h * 0.5) * 0.65] as const));
  // rib ends at the top
  for (let i = 0; i < 3; i++) {
    const x = cx - w * 0.6 + i * w * 0.55;
    p.limb(M.bone, [x, top - h * 0.1], [x + w * 0.12, top + h * 0.18], w * 0.07, w * 0.05, { mid: 5 });
  }
  // coils inside
  for (let i = 0; i < 4; i++) {
    const x = cx - w * 0.5 + (i % 2) * w * 0.55 + (noise3(i, seed, 1) - 0.5) * w * 0.2;
    const y = top + h * (0.3 + 0.25 * Math.floor(i / 2));
    p.ball(M.gut, x, y, w * 0.34, w * 0.2, { mid: 3, rot: (noise3(i, seed, 2) - 0.5) * 0.9 });
  }
  // spilled loops hanging out
  let q: Pt = [cx - w * 0.15, bottom - h * 0.1];
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const t = (i + 1) / steps;
    const nq: Pt = [cx + Math.sin(i * 1.9 + seed) * w * 0.55, bottom + (hang - bottom) * t];
    p.limb(M.gut, q, nq, w * 0.2, w * 0.19, { mid: 4 });
    q = nq;
  }
  p.ball(M.gut, q[0], q[1], w * 0.24, w * 0.2, { mid: 3 });
  // a second, shorter loop
  p.limb(M.gut, [cx + w * 0.35, bottom - h * 0.05], [cx + w * 0.55, bottom + (hang - bottom) * 0.4], w * 0.18, w * 0.16, { mid: 3 });
  p.ball(M.gut, cx + w * 0.5, bottom + (hang - bottom) * 0.42, w * 0.2, w * 0.17, { mid: 3 });
  trickle(p, [cx - w * 0.6, bottom], (hang - bottom) * 0.9, { n: 3, spread: w * 0.5, seed, w: w * 0.07 });
}

/** A cut: a short gash across the form, dark lips, a wet red line, a bead running from its low end. */
export function cut(p: Painter, a: Pt, b: Pt, w: number, seed = 0): void {
  p.stroke(K.clot, w * 0.9, a, b);
  p.stroke(K.fresh, w * 0.45, a, b);
  p.line(K.glint, a, along(a, b, 0.4));
  const low = a[1] > b[1] ? a : b;
  trickle(p, low, 3 + noise3(seed, 1, 1) * 5, { n: 1, seed, w: w * 0.5 });
}

/** A crushed head on the neck: the stump, skull shards splayed in a dark mess, the lower jaw hanging by skin. */
export function pulped(p: Painter, top: Pt, r: number, seed = 0): void {
  p.ball(M.meat, top[0], top[1] - r * 0.4, r * 1.6, r * 1.1, { mid: 2 });
  p.ball(M.gut, top[0] + r * 0.2, top[1] - r * 0.7, r * 0.9, r * 0.6, { mid: 3 });
  for (let k = 0; k < 6; k++) {
    const a = -Math.PI * (0.1 + (k / 5) * 0.8);
    const q: Pt = [top[0] + Math.cos(a) * r * 1.3, top[1] - r * 0.4 + Math.sin(a) * r * 0.9];
    p.limb(M.bone, q, [q[0] + Math.cos(a) * r * (0.6 + noise3(k, seed, 1) * 0.6), q[1] + Math.sin(a) * r * 0.6], r * 0.28, r * 0.06, { mid: 5 });
  }
  // the jaw hanging off one side by a strip of skin
  const j: Pt = [top[0] + r * 1.1, top[1] + r * 0.9];
  p.limb(M.skin, [top[0] + r * 0.9, top[1]], j, r * 0.25, r * 0.2, { mid: 3 });
  p.limb(M.bone, j, [j[0] - r * 0.9, j[1] + r * 0.5], r * 0.35, r * 0.3, { mid: 4 });
  for (let k = 0; k < 4; k++) p.dot(M.bone[6]!, j[0] - r * 0.2 - k * r * 0.2, j[1] + r * 0.05 + k * r * 0.12);
  trickle(p, [top[0], top[1] + r * 0.4], r * 4, { n: 4, spread: r * 0.5, seed, w: r * 0.18 });
}

/** Spurt aim along a limb stump (outward and a little up). */
export function stumpAim(from: Pt, end: Pt): Pt {
  const d = dir(from, end);
  return [d.dx * 0.9, d.dy * 0.9 - 0.35];
}
