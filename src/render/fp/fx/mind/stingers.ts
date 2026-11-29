// Death's Door and the madness spikes: short stingers played over everything else.

import { BAYER4 } from '../../../pixel/dither';
import { noise3, prng } from '../../../pixel/prng';
import { GHOST_ROLES, blitRoles, whispers } from './apparitions';
import { ROLE, executioner, phantomArm, visage } from './art';
import { rnd, type Fx } from './ctx';
import { toIndexSprite } from './frame';
import { stingerPhase } from './motion';
import { COLD, CONTRAST, DRAIN, GREY, LUM, SAME, SHADE, UP1, UP2, UP3, pi, tint } from './pal';
import { bloodDrips, bloodRim, veins } from './rims';
import { PHANTOM_ROLES } from './traumas';
import { WARM_ONCE, shaft } from './virtues';
import type { MindStinger, MindStingerId } from './types';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const view = (fx: Fx): { cx: number; cy: number; rx: number; ry: number } => ({ cx: fx.w / 2, cy: fx.h / 2, rx: fx.w / 2, ry: (fx.h / 2) * 1.15 });

/**
 * Death's Door: a blood-rimmed screen with a slow pulse. The rim is clotted at the edge and wet at its lip, long
 * drips hang from the top; inside it sight is grey and narrow, and it dims on every toll of the heart.
 */
export function deathsDoorFx(fx: Fx, slam = 0): void {
  const { f } = fx;
  const beat = fx.still ? 0.25 : fx.beat;
  f.radial({ ...view(fx), ragged: 0.06 }, (d) => (d - 0.12) * 3.4 * fx.k, DRAIN);
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 0.66 + beat * 0.1) * 6 * fx.k);
  if (beat > 0.15) f.mix(SHADE[1]!, beat * 0.8);
  bloodRim(fx, (1 + slam) * fx.k, beat);
  bloodDrips(fx, (1 + slam) * fx.k, beat);
  // fine veins lace the blackout and reach past it, surging on every toll
  veins(fx, (0.34 + 0.3 * beat) * fx.k, 0.1 + beat, 'blood', 18);
}

// ---- cracks (affliction onset) ----------------------------------------------------------------------------------

interface Cracks {
  x: Int16Array;
  y: Int16Array;
  order: Uint8Array;
  n: number;
}
const crackSets = new Map<string, Cracks>();
function crackSet(w: number, h: number, seed: number): Cracks {
  const key = `${w}x${h}:${seed}`;
  let c = crackSets.get(key);
  if (c) return c;
  const xs: number[] = [];
  const ys: number[] = [];
  const os: number[] = [];
  const r = prng(seed * 4099 + 3);
  const ox = w / 2 + r.range(-36, 36);
  const oy = h / 2 + r.range(-24, 10);
  const seg = (x0: number, y0: number, x1: number, y1: number, order: number): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= n; i++) {
      xs.push(Math.round(x0 + ((x1 - x0) * i) / n));
      ys.push(Math.round(y0 + ((y1 - y0) * i) / n));
      os.push(Math.min(255, Math.round(order)));
    }
  };
  // glass: long straight rays from the point of the blow, kinked a little, tied together by rings of chords
  const n = 11;
  const rings = [18, 44, 82, 132, 196];
  const pts: [number, number][][] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + r.range(-0.2, 0.2);
    const ray: [number, number][] = [[ox, oy]];
    let x = ox;
    let y = oy;
    let ang = a;
    let dist = 0;
    for (const ring0 of [...rings, 330]) {
      ang = a + r.range(-0.13, 0.13);
      const ring = ring0 * r.range(0.72, 1.25);
      const nx = ox + Math.cos(ang) * ring;
      const ny = oy + Math.sin(ang) * ring * 0.8;
      seg(x, y, nx, ny, dist * 0.42);
      dist = ring;
      x = nx;
      y = ny;
      ray.push([x, y]);
    }
    pts.push(ray);
  }
  rings.forEach((ring, ri) => {
    for (let k = 0; k < n; k++) {
      if (r.chance(ri < 1 ? 0.3 : 0.55)) continue;
      const a = pts[k]![ri + 1]!;
      const c2 = pts[(k + 1) % n]![ri + 1]!;
      seg(a[0], a[1], c2[0], c2[1], ring * 0.42 + 6);
    }
  });
  crackSets.set(key, (c = { x: Int16Array.from(xs), y: Int16Array.from(ys), order: Uint8Array.from(os), n: xs.length }));
  return c;
}

function cracks(fx: Fx, reach: number, amount: number, seed: number): void {
  const { f } = fx;
  const c = crackSet(fx.w, fx.h, seed & 3);
  const maxOrder = reach * 150;
  const th = Math.round(amount * 16);
  const ink = pi('stone', 0);
  const edge = pi('bone', 6);
  for (let i = 0; i < c.n; i++) {
    if (c.order[i]! > maxOrder) continue;
    const x = c.x[i]!;
    const y = c.y[i]!;
    if (th < 16 && BAYER4[((y & 3) << 2) | (x & 3)]! >= th) continue;
    // the lit lip of the break, then the break
    if (c.order[i]! < maxOrder * 0.6) f.put(x, y - 1, edge);
    else f.map(x, y - 1, UP2);
    f.put(x, y, ink);
  }
}

/** The visage as it burns in: old bone, hue-shifted (warm lights, cold violet shadow), ink sockets, an ember in each. */
export const VISAGE_ROLES: Readonly<Record<number, number | Uint8Array>> = {
  [ROLE.rim]: pi('bone', 5),
  [ROLE.pale]: pi('bone', 3),
  [ROLE.fold]: pi('bone', 1),
  [ROLE.body]: pi('stone', 2),
  [ROLE.void]: pi('stone', 0),
  [ROLE.core]: pi('gold', 6),
  [ROLE.eye]: pi('blood', 5),
};

/** A thing remembered: darker than the memory around it, edged in cold light, its eyes and its steel the only bright things. */
const MEMORY_ROLES: Readonly<Record<number, number | Uint8Array>> = {
  [ROLE.body]: SHADE[6]!,
  [ROLE.fold]: SHADE[4]!,
  [ROLE.rim]: pi('teal', 6),
  [ROLE.void]: pi('stone', 0),
  [ROLE.eye]: pi('bone', 7),
  [ROLE.core]: pi('teal', 7),
  [ROLE.wet]: pi('blood', 5),
  [ROLE.pale]: pi('teal', 4),
};

/** A filled triangle of remapped pixels. */
function mapTriangle(fx: Fx, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, table: Uint8Array, amount: number): void {
  const { f, w, h } = fx;
  const th = Math.round(clamp01(amount) * 16);
  if (th <= 0) return;
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
  const edges: readonly (readonly [number, number, number, number])[] = [
    [ax, ay, bx, by],
    [bx, by, cx, cy],
    [cx, cy, ax, ay],
  ];
  for (let y = y0; y <= y1; y++) {
    let xl = Infinity;
    let xr = -Infinity;
    const yc = y + 0.5;
    for (const [x0, yy0, x1, yy1] of edges) {
      if (yy0 === yy1 || yc < Math.min(yy0, yy1) || yc >= Math.max(yy0, yy1)) continue;
      const x = x0 + ((yc - yy0) / (yy1 - yy0)) * (x1 - x0);
      if (x < xl) xl = x;
      if (x > xr) xr = x;
    }
    if (xl > xr) continue;
    const row = y * w;
    for (let x = Math.max(0, Math.ceil(xl)); x <= Math.min(w - 1, Math.floor(xr)); x++) {
      if (BAYER4[((y & 3) << 2) | (x & 3)]! >= th) continue;
      f.idx[row + x] = table[f.idx[row + x]!]!;
    }
  }
}

// ---- the stingers -----------------------------------------------------------------------------------------------

/** Resolve test (stress reaches 100): the heart stops. Colour drains, sight irises shut to a point, holds on one beat, and snaps open. */
function resolveTest(fx: Fx, p: number): void {
  const { f } = fx;
  f.mix(GREY, clamp01(p < 0.75 ? p * 4 : (1 - p) * 4));
  const r0 = p < 0.45 ? 1.3 - Math.pow(p / 0.45, 2) * 1.12 : p < 0.7 ? 0.18 - 0.05 * Math.sin(((p - 0.45) / 0.25) * Math.PI) : 0.18 + Math.pow((p - 0.7) / 0.3, 0.6) * 1.2;
  f.radial({ ...view(fx), ragged: 0.07 }, (d) => ((d - r0) / 0.16) * 9);
  if (p > 0.45 && p < 0.7) {
    // one beat, alone: a pale ring at the edge of what is left
    f.radial(view(fx), (d) => (Math.abs(d - r0) < 0.035 ? 1 : 0), [SAME, tint('bone', 90, 6)]);
  }
}

/** Affliction onset: something breaks. A hard flash, the view cracks like glass from the middle and tears sideways, red floods the rim. */
function afflictionOnset(fx: Fx, p: number, seed: number): void {
  const { f, h } = fx;
  if (p < 0.07 && !fx.still) {
    f.remap(UP3);
    f.mix(tint('bone', 80, 7), 0.5);
  } else if (p < 0.14 && !fx.still) {
    f.remap(CONTRAST);
    f.mix(tint('blood', 40, 7), 0.7);
  }
  const k = 1 - p;
  if (!fx.still) {
    const g = fx.step;
    f.shiftRows((y) => (noise3(y >> 2, g, seed + 241) < 0.22 * k ? Math.round((noise3(y >> 2, g, seed + 242) - 0.5) * 30 * k) : 0));
  }
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 1.25 + 0.75 * k) * 8, [SAME, tint('blood', 10, 5)]);
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 0.9 + 0.45 * k) * 7);
  cracks(fx, clamp01(p / 0.22), p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1, seed);
  void h;
}

/**
 * Virtue onset: the dread breaks instead. The view lifts a step, clean shafts of warm light stand out from the
 * middle, a ring of gold (a bright core line, a dimmer one each side, a dithered outer edge) opens to the rim, and
 * motes are thrown outward.
 */
function virtueOnset(fx: Fx, p: number): void {
  const { f, w, h } = fx;
  const k = 1 - p;
  if (p < 0.08 && !fx.still) f.remap(UP1);
  f.radial(view(fx), (d) => (0.5 + 0.9 * k - d) * 6, [SAME, UP1]);
  const r = Math.pow(p, 0.6) * 1.5;
  if (k > 0.25) {
    const reach = (40 + r * 320) * fx.u;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.39;
      shaft(fx, w / 2, h / 2, a, 0.035 + 0.02 * (i % 2), reach, WARM_ONCE, 0.5);
    }
  }
  // the ring: three lines, one step apart, the outermost dithered
  const ringC = [pi('gold', 6), pi('gold', 5), pi('gold', 4), pi('gold', 3)];
  const fade = Math.round(Math.min(1, k * 2.2) * 16);
  const rx = (w / 2) * r;
  const ry = (h / 2) * 1.15 * r;
  const n = Math.ceil((rx + ry) * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    for (let t = -3; t <= 3; t++) {
      const x = Math.round(w / 2 + cos * (rx + t));
      const y = Math.round(h / 2 + sin * (ry + t));
      if (!f.inside(x, y)) continue;
      const bay = BAYER4[((y & 3) << 2) | (x & 3)]!;
      if (bay >= fade || (Math.abs(t) === 3 && bay > 7)) continue;
      f.put(x, y, ringC[Math.abs(t)]!);
    }
  }
  f.radial(view(fx), (d) => (d - 1.02) * 9 * k, [SAME, tint('gold', 4, 3)]);
  // a burst of motes thrown outward
  for (let i = 0; i < 60; i++) {
    const a = rnd(fx, i, 0, 251) * Math.PI * 2;
    const sp = 0.3 + rnd(fx, i, 0, 252) * 0.9;
    const d = Math.pow(p, 0.7) * sp;
    const x = Math.round(w / 2 + Math.cos(a) * d * w * 0.6);
    const y = Math.round(h / 2 + Math.sin(a) * d * h * 0.7 - p * 12);
    f.put(x, y, pi('gold', p < 0.5 ? 7 : 6));
    if (i % 3 === 0 && p < 0.7) {
      f.put(x - 1, y, pi('gold', 5));
      f.put(x + 1, y, pi('gold', 5));
      f.put(x, y - 1, pi('gold', 5));
      f.put(x, y + 1, pi('gold', 4));
    }
  }
}

/** Heart attack (stress 200): three blows that each crush the view to a red-black point, then a flat line. */
function heartAttack(fx: Fx, p: number): void {
  const { f, w, h } = fx;
  if (p < 0.72) {
    const q = (p / 0.72) * 3;
    const within = q % 1;
    // each blow: slam shut fast, ease open
    const slam = within < 0.18 ? within / 0.18 : 1 - (within - 0.18) / 0.82;
    const r0 = 1.0 - slam * 0.86 - Math.floor(q) * 0.08;
    f.mix(GREY, 0.5 + 0.2 * Math.floor(q));
    f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - r0 + 0.12 + (1 - slam) * 0.5) * 6, [SAME, tint('blood', 14, 5)]);
    f.radial({ ...view(fx), ragged: 0.1 }, (d) => ((d - r0) / 0.22) * 9);
    veins(fx, 0.5 + 0.5 * slam, slam, 'blood', 30);
  } else {
    // the line: sight is gone to a slit, the last beat runs flat across it
    const q = (p - 0.72) / 0.28;
    f.remap(GREY);
    const open = Math.round(3 + (1 - q) * 5);
    const idx = f.idx;
    for (let y = 0; y < h; y++) {
      const dd = Math.abs(y - h / 2);
      const l = dd < open ? 3 : dd < open + 6 ? 6 : 9;
      const row = y * w;
      for (let x = 0; x < w; x++) idx[row + x] = SHADE[l]![idx[row + x]!]!;
    }
    const lineEnd = Math.round(w * clamp01(q * 1.6));
    const blipAt = Math.round(w * 0.3);
    for (let x = 0; x < lineEnd; x++) {
      const dx = x - blipAt;
      const y = h / 2 + (Math.abs(dx) < 10 && q < 0.5 ? Math.round((dx < 0 ? -1 : 1) * (10 - Math.abs(dx)) * 1.6) : 0);
      f.put(x, Math.round(y), pi('bone', x > lineEnd - 8 ? 7 : 5));
      if (x > lineEnd - 3) f.put(x, Math.round(y) + 1, pi('blood', 6));
    }
  }
}

/** Death's Door opens: the rim of blood slams in from every edge, far past where it will rest, and draws back. */
function deathsDoorSlam(fx: Fx, p: number): void {
  const { f } = fx;
  if (p < 0.1 && !fx.still) f.mix(tint('blood', 30, 6), 0.85);
  const over = Math.pow(1 - p, 2) * 1.5 * (0.85 + 0.15 * Math.cos(p * 22));
  if (!fx.mind.deathsDoor) deathsDoorFx(fx, over);
  else bloodRim(fx, over * 0.9 * fx.k, 1 - p);
}

/** Horror: a face. For a few frames a skull as large as the view is burnt over the room, its jaw dropping; then only the afterimage. */
function horror(fx: Fx, p: number, seed: number): void {
  const { f, w, h } = fx;
  const sp = visage(Math.round(h * 0.98), p > 0.3 ? 1 : 0);
  const jx = fx.still ? 0 : Math.round((noise3(fx.step, seed, 261) - 0.5) * 8);
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 0.3) * 6 * (1 - p));
  const strong = p < 0.55;
  blitRoles(
    fx,
    sp,
    Math.round(w / 2 - sp.w / 2) + jx,
    Math.round(h / 2 - sp.h / 2),
    strong
      ? VISAGE_ROLES
      : { [ROLE.pale]: tint('teal', 40, 4), [ROLE.rim]: tint('teal', 60, 5), [ROLE.fold]: tint('teal', 14, 3), [ROLE.body]: SHADE[3]!, [ROLE.void]: SHADE[5]!, [ROLE.core]: pi('gold', 5), [ROLE.eye]: pi('blood', 4) },
    { amount: strong ? (p < 0.1 ? 0.6 : 1) : 0.5 * (1 - (p - 0.55) / 0.45) + 0.1, phase: fx.step & 1 },
  );
  if (!fx.still && p < 0.6) f.shiftRows((y) => (noise3(y >> 1, fx.step, seed + 262) < 0.12 ? Math.round((noise3(y >> 1, fx.step, 263) - 0.5) * 16) : 0));
}

/** Whisper: a line is said, close. Large runes write themselves across the middle of the view, a few words of it readable. */
function whisper(fx: Fx, p: number, seed: number): void {
  const { f } = fx;
  const k = Math.sin(p * Math.PI);
  f.radial({ ...view(fx), ragged: 0.08 }, (d) => (d - 0.9 + 0.3 * k) * 5);
  const sub: Fx = { ...fx, tMs: p * 5200 * 0.86 + 5200 * 8, seed: seed + fx.seed };
  whispers(sub, { lines: 1, table: tint('violet', 70, 6), legible: 0.55, scale: 2, periphery: false, salt: 61 + seed, amount: 0.55 + 0.45 * k });
  whispers(sub, { lines: 3, table: tint('violet', 30, 4), legible: 0.25, salt: 62 + seed, amount: k });
}

/**
 * Trauma flashback: a brief ghost overlay of a past death. The room goes to cold memory-teal and tears in bands;
 * over it stands what killed the hero (the sprite in `cues.killer`, or the hooded executioner with the axe coming
 * down), and the hero's own hand is raised against it, too late.
 */
function flashback(fx: Fx, p: number, seed: number): void {
  const { f, w, h } = fx;
  const inn = clamp01(p / 0.08);
  const out = p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1;
  const a = Math.min(inn, out);
  if (p < 0.05 && !fx.still) f.remap(UP2);
  f.mix(tint('teal', 4, 5), a * 0.92);
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 0.62) * 6 * a);
  if (!fx.still) {
    const g = fx.step;
    f.shiftRows((y) => (noise3(y >> 3, g, seed + 271) < 0.16 * a ? Math.round((noise3(y >> 3, g, seed + 272) - 0.5) * 22) : 0));
  }
  const killer = fx.mind.cues?.killer;
  const jx = fx.still ? 0 : Math.round((noise3(fx.step >> 1, seed, 273) - 0.5) * 4);
  if (killer) {
    const sp = toIndexSprite(killer);
    f.blit(sp, Math.round(w / 2 - sp.w / 2) + jx, Math.round(h * 0.92 - sp.h), { amount: 0.8 * a, recolor: tint('teal', 20, 7), phase: fx.step & 1 });
  } else {
    // the blow, in three held poses
    const pose = p < 0.38 ? 0 : p < 0.56 ? 1 : 2;
    const sp = executioner(Math.round(h * 0.7), pose);
    blitRoles(fx, sp, Math.round(w * 0.5 - sp.w / 2) + jx, Math.round(h * 1.1 - sp.h), MEMORY_ROLES, { amount: Math.min(1, 1.15 * a), phase: fx.step & 1 });
    if (pose === 2) {
      // what was seen last
      for (let i = 0; i < 70; i++) {
        const ang = -Math.PI * rnd(fx, i, seed, 274);
        const d = (0.2 + rnd(fx, i, seed, 275)) * (p - 0.56) * 420;
        const x = Math.round(w * 0.44 + Math.cos(ang) * d);
        const y = Math.round(h * 0.62 + Math.sin(ang) * d * 0.8 + (p - 0.56) * (p - 0.56) * 300);
        f.put(x, y, pi('blood', 5 + (i & 1)));
        f.put(x, y + 1, pi('blood', 4));
        if (i % 4 === 0) f.put(x + 1, y, pi('blood', 6));
      }
    }
  }
  // the hero's own arm, thrown up
  const arm = phantomArm(Math.round(h * 0.6), pose3(p));
  blitRoles(fx, arm, Math.round(w * 0.12) - jx, h - arm.h + 20 - Math.round(clamp01(p / 0.3) * 14), PHANTOM_ROLES, { amount: Math.min(1, 1.1 * a) });
  void LUM;
  void COLD;
}
const pose3 = (p: number): number => (p < 0.4 ? 0 : p < 0.6 ? 1 : 2);

const STINGERS: Record<MindStingerId, (fx: Fx, p: number, seed: number) => void> = {
  resolve_test: resolveTest,
  affliction_onset: afflictionOnset,
  virtue_onset: virtueOnset,
  heart_attack: heartAttack,
  deaths_door: deathsDoorSlam,
  horror,
  whisper,
  flashback,
};

export function stingerFx(fx: Fx, st: MindStinger): void {
  const p = stingerPhase(st, fx.tMs);
  if (p < 0 || !fx.on(`stinger_${st.id}`)) return;
  STINGERS[st.id](fx, p, st.seed ?? 0);
}
