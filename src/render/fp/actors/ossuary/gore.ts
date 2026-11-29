// Front-view wounds for the Ossuary billboards (ART_DIRECTION §8): stumps, neck nubs, gouged sockets, drips and
// pools. Living things bleed fresh red, undead clotted ichor (`blood[1–4]`, glint `blood[6]`).

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL, rampOf } from '../../../pixel/palette';
import { clamp, type Painter, type Pt } from './paint';

const BL = PAL.blood;
const B = PAL.bone;

export type BloodKind = 'fresh' | 'undead';

export interface BloodTones {
  rim: number;
  dark: number;
  mid: number;
  light: number;
  wet: number;
}

export function bloodTones(kind: BloodKind): BloodTones {
  return kind === 'fresh'
    ? { rim: BL[2]!, dark: BL[4]!, mid: BL[5]!, light: BL[6]!, wet: BL[7]! }
    : { rim: BL[1]!, dark: BL[2]!, mid: BL[3]!, light: BL[4]!, wet: BL[6]! };
}

/**
 * A rivulet running down from (x, y) for `len` design units, 1 px wide (2 px at the source when big), with a bead
 * that swells at its tip and falls away on a loop of 8 frames. `wiggle` bends it with the surface it runs on.
 */
export function drip(p: Painter, x: number, y: number, len: number, frame: number, kind: BloodKind, seed = 0, wiggle = 0.6, animate = true, floorY = 0): void {
  const t = bloodTones(kind);
  const [sx, sy] = p.ip(x, y);
  const floorPx = p.ip(x, floorY)[1];
  const L = Math.max(2, Math.round(len * p.s));
  let px = sx;
  for (let i = 0; i < L; i++) {
    if (i > 0 && hash3(seed, i >> 2, 77) % 7 === 0 && wiggle > 0) px += hash3(seed, i, 3) % 2 ? 1 : -1;
    const col = i < L * 0.35 ? t.dark : i < L * 0.8 ? t.mid : t.dark;
    p.g.plot(px, sy + i, col);
    if (i < 2 && p.s > 1.6) p.g.plot(px + 1, sy + i, t.rim);
    if (i === 1 && p.s > 1.2) p.g.plot(px - 1, sy + i, t.light);
  }
  // the bead at the tip: swells for 5 frames, then drops away
  const ph = animate ? (frame + (seed % 8)) % 8 : 3;
  const tipY = sy + L;
  if (ph < 5) {
    const grow = ph >= 2 ? 1 : 0;
    p.g.plot(px, tipY, t.mid);
    if (grow) p.g.plot(px, tipY + 1, t.light);
    if (ph >= 4 && p.s > 1.2) p.g.plot(px, tipY + 2, t.dark);
  } else {
    const fall = (ph - 4) * Math.max(2, Math.round(p.s * 2));
    if (tipY + fall >= floorPx) return; // it reached the floor (the fx layer owns the splash)
    p.g.plot(px, tipY + fall, t.light);
    if (p.s > 1.2) p.g.plot(px, tipY + fall - 1, t.mid);
  }
}

/** A wet smear / stain over already drawn art (blood running over a face or ribs). */
export function stain(p: Painter, pts: readonly Pt[], width: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const w0 = width * (1 - (i / (pts.length - 1)) * 0.55);
    const w1 = width * (1 - ((i + 1) / (pts.length - 1)) * 0.55);
    p.capsule(a[0], a[1], b[0], b[1], w0, w1, (s, _tt, x, y) => {
      const n = hash3(x, y, seed) % 9;
      if (s > 0.55 && n < 3) return t.light;
      if (s < -0.5) return t.rim;
      return n === 0 ? t.light : t.mid;
    });
  }
}

/** Splintered bone end (pointing along dir) with a clotted ring: undead stumps ooze, they do not spurt. */
export function splinteredBone(p: Painter, x: number, y: number, dx: number, dy: number, r: number, kind: BloodKind, seed = 0): void {
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  // shaft
  p.capsule(x, y, x + ux * len * 0.7, y + uy * len * 0.7, r, r * 0.9, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  // jagged splinters at the end
  const tip = (k: number, l: number) => [x + ux * len * l + nx * r * k, y + uy * len * l + ny * r * k] as const;
  const spikes: [number, number][] = [[-0.8, 1.0], [-0.1, 0.78], [0.55, 1.12], [0.9, 0.82]];
  const base0 = tip(-1, 0.66);
  const base1 = tip(1, 0.66);
  const pts: Pt[] = [base0];
  for (const [k, l] of spikes) pts.push(tip(k, l + (hash3(seed, k * 10, 4) % 3) * 0.04));
  pts.push(base1);
  p.poly(pts, (px, py) => (hash3(px, py, seed) % 4 === 0 ? B[5]! : B[6]!));
  const tp = tip(0.55, 1.12);
  p.dot(tp[0], tp[1], B[7]!);
  // marrow / ichor at the break
  const m = tip(0, 0.72);
  p.dot(m[0], m[1], bloodTones(kind).dark);
}

/** Torn ring of flesh (or clotted ichor) around a joint: the cut face of a stump, ragged at the rim. */
export function woundRing(p: Painter, x: number, y: number, rx: number, ry: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  const gx = rx * 1.3;
  const gy = ry * 1.3;
  p.region(x - gx, y - gy, x + gx, y + gy, (u, v) => {
    const nx = (u - x) / rx;
    const ny = (v - y) / ry;
    const a = Math.atan2(ny, nx);
    const rag = 1 + 0.18 * Math.sin(a * 5 + seed) + 0.1 * Math.sin(a * 11 + seed * 3);
    return nx * nx + ny * ny <= rag * rag;
  }, (px, py, u, v) => {
    const nx = (u - x) / rx;
    const ny = (v - y) / ry;
    const d = nx * nx + ny * ny;
    const n = hash3(px, py, seed) % 5;
    if (d > 0.7) return n < 3 ? t.rim : t.dark;
    if (d > 0.25) return ny < -0.1 && nx < 0.1 && n < 3 ? t.mid : t.dark;
    return n === 0 ? t.light : t.mid;
  });
  p.dot(x - rx * 0.3, y - ry * 0.35, t.wet);
}

/**
 * Decapitation: the neck vertebra stays as a nub with a white splintered tip and a ring of blood / ichor on top;
 * a pulse wells up and falls back (4-frame cycle). Nothing sits above it.
 */
export function neckNub(p: Painter, x: number, y: number, r: number, frame: number, kind: BloodKind): void {
  const t = bloodTones(kind);
  // vertebra nub
  p.capsule(x, y + r * 1.2, x, y - r * 0.6, r * 0.55, r * 0.5, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  woundRing(p, x, y, r * 1.25, r * 0.55, kind, 31);
  p.capsule(x + r * 0.1, y - r * 0.2, x + r * 0.15, y - r * 1.15, r * 0.28, r * 0.18, { ramp: 'bone', base: 6, shadow: 2, light: 1 });
  p.dot(x + r * 0.15, y - r * 1.2, B[7]!);
  // pulse
  const pulse = [0, 2, 3, 1, 0, 1, 2, 1][frame % 8]!;
  const [px, py] = p.ip(x - r * 0.45, y - r * 0.4);
  for (let i = 0; i < pulse; i++) {
    p.g.plot(px, py - 1 - i, i === pulse - 1 ? t.light : t.mid);
    if (p.s > 1.5) p.g.plot(px - 1, py - 1 - i, t.dark);
  }
}

/** A flat pool on the floor under a body (squashed ellipse with a ragged rim and a wet glint). */
export function pool(p: Painter, cx: number, cy: number, rx: number, ry: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  p.region(cx - rx * 1.3, cy - ry * 1.4, cx + rx * 1.3, cy + ry * 1.4, (u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const a = Math.atan2(ny, nx);
    const wob = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 7 + seed * 2);
    return nx * nx + ny * ny <= wob * wob;
  }, (x, y, u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    const d = Math.sqrt(nx * nx + ny * ny);
    if (d > 0.85) return t.rim;
    if (d > 0.6) return t.dark;
    if (nx < -0.2 && ny < -0.1 && d < 0.5 && hash3(x, y, seed) % 5 === 0) return t.light;
    return t.mid;
  });
  p.dot(cx - rx * 0.35, cy - ry * 0.3, t.wet);
}

/** Small splatter dots around a point (blood flicked onto bones / skin). */
export function spatter(p: Painter, cx: number, cy: number, r: number, n: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  for (let i = 0; i < n; i++) {
    const a = (hash3(seed, i, 1) / 4294967296) * Math.PI * 2;
    const d = r * (0.3 + (hash3(seed, i, 2) / 4294967296) * 0.7);
    p.dot(cx + Math.cos(a) * d, cy + Math.sin(a) * d, i % 3 === 0 ? t.light : t.mid);
  }
}

export { clamp };

/**
 * Arterial spurt from a stump (STYLE RULES v2 §15): three pulses ~120 ms apart then a lull, on an 8-frame cycle.
 * Each pulse throws a stretched core along a gravity arc in direction (dx, dy) (design units, any length), with
 * elongated droplets breaking off its front and a 1 px wet glint on the lit side. Undead ichor does not spurt.
 */
export function spurt(p: Painter, x: number, y: number, dx: number, dy: number, frame: number, kind: BloodKind, strength = 1, seed = 0): void {
  if (kind === 'undead') return;
  const t = bloodTones(kind);
  const ph = (frame + (seed % 8)) % 8;
  const P = [1, 0.7, 0.95, 0.45, 0.15, 0, 0, 0.25][ph]! * strength;
  if (P <= 0.05) return;
  const L = Math.hypot(dx, dy) || 1;
  const vx = (dx / L) * 2.4;
  const vy = (dy / L) * 2.4;
  const g = 0.22;
  const at = (s: number): Pt => [x + vx * s, y + vy * s + g * s * s];
  const sMax = 7 * P + 2;
  // the core: thick at the source, thinning along the arc
  const pts: Pt[] = [];
  for (let s = 0; s <= sMax; s += 0.8) pts.push(at(s));
  p.chain(pts, 0.75 * Math.min(1, P + 0.3), 0.3, (sh, _tt, px, py) => {
    if (sh > 0.45) return hash3(px, py, seed) % 3 ? t.light : t.wet;
    if (sh < -0.45) return t.dark;
    return t.mid;
  });
  // droplets breaking off the front, elongated along their velocity
  const n = 2 + Math.round(P * 3);
  for (let i = 0; i < n; i++) {
    const s = sMax + 1.2 + i * (1.4 + (hash3(seed, i, ph) % 3) * 0.5);
    const [qx, qy] = at(s);
    const [rx, ry] = at(s - 0.6);
    p.line(rx, ry, qx, qy, i % 2 ? t.mid : t.light);
    p.dot(qx, qy, t.light);
  }
  // the glint at the source
  const [gx, gy] = at(0.4);
  p.dot(gx - 0.3, gy - 0.3, t.wet);
}

/**
 * Burn damage over what is already drawn in a design box: patches of char (stone / ink black), a seared rim of
 * rust round each patch, blistered or scorched skin, and glowing embers (emissive, flickering with the frame).
 * `amount` 0..1. `material` picks the scorch: bone blackens, flesh blisters, cloth smoulders.
 */
export function burnOver(p: Painter, x0: number, y0: number, x1: number, y1: number, amount: number, frame: number, seed = 0): void {
  if (amount <= 0) return;
  const thr = 0.84 - amount * 0.3;
  const embers: [number, number, number][] = [];
  p.tint(x0, y0, x1, y1, () => true, (c, x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const n = fbm2(u * 0.22 + seed, v * 0.22, 91);
    if (n < thr - 0.08) return c;
    const ref = rampOf(c);
    const idx = ref ? ref.index / Math.max(1, (PAL[ref.ramp].length - 1)) : 0.4;
    if (n < thr) {
      // seared edge: the material browned, a step darker and warm
      return idx > 0.55 ? PAL.rust[3]! : idx > 0.3 ? PAL.rust[2]! : PAL.rust[1]!;
    }
    // the crust keeps the form: its light value survives in ash greys over black, cracked by ember fissures
    const fiss = Math.abs(fbm2(u * 0.32 + seed, v * 0.32, 93) - 0.5) < 0.018;
    if (fiss && n > thr + 0.05) {
      embers.push([x, y, hash3(x, y, seed) % 3]);
      return PAL.rust[2]!;
    }
    if (idx > 0.75) return PAL.stone[5]!; // ash on the lit ridges
    if (idx > 0.5) return PAL.stone[3]!;
    if (idx > 0.25) return PAL.stone[2]!;
    return PAL.stone[1]!;
  });
  p.glow(() => {
    for (const [x, y, k] of embers) {
      const fl = (hash3(x, y, frame) % 4);
      if (fl === 0) continue;
      p.g.plot(x, y, k === 0 && fl === 3 ? PAL.gold[5]! : fl >= 2 ? PAL.gold[4]! : PAL.gold[3]!);
    }
  });
}

/**
 * Disembowelled: a ragged gash across the belly at (x, y) of half width w (design units on the torso card), the
 * guts spilling out of it in wet loops that hang down past the hips, swinging a little with the frame; blood sheets
 * down below. Living flesh only (the undead cave in instead).
 */
export function disembowel(p: Painter, x: number, y: number, w: number, frame: number, kind: BloodKind, seed = 0): void {
  const t = bloodTones(kind);
  const F = PAL.flesh;
  // the gash: dark inside, a raw rim of torn skin
  p.region(x - w * 1.2, y - w * 0.6, x + w * 1.2, y + w * 0.6, (u, v) => {
    const nx = (u - x) / w;
    const ny = (v - y - nx * w * 0.12) / (w * 0.32);
    const rag = 1 + 0.2 * Math.sin(nx * 9 + seed) + 0.1 * Math.sin(nx * 17 + seed);
    return nx * nx + ny * ny <= rag;
  }, (px, py, u, v) => {
    const nx = (u - x) / w;
    const ny = (v - y - nx * w * 0.12) / (w * 0.32);
    const d = nx * nx + ny * ny;
    if (d > 0.62) return hash3(px, py, seed) % 3 ? t.mid : F[1]!;
    return ny < 0 ? PAL.stone[0]! : t.rim;
  });
  // loops of gut: a chain swinging down out of the gash, glistening on the lit side
  const sw = Math.sin((frame % 8) / 8 * Math.PI * 2) * 0.5;
  const gut = (s: number, x0: number, drop: number, wid: number): void => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = i / 10;
      const loop = Math.sin(a * Math.PI * 2 + s) * wid;
      pts.push([x0 + loop + sw * a * 1.4, y + a * drop + Math.sin(a * Math.PI) * 0.8]);
    }
    p.chain(pts, w * 0.16, w * 0.14, (sh, _tt, px, py) => {
      if (sh > 0.6) return hash3(px, py, seed + 3) % 3 ? F[4]! : t.wet;
      if (sh > 0.1) return F[3]!;
      if (sh > -0.45) return hash3(px, py, 9) % 4 === 0 ? t.light : F[2]!;
      return t.dark;
    });
  };
  gut(0.4, x - w * 0.35, w * 1.6, w * 0.22);
  gut(2.1, x + w * 0.15, w * 2.2, w * 0.28);
  if (p.detail >= 1) gut(4.0, x + w * 0.55, w * 1.2, w * 0.16);
  // blood running from the gash down the groin
  stain(p, [[x - w * 0.6, y + w * 0.3], [x - w * 0.7, y + w * 1.4], [x - w * 0.5, y + w * 2.4]], w * 0.14, kind, seed + 1);
  drip(p, x + w * 0.2 + sw, y + w * 2.4, 2.6, frame, kind, seed + 5, 0.6, true, 0);
}

export type WoundSurface = 'flesh' | 'bone' | 'plate' | 'cloth';

/**
 * Wounds accumulating as the hp drops (registry `hpFrac`): `n` cuts at seeded spots of a design box (on whatever
 * card is current), each drawn for its surface — a gash with a drip (flesh), a crack and a chip oozing ichor (bone),
 * a dent with bright scratches (plate), a slit soaking dark (cloth).
 */
export function hpWounds(p: Painter, frame: number, n: number, kind: BloodKind, box: readonly [number, number, number, number], surface: WoundSurface, seed = 0): void {
  if (n <= 0) return;
  const t = bloodTones(kind);
  const [x0, y0, x1, y1] = box;
  for (let i = 0; i < n; i++) {
    const x = x0 + ((hash3(seed, i, 1) % 1000) / 1000) * (x1 - x0);
    const y = y0 + ((hash3(seed, i, 2) % 1000) / 1000) * (y1 - y0);
    const a = -0.6 + ((hash3(seed, i, 3) % 100) / 100) * 1.2;
    const L = (Math.min(x1 - x0, y1 - y0) * 0.22) * (0.7 + (hash3(seed, i, 4) % 5) * 0.1);
    const dx = Math.cos(a) * L;
    const dy = Math.sin(a) * L;
    if (surface === 'bone') {
      p.polyline([[x - dx, y - dy], [x - dx * 0.2, y + 0.4], [x + dx * 0.3, y - 0.3], [x + dx, y + dy]], PAL.stone[0]!);
      p.dot(x + dx * 0.5, y + dy * 0.5 - 0.6, B[6]!);
      stain(p, [[x, y + 0.5], [x - 0.2, y + L * 0.8]], 0.35, kind, seed + i);
      continue;
    }
    if (surface === 'plate') {
      p.ellipse(x, y, L * 0.45, L * 0.3, (_x, _y, nx, ny) => (nx + ny < -0.4 ? PAL.steel[1]! : nx + ny > 0.5 ? PAL.steel[5]! : PAL.steel[2]!));
      p.line(x - dx, y - dy, x + dx, y + dy, PAL.steel[6]!);
      if (i % 2 === 0) stain(p, [[x, y + L * 0.2], [x + 0.2, y + L]], 0.35, kind, seed + i);
      continue;
    }
    // flesh / cloth: a gash, lips darker, the wet inside lit along its upper edge
    p.capsule(x - dx, y - dy, x + dx, y + dy, L * 0.12, L * 0.08, (s) => (s > 0.4 ? t.light : s > -0.3 ? t.mid : t.rim));
    if (surface === 'cloth') p.capsule(x - dx * 1.2, y - dy * 1.2 + 0.6, x + dx * 1.2, y + dy * 1.2 + 0.6, L * 0.2, L * 0.15, () => t.dark);
    p.line(x - dx * 0.7, y - dy * 0.7 - 0.4, x + dx * 0.6, y + dy * 0.6 - 0.4, t.wet);
    if (i % 2 === 0) drip(p, x, y + L * 0.15, 1.6 + (i % 3), frame + i, kind, seed + i * 3, 0.6, true, 0);
  }
}

/**
 * The head crushed to pulp (registry `pulped`): a ragged mass of meat and bone shards on the neck, an eye hanging
 * by its cord, the jaw dangling, pulsing (living) or oozing (undead). (x, y) is the top of the neck, k the scale.
 */
export function pulpedHead(p: Painter, x: number, y: number, k: number, frame: number, kind: BloodKind, undead: boolean): void {
  const t = bloodTones(kind);
  const F = PAL.flesh;
  // the mass
  p.region(x - 6 * k, y - 7 * k, x + 6 * k, y + 2 * k, (u, v) => {
    const nx = (u - x) / (5 * k);
    const ny = (v - y + 2.6 * k) / (3.6 * k);
    const a = Math.atan2(ny, nx);
    const rag = 1 + 0.25 * Math.sin(a * 6 + 1) + 0.15 * Math.sin(a * 11);
    return nx * nx + ny * ny <= rag * rag;
  }, (px, py, u, v) => {
    const h = hash3(px, py, 7) % 7;
    if (undead) return h < 2 ? B[2]! : h < 4 ? t.dark : h < 5 ? B[4]! : t.rim;
    const top = v < y - 3.5 * k;
    if (h === 0) return t.wet;
    return top ? (h < 3 ? F[2]! : t.light) : h < 3 ? t.dark : h < 5 ? t.mid : F[1]!;
  });
  // shards of skull sticking out
  for (const [a, l] of [[-2.4, 3.2], [-1.2, 2.6], [-0.4, 3.6], [0.6, 2.8], [1.6, 3.0]] as const) {
    const bx = x + Math.cos(a - Math.PI / 2) * 3.4 * k;
    const by = y - 2.6 * k + Math.sin(a - Math.PI / 2) * 2.4 * k;
    p.poly([[bx - 0.7 * k, by + 0.5 * k], [bx + 0.7 * k, by + 0.3 * k], [bx + Math.cos(a - Math.PI / 2) * l * 0.5 * k, by + Math.sin(a - Math.PI / 2) * l * 0.5 * k]], (px) => (px % 2 ? B[5]! : B[6]!));
  }
  // the jaw dangling by a strip, an eye hanging by its cord (living)
  p.chain([[x + 2.4 * k, y - 0.6 * k], [x + 3 * k, y + 1.6 * k], [x + 2.2 * k, y + 3.4 * k]], 0.5 * k, 0.35 * k, (s) => (s > 0 ? F[2]! : t.dark));
  p.capsule(x + 0.6 * k, y + 3.2 * k, x + 3.6 * k, y + 3.6 * k, 0.9 * k, 0.8 * k, { ramp: 'bone', base: 4, shadow: 2, light: 1 });
  if (!undead) {
    p.line(x - 2 * k, y - 1 * k, x - 2.6 * k, y + 2.4 * k, t.dark);
    p.ellipse(x - 2.6 * k, y + 3.0 * k, 0.9 * k, 0.9 * k, (_x, _y, nx, ny) => (nx * nx + ny * ny > 0.6 ? t.mid : -nx - ny > 0.5 ? B[7]! : B[5]!));
    spurt(p, x, y - 4 * k, 0.3, -1.4, frame, kind, 0.9, 11);
  }
  drip(p, x - 0.6 * k, y + 1.4 * k, 2.6, frame, kind, 31, 0.6, true, 0);
  drip(p, x + 2.2 * k, y + 3.6 * k, 2.0, frame + 3, kind, 33, 0.6, true, 0);
}
