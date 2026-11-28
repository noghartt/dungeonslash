// The body diagram (GDD §4.1, §11): a Tarkov-style front-view silhouette in the manner of an anatomical
// woodcut. Each part is engraved (hatched shadow side, ink separation) and coloured by its condition:
//   ok         bone parchment          hurt      amber (gold ramp)        critical  red (blood 5–6)
//   mangled    dark meat, a gash of bone and drips
//   severed    a dotted ghost of the limb, a stump with a bone end at the joint
//   prosthetic the fitted limb itself: hook, clockwork arm, peg leg or iron leg
// Eyes: bone white (intact), bloodshot (injured), an ink socket with a tear of blood (lost), teal glass or a
// violet eldritch eye (prosthetic). Wounds add markers (fracture cracks, infection spots, concussion stars);
// Death's Door rings head and torso in blood. Front view: the hero's RIGHT side is on the image's LEFT.

import type { BodyPartId, ProstheticId, WoundId } from '../../../data/ids';
import { INK, PixelBuffer, bayer4, bl, bn, go, ramp, rampOf, ru, sk, sl, st, te, vi, type RampName } from './kit';

export type PartLook = 'ok' | 'hurt' | 'critical' | 'deathsDoor' | 'mangled' | 'severed' | 'prosthetic';
export type EyeLook = 'intact' | 'injured' | 'lost' | 'prosthetic';

export interface BodyArtInput {
  w: number;
  h: number;
  looks: Record<BodyPartId, PartLook>;
  /** [hero's right eye, hero's left eye] */
  eyes: readonly [EyeLook, EyeLook];
  /** prosthetic fitted per limb / eye (when the look is `prosthetic`) */
  prosthetics?: Partial<Record<BodyPartId | 'eyeL' | 'eyeR', ProstheticId>>;
  /** wound markers per part */
  wounds?: readonly { type: WoundId; part?: BodyPartId }[];
  deathsDoor?: boolean;
}

interface Shade {
  ramp: RampName;
  base: number;
}

const SHADE: Record<'ok' | 'hurt' | 'critical' | 'deathsDoor' | 'mangled', Shade> = {
  ok: { ramp: 'bone', base: 4 },
  hurt: { ramp: 'gold', base: 4 },
  critical: { ramp: 'blood', base: 4 },
  deathsDoor: { ramp: 'blood', base: 5 },
  mangled: { ramp: 'blood', base: 2 },
};

type Seg = { x0: number; y0: number; x1: number; y1: number; r0: number; r1: number };

/** Geometry in a 48×96 design space. */
const ARM_R: Seg[] = [
  { x0: 12.2, y0: 22, x1: 9.2, y1: 36, r0: 3.2, r1: 2.4 },
  { x0: 9.2, y0: 36, x1: 6.8, y1: 49, r0: 2.4, r1: 1.7 },
];
const LEG_R: Seg[] = [
  { x0: 19.6, y0: 55, x1: 18.6, y1: 72, r0: 4.4, r1: 2.9 },
  { x0: 18.6, y0: 72, x1: 18.2, y1: 87.5, r0: 2.9, r1: 1.9 },
];
/** Muscle masses drawn over the bones: deltoid, biceps, forearm; quadriceps, calf. */
const BULGE_ARM_R: Seg[] = [
  { x0: 12.6, y0: 21.6, x1: 11.2, y1: 27, r0: 3.6, r1: 2.9 },
  { x0: 11, y0: 27.5, x1: 9.8, y1: 33, r0: 2.7, r1: 2.3 },
  { x0: 9, y0: 37.5, x1: 8.2, y1: 43, r0: 2.6, r1: 2.2 },
];
const BULGE_LEG_R: Seg[] = [
  { x0: 19.8, y0: 57, x1: 19.2, y1: 65, r0: 4.8, r1: 4 },
  { x0: 18.4, y0: 74.5, x1: 18.4, y1: 79.5, r0: 3.1, r1: 2.6 },
];
const mirror = (segs: Seg[]): Seg[] => segs.map((s) => ({ ...s, x0: 48 - s.x0, x1: 48 - s.x1 }));
const ARM_L = mirror(ARM_R);
const LEG_L = mirror(LEG_R);
const BULGES = new Map<Seg[], Seg[]>([
  [ARM_R, BULGE_ARM_R],
  [ARM_L, mirror(BULGE_ARM_R)],
  [LEG_R, BULGE_LEG_R],
  [LEG_L, mirror(BULGE_LEG_R)],
]);
const TORSO: [number, number][] = [
  [21.5, 16.5], [26.5, 16.5], [32, 18.8], [35.6, 21], [35.2, 27], [33.4, 33], [32, 40], [31.2, 46], [33.2, 55.5], [14.8, 55.5], [16.8, 46], [16, 40], [14.6, 33], [12.8, 27], [12.4, 21], [16, 18.8],
];

function tone(sh: Shade, s: number, x: number, y: number, hatch: boolean): number {
  let step = s > 0.55 ? 2 : s > 0.05 ? 1 : s > -0.45 ? 0 : -1;
  // woodcut hatching on the shadow side: diagonal engraved lines
  if (hatch && s < 0.05 && (x + y) % 3 === 0) step -= 1;
  return ramp(sh.ramp, sh.base + step);
}

export function bodyArt(input: BodyArtInput): PixelBuffer {
  const { w, h } = input;
  const sx = w / 48;
  const sy = h / 96;
  const k = Math.min(sx, sy);
  const big = k >= 1.5;
  const out = new PixelBuffer(w, h);
  const X = (x: number) => x * sx;
  const Y = (y: number) => y * sy;

  const layer = () => new PixelBuffer(w, h);
  const parts: { id: BodyPartId; buf: PixelBuffer; ghost?: boolean }[] = [];

  const drawSegs = (g: PixelBuffer, segs: Seg[], sh: Shade, hatch: boolean, from = 0) => {
    [...segs.slice(from), ...(from === 0 ? (BULGES.get(segs) ?? []) : [])].forEach((s) => {
      g.capsule(X(s.x0), Y(s.y0), X(s.x1), Y(s.y1), s.r0 * k, s.r1 * k, (sv, _t, x, y) => tone(sh, sv, x, y, hatch));
    });
  };

  const limb = (id: BodyPartId, segs: Seg[], end: 'hand' | 'foot') => {
    const look = input.looks[id];
    const g = layer();
    if (look === 'severed') {
      // dotted ghost of the lost limb
      const ghost = layer();
      drawSegs(ghost, segs, SHADE.ok, false);
      extremity(ghost, segs, end, SHADE.ok);
      const edge = outlineMask(ghost);
      for (const [x, y] of edge) if (bayer4(x, y) < 0.5) g.set(x, y, st(5));
      // the stump: the first few pixels of the limb, raw, with a bone end
      const s0 = segs[0]!;
      const t = 0.22;
      const ex = s0.x0 + (s0.x1 - s0.x0) * t;
      const ey = s0.y0 + (s0.y1 - s0.y0) * t;
      g.capsule(X(s0.x0), Y(s0.y0), X(ex), Y(ey), s0.r0 * k, s0.r0 * k * 0.9, (sv, _t, x, y) => tone(SHADE.critical, sv, x, y, false));
      g.fillCircle(Math.round(X(ex)), Math.round(Y(ey)), Math.max(1, Math.round(k * 1.1)), bn(6));
      g.plot(Math.round(X(ex)), Math.round(Y(ey) + 2 * k), bl(5));
      g.plot(Math.round(X(ex)), Math.round(Y(ey) + 3 * k), bl(4));
      parts.push({ id, buf: g, ghost: true });
      return;
    }
    if (look === 'prosthetic') {
      prosthetic(g, id, segs, input.prosthetics?.[id], k, X, Y);
      parts.push({ id, buf: g });
      return;
    }
    const sh = SHADE[look];
    drawSegs(g, segs, sh, true);
    extremity(g, segs, end, sh);
    limbLines(g, segs, sh, end === 'hand', X, Y, k);
    if (look === 'mangled') gash(g, segs, X, Y, k);
    parts.push({ id, buf: g });
  };

  const extremity = (g: PixelBuffer, segs: Seg[], end: 'hand' | 'foot', sh: Shade) => {
    const s = segs[segs.length - 1]!;
    if (end === 'hand') {
      const cx = X(s.x1);
      const cy = Y(s.y1 + 3);
      g.fillEllipse(Math.round(cx - 2.2 * k), Math.round(cy - 3 * k), Math.max(2, Math.round(4.4 * k)), Math.max(3, Math.round(6 * k)), (x, y) => tone(sh, (cx - x) * 0.4 - (y - cy) * 0.1, x, y, true));
    } else {
      const toward = s.x1 < 24 ? -1 : 1;
      const fx = X(s.x1 + toward * 1.5);
      const fy = Y(s.y1 + 2.5);
      g.fillEllipse(Math.round(fx - 3 * k), Math.round(fy - 1.6 * k), Math.max(3, Math.round(6 * k)), Math.max(2, Math.round(3.2 * k)), (x, y) => tone(sh, (fx - x) * 0.3 - (y - fy) * 0.5, x, y, true));
    }
  };

  // ---- parts back to front -----------------------------------------------------------------------------------
  limb('legR', LEG_R, 'foot');
  limb('legL', LEG_L, 'foot');

  // torso
  {
    const look = input.looks.torso;
    const sh = look === 'severed' || look === 'prosthetic' ? SHADE.mangled : SHADE[look];
    const g = layer();
    const poly = TORSO.map(([x, y]) => [X(x), Y(y)] as [number, number]);
    g.fillPolygon(poly, (x, y) => {
      const nx = (x + 0.5 - X(24)) / X(12);
      const ny = (y + 0.5 - Y(38)) / Y(18);
      return tone(sh, -nx * 0.9 - ny * 0.35 + 0.15, x, y, true);
    });
    // anatomy: sternum, pectoral line, ribs, navel, groin line (engraved in the ramp's dark)
    const dark = ramp(sh.ramp, sh.base - 2);
    const lineIn = (x0: number, y0: number, x1: number, y1: number) => g.line(Math.round(X(x0)), Math.round(Y(y0)), Math.round(X(x1)), Math.round(Y(y1)), (x, y) => (g.get(x, y) >>> 24 ? dark : 0));
    const lit = ramp(sh.ramp, sh.base + 2);
    // clavicles, sternum, pectorals
    lineIn(16, 20.5, 22.5, 21.5);
    lineIn(32, 20.5, 25.5, 21.5);
    lineIn(24, 22, 24, 36);
    lineIn(15.5, 28.5, 19, 31);
    lineIn(19, 31, 23.5, 30.5);
    lineIn(32.5, 28.5, 29, 31);
    lineIn(29, 31, 24.5, 30.5);
    // ribs at the flank, abdominal plates, navel, iliac furrows
    const ribs = big ? [33, 35.5] : [34];
    for (const ry of ribs) {
      lineIn(15.5, ry, 18.5, ry + 1.5);
      lineIn(32.5, ry, 29.5, ry + 1.5);
    }
    lineIn(24, 37, 24, 50);
    for (const ay of big ? [38.5, 42, 45.5] : [39.5, 44]) {
      lineIn(20.6, ay, 23.2, ay + 0.4);
      lineIn(24.8, ay + 0.4, 27.4, ay);
    }
    lineIn(20.2, 37.5, 20.6, 47);
    lineIn(27.8, 37.5, 27.4, 47);
    g.plot(Math.round(X(24)), Math.round(Y(48.5)), dark);
    lineIn(17.5, 49, 22.5, 55);
    lineIn(30.5, 49, 25.5, 55);
    // a lit sliver on the chest (engraver's white)
    g.line(Math.round(X(17)), Math.round(Y(23)), Math.round(X(20)), Math.round(Y(27)), (x, y) => (g.get(x, y) >>> 24 ? lit : 0));
    if (look === 'mangled') gash(g, [{ x0: 18, y0: 30, x1: 30, y1: 46, r0: 1, r1: 1 }], X, Y, k);
    parts.push({ id: 'torso', buf: g });
  }

  limb('armR', ARM_R, 'hand');
  limb('armL', ARM_L, 'hand');

  // head
  {
    const look = input.looks.head;
    const sh = look === 'severed' || look === 'prosthetic' ? SHADE.mangled : SHADE[look];
    const g = layer();
    const cx = X(24);
    const cy = Y(9.8);
    const rx = 5.2 * sx;
    const ry = 6.8 * sy;
    g.fillEllipse(Math.round(cx - rx), Math.round(cy - ry), Math.round(rx * 2) + 1, Math.round(ry * 2) + 1, (x, y) => {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      // egg: the jaw narrows below the cheekbones
      if (ny > 0.35 && Math.abs(nx) > 1 - (ny - 0.35) * 0.75) return 0;
      return tone(sh, -nx * 0.9 - ny * 0.6 + 0.1, x, y, true);
    });
    // neck
    g.fillRect(Math.round(X(21.8)), Math.round(Y(15.5)), Math.max(2, Math.round(4.4 * sx)), Math.max(2, Math.round(2.5 * sy)), (x, y) => tone(sh, x < X(24) ? 0.2 : -0.5, x, y, true));
    // brow, nose, mouth (engraved)
    const dark = ramp(sh.ramp, sh.base - 2);
    g.plot(Math.round(cx), Math.round(Y(11.6)), dark);
    g.hline(Math.round(X(22.8)), Math.round(X(25.2)), Math.round(Y(13.6)), dark);
    if (big) {
      g.hline(Math.round(X(20.5)), Math.round(X(27.5)), Math.round(Y(7.8)), dark);
      g.vline(Math.round(cx), Math.round(Y(9.5)), Math.round(Y(11.5)), dark);
    }
    // eyes: the hero's right eye is on the image's left
    const eyeAt = (ex: number, look2: EyeLook, which: 'eyeR' | 'eyeL') => {
      const x = Math.round(X(ex));
      const y = Math.round(Y(9.2));
      const ew = Math.max(2, Math.round(2.4 * k));
      const eh = Math.max(1, Math.round(1.4 * k));
      const pros = input.prosthetics?.[which];
      for (let j = 0; j < eh; j++) {
        for (let i = 0; i < ew; i++) {
          let c: number;
          if (look2 === 'intact') c = i === ew - 1 && j === eh - 1 ? INK : bn(7);
          else if (look2 === 'injured') c = i === ew - 1 ? bl(3) : bl(6);
          else if (look2 === 'lost') c = INK;
          else c = pros === 'eldritch_eye' ? (i === 0 ? vi(6) : sk(6)) : i === 0 ? te(7) : te(4);
          g.set(x + i - Math.floor(ew / 2), y + j, c);
        }
      }
      if (look2 === 'lost') {
        g.set(x, y + eh, bl(5));
        g.set(x, y + eh + 1, bl(4));
        if (big) g.set(x, y + eh + 2, bl(5));
      }
    };
    eyeAt(22, input.eyes[0], 'eyeR');
    eyeAt(26.4, input.eyes[1], 'eyeL');
    if (look === 'mangled') gash(g, [{ x0: 20, y0: 5, x1: 28, y1: 13, r0: 1, r1: 1 }], X, Y, k);
    parts.push({ id: 'head', buf: g });
  }

  // ---- wound markers --------------------------------------------------------------------------------------------
  for (const wnd of input.wounds ?? []) {
    const p = parts.find((q) => q.id === wnd.part);
    if (wnd.type === 'fracture' && p && !p.ghost) crack(p.buf, centreOf(wnd.part!, X, Y), k);
    if ((wnd.type === 'infection' || wnd.type === 'sepsis') && p && !p.ghost) spots(p.buf, centreOf(wnd.part!, X, Y), k, wnd.type === 'sepsis');
  }

  // ---- the engraved plate behind the figure: a proportion circle round the navel, a ground line with ticks ---
  {
    const cx = X(24);
    const cy = Y(50);
    const r = Math.min(X(23), Y(40));
    for (let a = 0; a < Math.PI * 2; a += 0.5 / Math.max(r, 1)) {
      const x = Math.round(cx + Math.cos(a) * r);
      const y = Math.round(cy + Math.sin(a) * r);
      if ((x + y) % 2 === 0) out.set(x, y, st(3));
    }
    const gy = Math.round(Y(93.5));
    for (let x = Math.round(X(4)); x <= Math.round(X(44)); x++) if (x % 2 === 0) out.set(x, gy, st(3));
    for (let i = 0; i <= 8; i++) out.set(Math.round(X(4 + i * 5)), gy + 1, st(3));
  }

  // ---- compose: each part with its own ink edge (anatomical plates), back to front ---------------------------
  for (const p of parts) {
    if (p.ghost) {
      out.blit(p.buf, 0, 0);
      const solid = new PixelBuffer(w, h).blit(p.buf, 0, 0, { map: (c) => (c === st(5) ? 0 : c) });
      inkEdge(out, solid, INK);
      out.blit(solid, 0, 0);
      continue;
    }
    const dd = input.looks[p.id] === 'deathsDoor';
    if (dd) crack(p.buf, centreOf(p.id, X, Y), k);
    const ring = dd ? bn(7) : input.deathsDoor && (p.id === 'head' || p.id === 'torso') ? bl(5) : INK;
    inkEdge(out, p.buf, ring);
    out.blit(p.buf, 0, 0);
  }
  if (input.wounds?.some((x) => x.type === 'concussion')) {
    // a concussion cracks the skull: a jagged line across the brow, a bruise beside it
    const cx = Math.round(X(25.5));
    const cy = Math.round(Y(4.5));
    const n = Math.max(2, Math.round(2 * k));
    for (let i = 0; i <= n * 2; i++) {
      const x = cx - n + i;
      const y = cy + (i % 2 === 0 ? 0 : 1);
      if (out.get(x, y) >>> 24 && out.get(x, y) !== INK) out.set(x, y, INK);
      if (out.get(x, y + 1) >>> 24 && out.get(x, y + 1) !== INK && i % 2 === 0) out.set(x, y + 1, bn(7));
    }
    if (out.get(cx - n - 1, cy + 2) >>> 24) out.set(cx - n - 1, cy + 2, vi(3));
  }
  return out;
}

/** Bounding box of a part in the 48×96 design space (the clickable area of the diagram). */
export function partBounds(part: BodyPartId): { x: number; y: number; w: number; h: number } {
  const segBox = (segs: Seg[], extra: [number, number, number, number]) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const s of segs) {
      x0 = Math.min(x0, s.x0 - s.r0, s.x1 - s.r1);
      x1 = Math.max(x1, s.x0 + s.r0, s.x1 + s.r1);
      y0 = Math.min(y0, s.y0 - s.r0, s.y1 - s.r1);
      y1 = Math.max(y1, s.y0 + s.r0, s.y1 + s.r1);
    }
    x0 = Math.min(x0, extra[0]);
    y0 = Math.min(y0, extra[1]);
    x1 = Math.max(x1, extra[2]);
    y1 = Math.max(y1, extra[3]);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  switch (part) {
    case 'head':
      return { x: 18.8, y: 3, w: 10.4, h: 15.5 };
    case 'torso':
      return { x: 12.8, y: 18.5, w: 22.4, h: 37 };
    case 'armR':
      return segBox(ARM_R, [4.6, 49, 9, 55]);
    case 'armL':
      return segBox(ARM_L, [39, 49, 43.4, 55]);
    case 'legR':
      return segBox(LEG_R, [13.7, 86, 19.7, 92]);
    case 'legL':
      return segBox(LEG_L, [28.3, 86, 34.3, 92]);
  }
}

// ---- helpers ----------------------------------------------------------------------------------------------------

/** Engraved muscle lines on a limb: deltoid and elbow on arms, quadriceps, kneecap and calf on legs. */
function limbLines(g: PixelBuffer, segs: Seg[], sh: Shade, arm: boolean, X: (x: number) => number, Y: (y: number) => number, k: number): void {
  const dark = ramp(sh.ramp, sh.base - 2);
  const lit = ramp(sh.ramp, sh.base + 2);
  const on = (x: number, y: number, c: number) => {
    const xx = Math.round(x);
    const yy = Math.round(y);
    if (g.get(xx, yy) >>> 24) g.set(xx, yy, c);
  };
  const [a, b] = [segs[0]!, segs[1]!];
  const out = a.x1 < 24 ? -1 : 1;
  const at = (s: Seg, t: number, side: number): [number, number] => {
    const x = s.x0 + (s.x1 - s.x0) * t;
    const y = s.y0 + (s.y1 - s.y0) * t;
    const r = s.r0 + (s.r1 - s.r0) * t;
    return [X(x + side * r * 0.55), Y(y)];
  };
  if (arm) {
    // deltoid: a short curve across the shoulder, elbow crease
    for (let t = 0.22; t <= 0.42; t += 0.05 / k) on(...at(a, t, -out * (t - 0.22) * 2), dark);
    on(X(a.x1), Y(a.y1), dark);
    for (let t = 0.15; t <= 0.6; t += 0.08 / k) on(...at(b, t, out * 0.3), dark);
  } else {
    // quadriceps line, kneecap, calf
    for (let t = 0.2; t <= 0.8; t += 0.06 / k) on(...at(a, t, -out * 0.35), dark);
    const kx = X(a.x1);
    const ky = Y(a.y1 - 0.6);
    on(kx, ky - k, lit);
    on(kx - k * 0.6, ky, lit);
    on(kx, ky + k, dark);
    on(kx + k, ky, dark);
    for (let t = 0.12; t <= 0.55; t += 0.07 / k) on(...at(b, t, out * 0.45), dark);
  }
}

function outlineMask(g: PixelBuffer): [number, number][] {
  const res: [number, number][] = [];
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (g.get(x, y) >>> 24 === 0) continue;
      if (!(g.get(x - 1, y) >>> 24) || !(g.get(x + 1, y) >>> 24) || !(g.get(x, y - 1) >>> 24) || !(g.get(x, y + 1) >>> 24)) res.push([x, y]);
    }
  }
  return res;
}

/** Ink (or blood) 1 px edge around `part`, drawn into `out` where `part` is empty. */
function inkEdge(out: PixelBuffer, part: PixelBuffer, c: number): void {
  for (let y = 0; y < part.h; y++) {
    for (let x = 0; x < part.w; x++) {
      if (part.get(x, y) >>> 24) continue;
      if (part.get(x - 1, y) >>> 24 || part.get(x + 1, y) >>> 24 || part.get(x, y - 1) >>> 24 || part.get(x, y + 1) >>> 24) out.set(x, y, c);
    }
  }
}

function gash(g: PixelBuffer, segs: Seg[], X: (x: number) => number, Y: (y: number) => number, k: number): void {
  // a jagged diagonal tear: bone white core, dark meat rim, drips
  const s = segs[Math.min(segs.length - 1, 0)]!;
  const mx = (s.x0 + s.x1) / 2;
  const my = (s.y0 + s.y1) / 2;
  const len = Math.max(3, Math.round(5 * k));
  for (let i = -len; i <= len; i++) {
    const x = Math.round(X(mx) + i * 0.6);
    const y = Math.round(Y(my) + i * 0.8 + (i % 2 === 0 ? 0 : 1));
    if (g.get(x, y) >>> 24) g.set(x, y, Math.abs(i) < len - 1 ? bn(6) : bl(1));
    if (g.get(x + 1, y) >>> 24) g.set(x + 1, y, bl(1));
    if (i % 3 === 0 && g.get(x, y + 2) >>> 24) {
      g.set(x, y + 1, bl(5));
      g.set(x, y + 2, bl(4));
    }
  }
}

function prosthetic(g: PixelBuffer, id: BodyPartId, segs: Seg[], kind: ProstheticId | undefined, k: number, X: (x: number) => number, Y: (y: number) => number): void {
  const isArm = id === 'armL' || id === 'armR';
  const metal = (sv: number, x: number, y: number) => {
    const c = sv > 0.5 ? sl(7) : sv > -0.1 ? sl(5) : sl(3);
    return (x + y) % 3 === 0 && sv < -0.1 ? sl(2) : c;
  };
  const wood = (sv: number) => (sv > 0.4 ? ru(5) : sv > -0.2 ? ru(4) : ru(2));
  const brass = (sv: number) => (sv > 0.4 ? go(6) : sv > -0.2 ? go(4) : go(2));
  const [a, b] = [segs[0]!, segs[1]!];
  const cap = (s: Seg, f: (sv: number, x: number, y: number) => number, r0 = s.r0, r1 = s.r1) => g.capsule(X(s.x0), Y(s.y0), X(s.x1), Y(s.y1), r0 * k, r1 * k, (sv, _t, x, y) => f(sv, x, y));
  if (isArm) {
    if (kind === 'hook_hand') {
      cap(a, (sv) => (sv > 0.3 ? bn(5) : sv > -0.3 ? bn(4) : bn(3)));
      cap(b, (sv) => (sv > 0.2 ? ru(4) : ru(2)), b.r0 * 1.1, b.r1 * 1.2);
      // the hook
      const hx = X(b.x1);
      const hy = Y(b.y1 + 2);
      const r = Math.max(2, 2.4 * k);
      for (let t = 0; t <= 1; t += 0.05) {
        const ang = Math.PI * (0.5 + t * 1.2);
        g.set(Math.round(hx + Math.cos(ang) * r + (b.x1 < 24 ? r : -r) * 0.2), Math.round(hy + r + Math.sin(ang) * -r), sl(7));
      }
      g.set(Math.round(hx), Math.round(hy), sl(5));
    } else {
      // clockwork arm: brass upper, steel forearm, a gear at the elbow
      cap(a, brass);
      cap(b, metal);
      g.fillCircle(Math.round(X(a.x1)), Math.round(Y(a.y1)), Math.max(1, Math.round(1.5 * k)), sl(2));
      g.set(Math.round(X(a.x1)), Math.round(Y(a.y1)), go(6));
      const hx = X(b.x1);
      const hy = Y(b.y1 + 2.5);
      g.fillRect(Math.round(hx - 1.5 * k), Math.round(hy - 2 * k), Math.max(2, Math.round(3 * k)), Math.max(3, Math.round(4 * k)), sl(5));
    }
  } else if (kind === 'peg_leg') {
    // leather cup on the thigh, then a thin wooden peg
    cap(a, (sv) => (sv > 0.3 ? ru(4) : sv > -0.3 ? ru(3) : ru(2)), a.r0, a.r1 * 0.9);
    g.capsule(X(b.x0), Y(b.y0 - 1), X(b.x1), Y(b.y1 + 3.5), 1.4 * k, 0.9 * k, (sv) => wood(sv));
  } else {
    // iron leg: plated thigh, knee joint, shin, flat foot
    cap(a, metal);
    cap(b, metal, b.r0 * 0.85, b.r1 * 0.85);
    g.fillCircle(Math.round(X(a.x1)), Math.round(Y(a.y1)), Math.max(1, Math.round(1.6 * k)), sl(6));
    const fx = X(b.x1 + (b.x1 < 24 ? -1.5 : 1.5));
    const fy = Y(b.y1 + 2.5);
    g.fillRect(Math.round(fx - 3 * k), Math.round(fy - 1.2 * k), Math.max(3, Math.round(6 * k)), Math.max(2, Math.round(2.4 * k)), sl(4));
  }
}

function centreOf(part: BodyPartId, X: (x: number) => number, Y: (y: number) => number): [number, number] {
  const c: Record<BodyPartId, [number, number]> = {
    head: [24, 7],
    torso: [24, 40],
    armR: [10, 36],
    armL: [38, 36],
    legR: [18.5, 74],
    legL: [29.5, 74],
  };
  const [x, y] = c[part];
  return [Math.round(X(x)), Math.round(Y(y))];
}

function crack(g: PixelBuffer, [cx, cy]: [number, number], k: number): void {
  const n = Math.max(3, Math.round(3 * k));
  for (let i = -n; i <= n; i++) {
    const x = cx + (i % 2 === 0 ? 0 : 1) * (i > 0 ? 1 : -1);
    const y = cy + i;
    if (g.get(x, y) >>> 24) g.set(x, y, bn(7));
    if (g.get(x + 1, y) >>> 24) g.set(x + 1, y, INK);
  }
}

function spots(g: PixelBuffer, [cx, cy]: [number, number], k: number, sepsis: boolean): void {
  const pts: [number, number][] = [[0, 0], [2, 2], [-2, 3], [1, -3], [-2, -1]];
  for (const [dx, dy] of pts) {
    const x = Math.round(cx + dx * k);
    const y = Math.round(cy + dy * k);
    if (g.get(x, y) >>> 24) g.set(x, y, sepsis ? sk(3) : sk(6));
  }
}

void [rampOf, vi];
