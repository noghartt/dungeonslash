// choir_of_teeth (boss, two ranks wide, ~195 px with the conductor): a hill of jawbones that sings. The wall of jaws
// (`mass`) is its hide; the great maw (`maw`) opens in its face; a knot of thin-necked soprano mouths (`head`) rises
// from its brow and a row of bass mouths (`extraHead`) drones along its flank; a toothed tongue (`tentacle`,
// severable) lolls from the maw; and on its summit the conductor (`core`), a vested half-skeleton, beats time
// with a rib. Every mouth keeps the beat: louder in the second verse ('chorus'), and in the 'crescendo' the
// conductor splits down the middle and keeps time with both halves while every jaw in the wall unhinges.
//
// Sim parts: core -> conductor (vital; nothing comes off), maw / head / extraHead / mass -> drawn destroyed once
// lost (no bone), tentacle -> bone `tn0` (severable, gib).

import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { INK } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { ease, skeleton, stepTime, type BoneDef, type BoneXf, type Part, type Pose, type RigContext, type RigDef } from '../../pixel/rig';
import { parseSprite } from '../../pixel/sprite';
import { B, BL, F, V, along, fleshStumpOf, local, lostPart, miniSkull, num, pt, rd, str } from './kit/draw';
import { hitFlash, poseClip } from './kit/clip';
import type { Anim, AnimContext, CreatureModel } from './kit/model';

const UP = Math.PI;
const FWD = Math.PI / 2;
const MOUND = 100;
const TN = 6;
const TLEN = 17;
const SOP: readonly (readonly [number, number])[] = [[20, -126], [38, -108], [4, -137]];

const bones: BoneDef[] = [
  { name: 'mound', offset: [0, 0], len: MOUND, angle: UP },
  { name: 'mawUp', parent: 'mound', offset: [30, -74], len: 50, angle: FWD - 0.12 },
  { name: 'mawLow', parent: 'mound', offset: [30, -42], len: 48, angle: FWD - 0.06 },
  { name: 'tn0', parent: 'mound', offset: [40, -52], len: TLEN, angle: FWD },
  { name: 'cTorso', parent: 'mound', offset: [-24, -132], len: 30, angle: UP },
  { name: 'cHead', parent: 'cTorso', offset: [0, -30], len: 14, angle: UP },
  { name: 'cArmF', parent: 'cTorso', offset: [3, -26], len: 18, angle: 0 },
  { name: 'cForeF', parent: 'cArmF', offset: [0, 18], len: 18, angle: 0 },
  { name: 'baton', parent: 'cForeF', offset: [0, 18], len: 24, angle: FWD },
  { name: 'cTorso2', parent: 'mound', offset: [-24, -132], len: 30, angle: UP },
  { name: 'cHead2', parent: 'cTorso2', offset: [0, -30], len: 14, angle: UP },
  { name: 'cArmB', parent: 'cTorso2', offset: [-3, -26], len: 18, angle: 0 },
  { name: 'cForeB', parent: 'cArmB', offset: [0, 18], len: 17, angle: 0 },
];
for (let i = 1; i < TN; i++) bones.push({ name: `tn${i}`, parent: `tn${i - 1}`, offset: [TLEN, 0], len: TLEN, angle: FWD });
SOP.forEach(([x, y], i) => {
  bones.push({ name: `s${i}a`, parent: 'mound', offset: [x, y], len: 22, angle: UP - 0.45 });
  bones.push({ name: `s${i}b`, parent: `s${i}a`, offset: [Math.sin(UP - 0.45) * 22, Math.cos(UP - 0.45) * 22], len: 17, angle: UP - 0.75 });
});
const SKEL = skeleton(bones);

const formOf = (c: RigContext): string => str(c, 'form');
const loud = (c: RigContext): number => (formOf(c) === 'crescendo' ? 0.85 : formOf(c) === 'chorus' ? 0.6 : 0.35);
const dead = (c: RigContext): boolean => str(c, 'anim') === 'dead';

/** How wide a mouth is open right now (0..1): the choir's loudness, the beat, and whatever the animation says. */
function sing(c: RigContext, i: number): number {
  const forced = c.state.sing;
  if (typeof forced === 'number') return forced;
  if (dead(c)) return 0.2;
  const t = stepTime(c.t, 8);
  const beat = Math.sin(t / 255 + i * 1.9);
  return Math.max(0.05, Math.min(1, loud(c) + beat * 0.3));
}

// ---- the wall of jaws ----------------------------------------------------------------------------------------------

/** The hill's outline in the mound's rest space (x forward, y up negative). */
const HILL: readonly (readonly [number, number])[] = [
  [-82, 0], [-86, -28], [-78, -62], [-64, -96], [-44, -122], [-22, -136], [4, -140], [26, -132], [44, -114], [56, -92],
  [50, -80], [34, -76], [30, -58], [34, -40], [56, -34], [70, -20], [74, 0],
];

/**
 * One texel of the wall: mandibles of several sizes in ragged courses (teeth up, the gaps between them black or
 * wet), bands of raw gum where the courses do not meet, here and there a socket. Not shingles: every course has
 * its own height, pitch and stagger.
 */
function jawTexel(lx: number, ly: number, s: number, open: boolean, flayed: boolean): number {
  const lit = s > 0.45 ? 1 : s > -0.05 ? 0 : s > -0.5 ? -1 : -2;
  const bone = (i: number) => B[Math.max(0, Math.min(7, i + lit))]!;
  const gum = (i: number) => (lit >= 0 ? [BL[2]!, BL[3]!, BL[4]!][i]! : [BL[1]!, BL[2]!, BL[3]!][i]!);
  // courses of uneven height: walk up from the floor until this y is inside one
  let y0 = 0;
  let row = 0;
  let rowH = 9;
  const yy = -ly;
  for (; row < 40; row++) {
    rowH = 7 + (hash3(row, 5, 1) % 5);
    if (yy < y0 + rowH) break;
    y0 += rowH;
  }
  // the course sags and climbs a little along its length
  const sag = Math.round(Math.sin((lx + row * 13) / 17) * 1.5);
  const v = Math.round(yy - y0) + sag; // 0 at the bottom of the course
  const tileW = 11 + (hash3(row, 9, 2) % 8);
  const ox = hash3(row, 3, 1) % tileW;
  const tile = Math.floor((lx + ox + 600) / tileW);
  const u = ((Math.round(lx + ox + 600) % tileW) + tileW) % tileW;
  const k = hash3(tile, row, 7) % 13;
  if (flayed) {
    // the plates are torn off: wet muscle in broad bands, the bed each jaw sat in showing as a darker scar, and
    // one jaw in six still hanging on
    if (k % 6 !== 0) {
      const band = Math.sin(lx / 9 + yy / 6 + row);
      if (v <= 0 || v >= rowH - 1) return V[1]!;
      if (u === 0) return V[1]!;
      if (k === 3 && v > 1 && v < rowH - 2 && u > 2 && u < tileW - 2) return BL[2]!;
      return band > 0.35 ? V[Math.max(1, 3 + Math.min(0, lit))]! : V[Math.max(1, 2 + Math.min(0, lit))]!;
    }
  }
  // a band of bare gum between two courses that do not meet
  if (v <= 0 || v >= rowH) return hash3(row, 11, 3) % 3 === 0 ? gum(1) : V[0]!;
  if (hash3(row, 13, 4) % 4 === 0 && v === rowH - 1) return gum(2);
  // one place in thirteen is a socket instead of a jaw
  if (k === 0) {
    const du = u - tileW / 2;
    const dv = v - rowH / 2;
    return du * du * 0.5 + dv * dv < 8 ? (du * du * 0.5 + dv * dv < 3.5 ? INK : bone(2)) : bone(3);
  }
  const span = u >= 1 && u <= tileW - 2;
  const top = rowH - 1;
  if (!span) return V[0]!;
  if (open && k % 3 !== 1) {
    // unhinged: upper teeth, a black gape with the note glowing in it, the lower jaw hanging below
    if (v >= top - 1) return u % 2 ? bone(6) : V[0]!;
    if (v === top - 2) return bone(5);
    if (v === 1) return bone(4);
    if (v === 2) return u % 3 === 0 ? bone(6) : INK;
    return Math.abs(u - tileW / 2) < tileW / 4 && v === Math.round(top / 2) ? V[lit >= 0 ? 4 : 2]! : INK;
  }
  if (v >= top - 1) return u % 2 ? bone(6) : v === top ? V[0]! : bone(2); // teeth
  if (v === top - 2) return bone(5); // the alveolar ridge
  // the body of the mandible: thick in the middle of the tile, tapering to the hinges
  const taper = Math.abs(u - tileW / 2) / (tileW / 2);
  if (v >= top - 4 + Math.round(taper * 1.5)) return bone(v === top - 3 ? 4 : 3);
  if (v >= 2 && taper < 0.5) return bone(2);
  return (Math.round(lx) + Math.round(ly)) % 5 === 0 ? V[1]! : V[0]!;
}

/** The hill's hide is costly to texture and mostly still: rendered once per (lean, sag, form, damage, light side). */
const moundCache = new Map<string, { buf: PixelBuffer; cx: number; cy: number }>();

function moundBuffer(b: BoneXf, flayed: boolean, open: boolean, lightX: number, w: number, h: number): { buf: PixelBuffer; cx: number; cy: number } {
  const k = b.len / MOUND;
  const key = `${Math.round(b.delta * 200)}|${Math.round(k * 200)}|${flayed}|${open}|${lightX < 0}|${w}x${h}`;
  const hit = moundCache.get(key);
  if (hit) return hit;
  const cx = Math.round(w * 0.42);
  const cy = h - 12;
  // the same bone, moved to a fixed place in a scratch buffer
  const at: BoneXf = { ...b, x0: cx, y0: cy, x1: cx + (b.x1 - b.x0), y1: cy + (b.y1 - b.y0) };
  const wide = 1 + (1 - k) * 0.45;
  const P = (x: number, y: number): [number, number] => pt(at, x * wide, y * k);
  const g = new PixelBuffer(w, h);
  g.fillPolygon(HILL.map(([x, y]) => P(x, y)), (x, y) => {
    const [px, py] = local(at, x, y);
    const lx = px / wide;
    const ly = py / k;
    // lit from the upper front-left of the screen: the brow and the lit flank
    const s = (lightX < 0 ? -lx : lx) / 90 + (-ly - 70) / 90 + 0.1;
    return jawTexel(lx, ly, s, open, flayed);
  });
  // teeth standing out of the silhouette all the way round
  for (let i = 0; i + 1 < HILL.length; i++) {
    const [ax, ay] = HILL[i]!;
    const [bx, by] = HILL[i + 1]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (ay === 0 && by === 0) continue;
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    for (let d = 3; d < len - 2; d += 6) {
      const th = 2 + (hash3(i, Math.round(d), 5) % 3);
      const p0 = P(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len);
      const p1 = P(ax + ((bx - ax) * d) / len - nx * th, ay + ((by - ay) * d) / len - ny * th);
      g.line(...rd(p0), ...rd(p1), th > 3 ? B[6]! : B[5]!);
    }
  }
  // a few whole skulls caught in the wall
  if (!flayed) {
    for (const [x, y, sz, sh] of [[-52, -52, 11, -1], [-10, -112, 10, 0], [-66, -22, 9, -2], [12, -18, 9, -1]] as const) {
      const [sx, sy] = rd(P(x, y));
      miniSkull(g, sx, sy, sz, sh, 0, lightX);
    }
  }
  if (moundCache.size >= 24) moundCache.delete(moundCache.keys().next().value!);
  const made = { buf: g, cx, cy };
  moundCache.set(key, made);
  return made;
}

function drawMound(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.mound!;
  const k = b.len / MOUND;
  const wide = 1 + (1 - k) * 0.45;
  const P = (x: number, y: number): [number, number] => pt(b, x * wide, y * k);
  const flayed = lostPart(ctx, 'mass');
  const open = formOf(ctx) === 'crescendo' || num(ctx, 'unhinge') > 0.5;
  const hide = moundBuffer(b, flayed, open, ctx.light[0], g.w, g.h);
  g.blit(hide.buf, Math.round(b.x0) - hide.cx, Math.round(b.y0) - hide.cy);
  // a skirt of small jaws it walks on
  const t = Math.floor(stepTime(ctx.t, 8) / 125);
  const moving = ['walk', 'advance', 'retreat'].includes(str(ctx, 'anim'));
  for (let i = 0; i < 12; i++) {
    const [fx, fy] = rd(P(-76 + i * 13, 0));
    const up = moving ? (t + i) % 2 : (t + i * 5) % 13 === 0 ? 1 : 0;
    g.hline(fx - 3, fx + 3, fy - 1 - up, B[4]!);
    g.plot(fx - 3, fy - up, B[6]!);
    g.plot(fx - 1, fy - up, B[6]!);
    g.plot(fx + 1, fy - up, B[6]!);
    g.plot(fx + 3, fy - up, B[5]!);
  }
}

/** The bass mouths: three wide wet mouths along the flank, droning. */
function drawBass(g: PixelBuffer, ctx: RigContext): void {
  const b = ctx.xf.mound!;
  const k = b.len / MOUND;
  const lost = lostPart(ctx, 'extraHead');
  [[-44, -84, 24], [-56, -40, 28], [-22, -52, 22]].forEach(([x, y, w], i) => {
    const [cx, cy] = rd(pt(b, x! * (1 + (1 - k) * 0.45), y! * k));
    const o = lost ? 0.5 : sing(ctx, i + 3);
    const h = Math.max(2, Math.round(3 + o * 9));
    const hw = Math.round(w! / 2);
    // lips of gum
    g.fillEllipse(cx - hw - 2, cy - Math.round(h / 2) - 3, w! + 4, h + 6, (px, py) => (py < cy - h / 2 ? BL[4]! : py > cy + h / 2 ? BL[2]! : BL[3]!));
    g.fillEllipse(cx - hw, cy - Math.round(h / 2), w!, h, (px, py) => (o > 0.5 && Math.abs(px - cx) < hw * 0.5 && Math.abs(py - cy) < h * 0.3 ? V[4]! : V[0]!));
    if (lost) {
      // staved in: stumps of teeth, the lip torn, dark ichor running
      for (let u = -hw + 2; u < hw - 1; u += 5) g.plot(cx + u, cy - Math.round(h / 2), B[4]!);
      g.line(cx - hw + 3, cy + Math.round(h / 2), cx - hw + 5, cy + Math.round(h / 2) + 9, V[2]!);
      g.line(cx + 2, cy + Math.round(h / 2), cx + 3, cy + Math.round(h / 2) + 6, V[3]!);
      g.line(cx - 4, cy - 2, cx + 5, cy + 2, BL[1]!);
      return;
    }
    // teeth, top and bottom
    for (let u = -hw + 2; u < hw - 1; u += 3) {
      const edge = Math.sqrt(Math.max(0, 1 - (u / hw) ** 2));
      const top = cy - Math.round((h / 2) * edge);
      const bot = cy + Math.round((h / 2) * edge) - 1;
      g.vline(cx + u, top, top + (h > 5 ? 2 : 1), B[7]!);
      g.vline(cx + u + 1, bot - (h > 5 ? 1 : 0), bot, B[6]!);
    }
    // the tongue lying in it
    if (o > 0.35) g.hline(cx - 4, cx + 4, cy + Math.round(h / 2) - 2, BL[5]!);
  });
}

/** One jaw of the great maw, in its bone's rest space: `sign` +1 the upper (fangs hang), -1 the lower. */
function mawJaw(g: PixelBuffer, b: BoneXf, sign: 1 | -1, broken: boolean, light: readonly [number, number]): void {
  const L = broken ? b.len * 0.55 : b.len;
  const T = 13;
  // a wedge of fused mandible: thick at the hinge, the bite edge straight
  const P = (d: number, side: number) => along(b, d, side * sign);
  const pts = [P(-6, -3), P(L, -3), P(L + 3, 2), P(L - 4, T * 0.6), P(L * 0.5, T), P(-8, T + 3)];
  g.fillPolygon(pts, (x, y) => {
    const ux = (b.x1 - b.x0) / b.len;
    const uy = (b.y1 - b.y0) / b.len;
    const d = (x - b.x0) * ux + (y - b.y0) * uy;
    const side = ((x - b.x0) * uy - (y - b.y0) * ux) * sign;
    const s = (sign > 0 ? side / T : 0.6 - side / T) + (light[1] < 0 ? 0 : 0);
    // courses of smaller jaws in the big one
    const tooth = Math.round(d) % 6 < 3 && Math.round(side) % 5 === 2;
    const base = s > 0.7 ? 6 : s > 0.3 ? 5 : s > -0.1 ? 4 : 3;
    if (tooth) return B[Math.min(7, base + 1)]!;
    if (Math.round(side) % 5 === 0) return B[Math.max(1, base - 2)]!;
    return B[base]!;
  });
  // gum, then fangs along the bite edge: long at the front
  g.line(...rd(P(0, -3)), ...rd(P(L, -3)), BL[3]!);
  g.line(...rd(P(0, -4)), ...rd(P(L, -4)), BL[2]!);
  for (let d = 5, i = 0; d < L; d += 6, i++) {
    const h = 6 + (hash3(i, sign + 2, 3) % 5) + (d > b.len - 14 ? 4 : 0);
    if (broken && i % 2) continue;
    const a = rd(P(d, -4));
    const z = rd(P(d + 1, -4 - h));
    g.line(a[0], a[1], z[0], z[1], B[6]!);
    const a2 = rd(P(d + 1, -4));
    const z2 = rd(P(d + 2, -4 - h + 2));
    g.line(a2[0], a2[1], z2[0], z2[1], B[4]!);
    const a3 = rd(P(d - 1, -4));
    const z3 = rd(P(d, -4 - h + 3));
    g.line(a3[0], a3[1], z3[0], z3[1], B[7]!);
  }
  if (broken) {
    const [x, y] = rd(P(L, 2));
    g.line(x, y, x + 3, y - 2, B[6]!);
    g.line(x, y + 2, x + 4, y + 3, B[5]!);
    g.plot(x + 1, y + 1, V[3]!);
    g.vline(x, y + 3, y + 8, V[2]!);
  }
}

function drawThroat(g: PixelBuffer, ctx: RigContext): void {
  const up = ctx.xf.mawUp!;
  const low = ctx.xf.mawLow!;
  const lost = lostPart(ctx, 'maw');
  // broken jaws are shorter: the dark behind them ends where they do
  const k = lost ? 0.5 : 1;
  const ux = up.x0 + (up.x1 - up.x0) * k;
  const uy = up.y0 + (up.y1 - up.y0) * k;
  const lx = low.x0 + (low.x1 - low.x0) * k;
  const ly = low.y0 + (low.y1 - low.y0) * k;
  const pts: [number, number][] = [[up.x0 - 8, up.y0 - 2], [ux, uy + 2], [lx, ly - 2], [low.x0 - 8, low.y0 + 2]];
  const cx = (up.x0 + low.x0) / 2;
  const cy = (up.y0 + low.y0) / 2;
  const gape = Math.hypot(up.x1 - low.x1, up.y1 - low.y1);
  g.fillPolygon(pts, (x, y) => {
    const d = Math.hypot(x - cx, (y - cy) * 1.4);
    // the note it holds: a violet glow far down, brighter the wider it gapes
    if (!lost && !dead(ctx) && gape > 22 && d < 7) return V[6]!;
    if (!lost && !dead(ctx) && gape > 14 && d < 12) return V[4]!;
    if (d < 20) return V[2]!;
    return (x + y) % 3 === 0 ? V[1]! : V[0]!;
  });
  // strings of spit between the jaws
  if (gape > 16 && !lost) {
    for (const k of [0.5, 0.72]) {
      const x = Math.round(up.x0 + (up.x1 - up.x0) * k);
      const y0 = Math.round(up.y0 + (up.y1 - up.y0) * k + 4);
      const y1 = Math.round(low.y0 + (low.y1 - low.y0) * k - 4);
      for (let y = y0; y < y1; y += 2) g.plot(x, y, V[4]!);
    }
  }
}

function tongueSeg(i: number): NonNullable<Part['draw']> {
  return (g, b, c) => {
    const k = b.len / TLEN;
    const r0 = Math.max(1.4, (6.2 - i * 0.8) / Math.sqrt(k));
    const r1 = Math.max(1.2, (6.2 - (i + 1) * 0.8) / Math.sqrt(k));
    g.capsule(b.x0, b.y0, b.x1, b.y1, r0, r1, (s) => (s > 0.5 ? BL[6]! : s > 0 ? BL[5]! : s > -0.5 ? BL[4]! : BL[2]!), c.light);
    // teeth growing out of the tongue itself, both edges
    for (const d of [0.25, 0.7]) {
      for (const side of [1, -1]) {
        const a = rd(along(b, b.len * d, side * (r0 - 0.5)));
        const z = rd(along(b, b.len * d + 1, side * (r0 + 2.5)));
        g.line(a[0], a[1], z[0], z[1], side > 0 ? B[7]! : B[5]!);
      }
    }
    if (i === TN - 1) {
      // the tip: a little mouth of its own
      const tip = rd(along(b, b.len + 2, 0));
      g.fillCircle(tip[0], tip[1], 3, BL[4]!);
      g.plot(tip[0] + 1, tip[1], V[0]!);
      g.plot(tip[0] + 2, tip[1] - 1, B[7]!);
      g.plot(tip[0] + 2, tip[1] + 1, B[7]!);
    }
  };
}

// A soprano: a small skull-face that is nearly all mouth, facing right. Three states of the mouth.
const FACE_ROWS = [
  `
  ..bBBBBb...
  .bBBBBBBb..
  bBBBxxBxxb.
  bBBBxxBxxb.
  bBBBBBnBBb.
  .bBtttttb..
  .bBtTTTtb..
  ..bbtttb...
  `,
  `
  ..bBBBBb...
  .bBBBBBBb..
  bBBBxxBxxb.
  bBBBxxBxxb.
  bBBBBBnBBb.
  .bBtttttb..
  .bBtGGGtb..
  .bBtGGGtb..
  ..bbtttb...
  `,
  `
  ..bBBBBb...
  .bBBBBBBb..
  bBBBxxBxxb.
  bBBBxxBxxb.
  bBBBBBnBBb.
  .bBtttttb..
  .bBtGGGGt..
  .bBtGgGGt..
  .bBtGGGGt..
  .bBtGGGt...
  ..bbtttb...
  `,
];
const FACES = FACE_ROWS.map((rows) => parseSprite(rows, { B: B[6]!, b: B[4]!, x: INK, n: B[2]!, t: B[7]!, T: V[0]!, G: V[1]!, g: V[5]! }));

function soprano(i: number): NonNullable<Part['draw']> {
  return (g, _b, c) => {
    const a = c.xf[`s${i}a`]!;
    const b = c.xf[`s${i}b`]!;
    const lost = lostPart(c, 'head');
    const neck = (s: number): number => (s > 0.4 ? F[3]! : s > -0.3 ? F[2]! : V[2]!);
    g.capsule(a.x0, a.y0 + 3, a.x1, a.y1, 3.6, 2.6, (s, t) => (Math.floor(t * 22) % 4 === 0 ? V[2]! : neck(s)), c.light);
    if (lost) {
      // cut short: a stump that still tries the note
      const x = Math.round(a.x1);
      const y = Math.round(a.y1);
      g.fillRect(x - 3, y - 2, 6, 4, V[2]!);
      g.fillRect(x - 2, y - 2, 4, 2, V[4]!);
      g.plot(x, y - 3, B[6]!);
      g.vline(x - 1, y + 2, y + 5 + (Math.floor(stepTime(c.t, 8) / 250) % 3), V[3]!);
      return;
    }
    g.capsule(b.x0, b.y0, b.x1, b.y1, 2.6, 2.2, (s, t) => (Math.floor(t * 17) % 4 === 0 ? V[2]! : neck(s)), c.light);
    const o = sing(c, i);
    const face = FACES[o > 0.66 ? 2 : o > 0.33 ? 1 : 0]!;
    // the head hangs from the end of the neck, tilted with it
    g.blitRotated(face, 3, 1, b.x1, b.y1, -(b.delta + 0.45));
  };
}

// The conductor's skull, facing right: long, crowned with a comb of teeth, the mouth sewn. Split in the crescendo.
const C_SKULL = parseSprite(
  `
  ..t.t.t.t.t...
  ..tttttttttt..
  ..wBBBBBBBbb..
  .wBBBBBBBBBbb.
  wBBBBBcBBBBbbb
  BBBBBBBcBbxxxm
  BBBBBBBBbxxvxm
  bBBBBBbbbbxxbm
  bbBBbbbbbbbnbm
  mbbbbbmbbbnnb.
  .mbbbmmbsSsSs.
  ..mmm..sSsSs..
  `,
  { w: B[7]!, B: B[6]!, b: B[5]!, m: B[3]!, c: B[3]!, x: INK, v: V[6]!, n: B[1]!, t: B[7]!, s: B[6]!, S: BL[3]! },
);

function conductorBody(g: PixelBuffer, b: BoneXf, ctx: RigContext, half: 0 | 1 | 2): void {
  // half 0 = whole, 1 = the near (front) half, 2 = the far half
  const P = (x: number, y: number) => pt(b, x, y);
  const x0 = half === 1 ? 0 : -7;
  const x1 = half === 2 ? 0 : 7;
  // vestment: a cope of violet rags from the shoulders down into the wall
  const pts: [number, number][] = [P(x0, -28), P(x1, -28), P(x1 + (half === 2 ? 0 : 3), -12), P(x1 + (half === 2 ? 0 : 5), 6), P(x0 - (half === 1 ? 0 : 6), 8), P(x0 - (half === 1 ? 0 : 2), -12)];
  g.fillPolygon(pts, (x, y) => {
    const [lx, ly] = local(b, x, y);
    if (ly > 0 && hash3(Math.round(lx), 1, 3) % 3 === 0) return 0;
    const fold = ((Math.round(lx) + 20) % 4 + 4) % 4;
    return fold === 0 ? V[1]! : fold === 2 && ly < -4 ? V[4]! : (half === 2 ? V[2]! : V[3]!);
  });
  // ribs showing where the cope hangs open, a stole of teeth
  for (let y = -24; y < -8; y += 4) {
    if (half !== 2) g.line(...rd(P(1, y)), ...rd(P(5, y + 1)), B[5]!);
    if (half !== 1) g.line(...rd(P(-5, y + 1)), ...rd(P(-1, y)), B[3]!);
  }
  if (half !== 2) for (let y = -26; y < 2; y += 3) g.plot(...rd(P(6, y)), B[7]!);
  if (half) {
    // the cut face of the split: wet, lit from inside
    const sx = 0;
    for (let y = -28; y < 6; y += 1) g.plot(...rd(P(sx + (half === 1 ? 0 : -1), y)), y % 3 === 0 ? V[6]! : V[4]!);
  }
}

const cArm = (shift: number, r: number): NonNullable<Part['draw']> => (g, b, c) => {
  g.capsule(b.x0, b.y0, b.x1, b.y1, r, r * 0.8, (s) => B[Math.max(1, Math.min(7, (s > 0.4 ? 6 : s > -0.3 ? 5 : 3) + shift))]!, c.light);
  const [x, y] = rd([b.x1, b.y1]);
  g.fillRect(x - 1, y - 1, 3, 3, B[Math.max(1, 5 + shift)]!);
};

function cHand(shift: number): NonNullable<Part['draw']> {
  return (g, b) => {
    for (const side of [2.5, 0.8, -0.9, -2.5]) {
      const a = rd(along(b, b.len, side * 0.4));
      const z = rd(along(b, b.len + 8, side));
      g.line(a[0], a[1], z[0], z[1], B[Math.max(1, 5 + shift)]!);
      g.plot(z[0], z[1], B[Math.max(1, 7 + shift)]!);
    }
  };
}

const split = (c: RigContext): boolean => formOf(c) === 'crescendo';

const parts: Part[] = [
  { id: 'cArmB', bone: 'cArmB', z: 3, draw: cArm(-1, 2) },
  { id: 'cForeB', bone: 'cForeB', z: 4, draw: cArm(-1, 1.7) },
  { id: 'cHandB', bone: 'cForeB', z: 4.5, draw: cHand(-1) },
  { id: 'cBody2', bone: 'cTorso2', z: 5, visible: split, draw: (g, b, c) => conductorBody(g, b, c, 2) },
  { id: 'cSkull2', bone: 'cHead2', z: 5.5, visible: split, draw: (g, b) => g.blitRotated(C_SKULL.crop(0, 0, 7, 12), 4, 11, b.x0, b.y0, -b.delta) },
  ...SOP.map((_, i): Part => ({ id: `sop${i}`, bone: `s${i}a`, z: i === 1 ? 26 : 6 + i, draw: soprano(i) })),
  { id: 'mound', bone: 'mound', z: 10, draw: (g, _b, c) => drawMound(g, c) },
  { id: 'bass', bone: 'mound', z: 11, draw: (g, _b, c) => drawBass(g, c) },
  { id: 'cBody', bone: 'cTorso', z: 12, draw: (g, b, c) => conductorBody(g, b, c, split(c) ? 1 : 0) },
  {
    id: 'cSkull', bone: 'cHead', z: 13,
    draw: (g, b, c) => {
      if (split(c)) g.blitRotated(C_SKULL.crop(7, 0, 7, 12), -3, 11, b.x0, b.y0, -b.delta);
      else g.blitRotated(C_SKULL, 4, 11, b.x0, b.y0, -b.delta);
    },
  },
  { id: 'throat', bone: 'mound', z: 14, draw: (g, _b, c) => drawThroat(g, c) },
  ...Array.from({ length: TN }, (_, i): Part => ({ id: `tn${i}`, bone: `tn${i}`, z: 16 + i * 0.01, draw: tongueSeg(i) })),
  { id: 'mawLow', bone: 'mawLow', z: 18, draw: (g, b, c) => mawJaw(g, b, -1, lostPart(c, 'maw'), c.light) },
  { id: 'mawUp', bone: 'mawUp', z: 19, draw: (g, b, c) => mawJaw(g, b, 1, lostPart(c, 'maw'), c.light) },
  { id: 'cArmF', bone: 'cArmF', z: 30, draw: cArm(0, 2.2) },
  { id: 'cForeF', bone: 'cForeF', z: 31, draw: cArm(0, 1.9) },
  {
    // the baton: a rib, its tip alight while the choir is in voice
    id: 'baton', bone: 'baton', z: 32,
    draw: (g, b, c) => {
      g.line(...rd([b.x0, b.y0]), ...rd([b.x1, b.y1]), B[6]!);
      g.line(Math.round(b.x0), Math.round(b.y0) + 1, Math.round((b.x0 + b.x1) / 2), Math.round((b.y0 + b.y1) / 2) + 1, B[4]!);
      if (!dead(c)) {
        const [x, y] = rd([b.x1, b.y1]);
        g.plot(x, y, V[6]!);
        if (loud(c) > 0.5 || num(c, 'sing', 0) > 0.8) {
          g.plot(x + 1, y, V[5]!);
          g.plot(x, y - 1, V[5]!);
          g.plot(x - 1, y, V[5]!);
          g.plot(x, y + 1, V[5]!);
        }
      }
    },
  },
];

const RIG: RigDef = { skeleton: SKEL, parts, stumps: { '*': fleshStumpOf(3, V, 4) }, stumpZ: 17 };

// ---- poses -------------------------------------------------------------------------------------------------------

interface CH {
  /** the whole hill leaning toward the hero (+) */
  lean?: number;
  /** height of the hill (1 = full; it sags when it dies) */
  squash?: number;
  /** upper / lower jaw of the great maw, radians open */
  maw?: readonly [number, number];
  /** soprano necks: sway of the three (each: [lower, upper]) */
  sop?: readonly (readonly [number, number])[];
  /** the conductor: torso lean, head, near arm [upper, fore, baton], far arm [upper, fore]; `part` opens the split */
  torso?: number;
  head?: number;
  armF?: readonly [number, number, number];
  armB?: readonly [number, number];
  part?: number;
  /** tongue joints and reach */
  tongue?: readonly number[];
  reach?: number;
  root?: readonly [number, number];
}

const T_REST = [-0.5, -0.5, 0.1, 0.5, 0.6, 0.4];
const T_LIMP = [-0.9, -0.5, 0.4, 0.7, 0.3, 0.0];
const SOP_REST: readonly (readonly [number, number])[] = [[0, 0], [0.1, 0.1], [-0.1, 0]];
const ARM_F: readonly [number, number, number] = [1.2, 1.1, 0.2];
const ARM_B: readonly [number, number] = [0.9, 1.3];

function ch(p: CH = {}): Pose {
  const angles: Record<string, number> = {
    mound: p.lean ?? 0,
    mawUp: p.maw?.[0] ?? 0.22,
    mawLow: -(p.maw?.[1] ?? 0.2),
    cTorso: (p.torso ?? 0.1) + (p.part ?? 0),
    cTorso2: (p.torso ?? 0.1) - (p.part ?? 0),
    cHead: p.head ?? 0.1,
    cHead2: p.head ?? 0.1,
    cArmF: (p.armF ?? ARM_F)[0],
    cForeF: (p.armF ?? ARM_F)[1],
    baton: (p.armF ?? ARM_F)[2],
    cArmB: (p.armB ?? ARM_B)[0],
    cForeB: (p.armB ?? ARM_B)[1],
  };
  const stretch: Record<string, number> = { mound: p.squash ?? 1 };
  const tongue = p.tongue ?? T_REST;
  for (let i = 0; i < TN; i++) {
    angles[`tn${i}`] = tongue[i] ?? 0;
    stretch[`tn${i}`] = p.reach ?? 1;
  }
  (p.sop ?? SOP_REST).forEach(([a, b], i) => {
    angles[`s${i}a`] = a;
    angles[`s${i}b`] = b;
  });
  return { root: p.root ?? [0, 0], angles, stretch };
}

/** Four-in-a-bar: where the baton arm is on each beat (down, in, out, up). */
const BEATS: readonly (readonly [number, number, number])[] = [[0.9, 0.9, -0.2], [1.3, 1.5, 0.3], [1.9, 0.8, 0.5], [2.3, 1.6, 0.9]];

/** What never stops: the conductor beating time, the sopranos swaying, the hill breathing, the tongue tasting. */
function alive(p: Pose, s: AnimContext, amount = 1): Pose {
  const t = stepTime(s.clock, 8);
  const tempo = s.form === 'crescendo' ? 300 : s.form === 'chorus' ? 380 : 480;
  const beat = BEATS[Math.floor(t / tempo) % 4]!;
  const part = s.form === 'crescendo' ? 0.34 : 0;
  const angles: Record<string, number> = { ...(p.angles ?? {}) };
  const w = (period: number, a: number, ph = 0) => a * amount * Math.sin((t / period) * Math.PI * 2 + ph);
  if (amount >= 1) {
    angles.cArmF = beat[0];
    angles.cForeF = beat[1];
    angles.baton = beat[2];
    // the far hand shapes the sound: palm up, rising and falling
    angles.cArmB = 0.9 + w(tempo * 4, 0.35);
    angles.cForeB = 1.3 + w(tempo * 4, 0.3, 1);
  }
  angles.cTorso = (angles.cTorso ?? 0) + part + w(tempo * 2, 0.04);
  angles.cTorso2 = (angles.cTorso2 ?? 0) - part + w(tempo * 2, 0.04);
  angles.cHead = (angles.cHead ?? 0) + w(tempo * 2, 0.08, 1);
  angles.cHead2 = (angles.cHead2 ?? 0) - w(tempo * 2, 0.08, 1);
  for (let i = 0; i < SOP.length; i++) {
    angles[`s${i}a`] = (angles[`s${i}a`] ?? 0) + w(1900 + i * 300, 0.12, i * 2);
    angles[`s${i}b`] = (angles[`s${i}b`] ?? 0) + w(1300 + i * 200, 0.2, i * 2 + 1);
  }
  angles.mawUp = (angles.mawUp ?? 0) + w(tempo * 4, 0.05);
  for (let i = 2; i < TN; i++) angles[`tn${i}`] = (angles[`tn${i}`] ?? 0) + w(1700, 0.12, i * 0.8);
  const stretch = { ...(p.stretch ?? {}) };
  stretch.mound = (stretch.mound ?? 1) * (1 + (Math.sin((t / 2400) * Math.PI * 2) > 0.3 ? 0.012 * amount : 0));
  return { root: p.root ?? [0, 0], angles, stretch };
}

const K = (at: number, p: CH, e?: (t: number) => number) => ({ at, pose: ch(p), ease: e });
const withLife = (amount: number) => (p: Pose, _t: number, s: AnimContext): Pose => alive(p, s, amount);
const UPBEAT: readonly [number, number, number] = [2.9, 2.9, 0.4];
const BOTH_UP: readonly [number, number] = [2.8, 2.9];
const tremble = (from: number, to: number, life = 0.3) => (p: Pose, t: number, s: AnimContext): Pose => {
  const q = alive(p, s, life);
  return t > from && t < to ? { ...q, root: [(q.root?.[0] ?? 0) + (Math.floor(t / 55) % 2 ? 1 : -1), q.root?.[1] ?? 0] } : q;
};

const DEAD: CH = { lean: 0.06, squash: 0.44, maw: [0.5, 0.75], torso: 1.2, head: 0.6, armF: [0.6, 0.2, -0.6], armB: [0.5, 0.3], sop: [[1.3, 0.9], [1.5, 0.8], [1.1, 1.0]], tongue: T_LIMP, root: [0, 0] };

const ANIMS: Record<string, Anim> = {
  idle: { duration: 1920, loop: true, pose: (_t, s) => alive(ch(), s) },
  walk: {
    duration: 960,
    loop: true,
    marks: { step: 240, step2: 720 },
    pose: (t0, s) => {
      const ph = (stepTime(t0, 10) / 960) * Math.PI * 2;
      return alive(ch({ lean: 0.05 * Math.sin(ph), squash: 1 + 0.02 * Math.sin(ph * 2), root: [Math.round(Math.sin(ph) * 2), 0] }), s);
    },
  },
  // gnashing / swallow: the hill rocks back, falls forward, and the great maw closes three times
  bite: poseClip(
    1250,
    [
      K(0, {}),
      K(0.24, { lean: -0.14, maw: [1.0, 0.85], tongue: [-0.2, -0.9, -1.0, -0.6, 0.2, 0.6], sop: [[-0.3, -0.2], [-0.3, -0.2], [-0.3, -0.2]], root: [-6, 0] }, ease.out),
      K(0.38, { lean: 0.22, maw: [0.0, 0.0], sop: [[0.4, 0.5], [0.4, 0.5], [0.4, 0.5]], root: [18, 0] }, ease.in),
      K(0.46, { lean: 0.16, maw: [0.8, 0.7], root: [16, 0] }, ease.out),
      K(0.54, { lean: 0.24, maw: [0.0, 0.0], root: [19, 0] }, ease.in),
      K(0.62, { lean: 0.16, maw: [0.85, 0.75], root: [16, 0] }, ease.out),
      K(0.7, { lean: 0.26, maw: [0.0, 0.0], root: [20, 0] }, ease.in),
      K(0.8, { lean: 0.16, maw: [0.3, 0.3], root: [14, 0] }, ease.out),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.38, impact2: 0.54, impact3: 0.7 }, layer: withLife(0.3) },
  ),
  // tentacle lash: the toothed tongue draws back into the maw and is thrown, flat, two ranks deep
  claw: poseClip(
    980,
    [
      K(0, {}),
      K(0.26, { lean: -0.08, maw: [0.9, 0.7], tongue: [0.5, -1.4, -1.5, -1.2, -0.6, 0.3], reach: 0.85, root: [-4, 0] }, ease.out),
      K(0.4, { lean: 0.12, maw: [0.8, 0.6], tongue: [0.1, -0.06, -0.03, 0.03, 0.02, 0.05], reach: 1.95, root: [6, 0] }, ease.in),
      K(0.54, { lean: 0.12, maw: [0.8, 0.6], tongue: [0.14, -0.14, 0.06, -0.2, 0.3, -0.5], reach: 1.9, root: [6, 0] }, ease.linear),
      K(0.76, { lean: 0.04, maw: [0.5, 0.4], tongue: [-0.2, -0.5, -0.4, 0.4, 0.7, 0.5], reach: 1.2 }, ease.inOut),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.4 }, layer: withLife(0.3), smear: { bone: `tn${TN - 1}`, from: TLEN * 1.6, to: TLEN * 2, start: 0.4, end: 0.5, colors: [BL[3]!, BL[5]!, B[7]!] } },
  ),
  // dirge / discord / crescendo: the upbeat, every mouth filled, and the note held until the baton comes down
  shriek: poseClip(
    1300,
    [
      K(0, {}),
      K(0.18, { lean: -0.04, squash: 0.97, torso: 0.3, head: 0.3, armF: [0.5, 0.6, -0.2], armB: [0.4, 0.7], maw: [0.1, 0.1] }, ease.out),
      K(0.36, { lean: 0.06, squash: 1.05, torso: -0.2, head: -0.3, armF: UPBEAT, armB: BOTH_UP, maw: [1.15, 0.95], sop: [[-0.4, -0.5], [-0.2, -0.5], [-0.5, -0.4]], tongue: [0.4, 0.3, 0.2, 0.2, 0.3, 0.4], reach: 1.2 }, ease.in),
      K(0.8, { lean: 0.07, squash: 1.06, torso: -0.22, head: -0.32, armF: UPBEAT, armB: BOTH_UP, maw: [1.2, 1.0], sop: [[-0.4, -0.5], [-0.2, -0.5], [-0.5, -0.4]], tongue: [0.4, 0.3, 0.2, 0.2, 0.3, 0.4], reach: 1.2 }, ease.linear),
      K(0.88, { torso: 0.4, head: 0.3, armF: [0.6, 0.3, -0.4], armB: [0.5, 0.4], maw: [0.3, 0.3] }, ease.in),
      K(1, {}, ease.inOut),
    ],
    { marks: { impact: 0.36 }, state: (t) => (t > 460 && t < 1050 ? { sing: 1, unhinge: 1 } : {}), layer: tremble(470, 1040, 0) },
  ),
  hit: poseClip(
    600,
    [K(0, {}), K(0.14, { lean: -0.1, squash: 0.97, maw: [0.0, 0.0], torso: -0.4, head: -0.4, armF: [-0.4, 0.6, 0.6], armB: [-0.5, 0.6], sop: [[-0.5, -0.4], [-0.5, -0.4], [-0.5, -0.4]], root: [-4, 0] }, ease.out), K(0.5, { lean: -0.04, maw: [0.1, 0.1], torso: -0.1, root: [-3, 0] }, ease.out), K(1, {}, ease.inOut)],
    { flash: hitFlash, state: (t) => (t < 300 ? { sing: 0.05 } : {}), layer: withLife(0.2) },
  ),
  stagger: poseClip(
    1250,
    [
      K(0, {}),
      K(0.12, { lean: -0.16, squash: 0.94, maw: [0.9, 1.1], torso: -0.6, head: -0.5, armF: [-0.8, 0.4, 0.8], armB: [-0.9, 0.5], sop: [[-0.6, -0.5], [-0.6, -0.5], [-0.6, -0.5]], tongue: T_LIMP, root: [-6, 0] }, ease.out),
      K(0.4, { lean: 0.1, squash: 0.92, maw: [0.4, 0.9], torso: 0.7, head: 0.6, armF: [0.5, 0.3, -0.5], armB: [0.4, 0.3], sop: [[0.8, 0.7], [0.9, 0.6], [0.7, 0.8]], tongue: T_LIMP, root: [-7, 0] }, ease.inOut),
      K(0.64, { lean: 0.08, squash: 0.93, maw: [0.4, 0.8], torso: 0.75, head: 0.7, armF: [0.5, 0.3, -0.5], armB: [0.4, 0.3], sop: [[0.9, 0.8], [1.0, 0.7], [0.8, 0.9]], tongue: T_LIMP, root: [-6, 0] }, ease.inOut),
      K(1, {}, ease.inOut),
    ],
    { flash: hitFlash, marks: { recover: 0.64 }, state: (t) => (t < 800 ? { sing: 0.15 } : {}) },
  ),
  dodge: poseClip(540, [K(0, {}), K(0.3, { lean: -0.12, squash: 0.96, torso: -0.3, root: [-5, 0] }, ease.out), K(0.6, { lean: -0.1, squash: 0.97, torso: -0.2, root: [-5, 0] }, ease.inOut), K(1, {}, ease.inOut)], { layer: withLife(0.3) }),
  // death: the note breaks; the conductor's arms fall, the sopranos drop one after another, and the hill lets
  // its breath go and settles into a heap of teeth
  death: poseClip(
    1900,
    [
      K(0, {}),
      K(0.1, { lean: -0.1, squash: 1.04, maw: [1.2, 1.0], torso: -0.5, head: -0.6, armF: UPBEAT, armB: BOTH_UP, sop: [[-0.5, -0.5], [-0.4, -0.5], [-0.5, -0.5]], root: [-4, 0] }, ease.out),
      K(0.34, { lean: -0.02, squash: 0.98, maw: [0.9, 1.1], torso: 0.5, head: 0.5, armF: [0.8, 0.3, -0.5], armB: [0.6, 0.3], sop: [[1.2, 0.8], [-0.2, -0.3], [-0.3, -0.3]], tongue: T_LIMP, root: [-4, 0] }, ease.inOut),
      K(0.5, { lean: 0.02, squash: 0.9, maw: [0.7, 1.0], torso: 0.9, head: 0.6, armF: [0.6, 0.2, -0.6], armB: [0.5, 0.3], sop: [[1.3, 0.9], [1.5, 0.8], [-0.2, -0.3]], tongue: T_LIMP, root: [-3, 0] }, ease.inOut),
      K(0.82, { ...DEAD, squash: 0.47 }, ease.in),
      K(0.9, { ...DEAD, squash: 0.42 }, ease.out),
      K(1, DEAD, ease.inOut),
    ],
    { flash: hitFlash, marks: { collapse: 0.82 }, state: (t) => ({ sing: t < 190 ? 1 : Math.max(0.15, 1 - (t - 190) / 700) }) },
  ),
  dead: { duration: 1000, loop: true, pose: () => ch(DEAD), state: () => ({ sing: 0.2 }) },
  // a new verse: the conductor raps for silence (the choir shuts every mouth), then brings them in louder
  transform: poseClip(
    1700,
    [
      K(0, {}),
      K(0.12, { torso: 0.35, head: 0.3, armF: [1.0, 1.3, -0.5], armB: [0.6, 0.6], maw: [0.05, 0.05] }, ease.out),
      K(0.2, { torso: 0.35, head: 0.3, armF: [1.0, 1.0, 0.1], armB: [0.6, 0.6], maw: [0.0, 0.0] }, ease.in),
      K(0.28, { torso: 0.35, head: 0.3, armF: [1.0, 1.3, -0.5], armB: [0.6, 0.6], maw: [0.0, 0.0] }, ease.out),
      K(0.36, { torso: 0.35, head: 0.3, armF: [1.0, 1.0, 0.1], armB: [0.6, 0.6], maw: [0.0, 0.0] }, ease.in),
      K(0.56, { squash: 0.95, torso: 0.2, head: 0.2, armF: [0.6, 0.6, -0.2], armB: [0.5, 0.7], maw: [0.0, 0.0] }, ease.inOut),
      K(0.68, { lean: 0.05, squash: 1.07, torso: -0.24, head: -0.34, armF: UPBEAT, armB: BOTH_UP, maw: [1.25, 1.05], sop: [[-0.4, -0.5], [-0.2, -0.5], [-0.5, -0.4]] }, ease.in),
      K(0.9, { lean: 0.06, squash: 1.07, torso: -0.24, head: -0.34, armF: UPBEAT, armB: BOTH_UP, maw: [1.25, 1.05], sop: [[-0.4, -0.5], [-0.2, -0.5], [-0.5, -0.4]] }, ease.linear),
      K(1, {}, ease.inOut),
    ],
    {
      marks: { impact: 0.68 },
      state: (t) => (t < 950 ? { sing: 0.05 } : t > 1150 ? { sing: 1, unhinge: 1 } : {}),
      flash: (t) => (t > 1160 && t < 1230 ? 0.5 : 0),
      layer: tremble(1160, 1530, 0),
    },
  ),
};
ANIMS.advance = { ...ANIMS.walk!, duration: 960 };
ANIMS.retreat = { ...ANIMS.walk!, pose: (t, s) => ANIMS.walk!.pose(960 - (t % 960), s) };

export const choirOfTeeth: CreatureModel = {
  id: 'choir_of_teeth',
  w: 480,
  h: 264,
  origin: [176, 254],
  anchorBone: { hand: 'tn0', weapon: 'tn0' },
  rig: RIG,
  partBone: { tentacle: 'tn0' },
  parts: ['maw', 'head', 'extraHead', 'tentacle', 'mass'],
  severable: ['tentacle'],
  forms: ['', 'chorus', 'crescendo'],
  anims: ANIMS,
  emissive: [V[6]!, V[5]!],
  blood: 'violet',
  anchors: (xf) => {
    const m = xf.mound!;
    const k = m.len / MOUND;
    const at = (x: number, y: number) => pt(m, x * (1 + (1 - k) * 0.45), y * k);
    return {
      head: [xf.s0b!.x1, xf.s0b!.y1 + 4],
      extraHead: at(-50, -56),
      core: [xf.cTorso!.x0, xf.cTorso!.y0 - 16],
      chest: at(0, -70),
      mass: at(-10, -80),
      maw: [(xf.mawUp!.x1 + xf.mawLow!.x1) / 2, (xf.mawUp!.y1 + xf.mawLow!.y1) / 2],
      mouth: [(xf.mawUp!.x1 + xf.mawLow!.x1) / 2, (xf.mawUp!.y1 + xf.mawLow!.y1) / 2],
      muzzle: [(xf.mawUp!.x1 + xf.mawLow!.x1) / 2 + 4, (xf.mawUp!.y1 + xf.mawLow!.y1) / 2],
      hand: [xf[`tn${TN - 1}`]!.x1, xf[`tn${TN - 1}`]!.y1],
      weapon: [xf[`tn${TN - 1}`]!.x1, xf[`tn${TN - 1}`]!.y1],
      offhand: [xf.baton!.x1, xf.baton!.y1],
      top: [xf.cHead!.x1, xf.cHead!.y1 - 6],
      feet: [m.x0, 0],
    };
  },
  lights: (xf, s) => {
    if (s.anim === 'dead') return [];
    const x = (xf.mawUp!.x0 + xf.mawLow!.x0) / 2 + 6;
    const y = (xf.mawUp!.y0 + xf.mawLow!.y0) / 2;
    // a low glow in the throat: strong enough to stain the fangs, not to repaint the jaw
    return [{ x, y, radius: s.form === 'crescendo' ? 46 : 34, color: LIGHT.eldritch, intensity: s.form === '' ? 0.22 : 0.32, flicker: 0.15, seed: 23 }];
  },
  gibPose: ch({ tongue: [0, 0, 0, 0, 0, 0] }),
  sheetStep: 250,
  slots: 2,
  height: 196,
};
