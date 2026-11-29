// Crimson Cathedral wall textures (64 wide; tileable horizontally, the ashlars and the column also vertically):
// red marble ashlar, grey ashlar with old blood runs, a carved dark-wood wainscot (dado + ashlar above), a 64 × 128
// stained-glass lancet in a moulded stone frame, a rose window tile, a clustered column, a crimson banner with the eye
// sigil, a flagellant's wall of hooks and chains. Albedo, fully lit; light from the upper left as a gentle bevel.
// Shadows lean violet (joints, fillets, recesses). Glass is emissive (mask returned with the texture).

import { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { PAL, ramp, type RampName } from '../../../pixel/palette';
import { hash3, noise3, prng } from '../../../pixel/prng';
import { TEX } from '../../types';
import { B, BL, F, G, R, S, ST, T, V, archDist, crackIn, inPointedArch, mod, rd, regionMap, renderRegions, texBuf, tfbm, tnoise, wset } from '../tex';

// ---- ashlar ----------------------------------------------------------------------------------------------------

export const ASHLAR_W = 32;
export const ASHLAR_H = 16;

/** Region map of the cathedral ashlar: courses 16 tall, blocks ~32 wide in running bond, joints wavering. */
function ashlarMap(seed: number, h: number): Int32Array {
  return regionMap(TEX, h, (x, y) => {
    const row = Math.floor(y / ASHLAR_H);
    const off = row % 2 ? ASHLAR_W / 2 : 0;
    const jit = (c: number) => hash3(seed, row, mod(c, 2)) % 4;
    const xx = mod(x - off, TEX);
    let col = Math.floor(xx / ASHLAR_W);
    if (xx - col * ASHLAR_W < jit(col)) col = mod(col - 1, 2);
    return row * 4 + col;
  });
}

/** Marble veins: thin wandering lines across a block (lighter and darker strands), tileable. */
function veins(x: number, y: number, seed: number, w = TEX, h = TEX): number {
  // a ridged noise: strands where the noise crosses 0.5
  const n = tfbm(x + tnoise(x, y, 16, seed + 3, w, h) * 14, y + tnoise(x, y, 12, seed + 4, w, h) * 10, 18, seed, 2, w, h);
  return Math.abs(n - 0.5);
}

/** Red marble ashlar: blood-ramp blocks with pale calcite veins and darker clouds; joints lean violet. */
export function redMarbleField(g: PixelBuffer, seed: number, y0 = 0, y1 = g.h): void {
  const m = ashlarMap(seed, g.h);
  renderRegions(
    g,
    m,
    {
      tone: (id) => ({ ramp: 'blood', base: 3.5 + (noise3(id, seed, 1) - 0.5) * 0.9 }),
      joint: (x, y) => (noise3(x, y, seed) < 0.2 ? V[2]! : V[1]!),
      wear: 0.25,
      grain: 12,
      dither: 0.3,
      seed,
      extra: (_id, x, y) => {
        // veins: thin lighter strands; clouds: broad, a step darker
        const v = veins(x, y, seed + 11, TEX, g.h);
        if (v < 0.014) return 1.1;
        const cloud = tfbm(x, y, 24, seed + 21, 2, TEX, g.h);
        return cloud < 0.4 ? -0.7 : cloud > 0.62 ? 0.45 : 0;
      },
    },
    0,
    y0,
    TEX,
    y1 - y0,
  );
  // rare pale calcite threads (grey-rose) crossing the blocks
  for (let y = y0; y < y1; y++) for (let x = 0; x < TEX; x++) {
    const v = veins(x, y, seed + 31, TEX, g.h);
    const c = g.get(x, y);
    if (v < 0.01 && BL.includes(c) && c !== BL[2]! && tnoise(x, y, 16, seed + 41, TEX, g.h) > 0.5) g.set(x, y, noise3(x, y, seed) < 0.6 ? F[2]! : F[3]!);
  }
}

/** Grey limestone ashlar (the cathedral's plain walls). */
export function greyAshlarField(g: PixelBuffer, seed: number, y0 = 0, y1 = g.h): Int32Array {
  const m = ashlarMap(seed, g.h);
  renderRegions(
    g,
    m,
    {
      tone: (id) => ({ ramp: 'stone', base: 6.4 + (noise3(id, seed, 1) - 0.5) * 1.3 }),
      joint: (x, y) => (noise3(x, y, seed) < 0.25 ? V[2]! : S[3]!),
      wear: 0.38,
      grain: 7,
      dither: 0.45,
      seed,
      extra: (id, x, y) => (noise3(x, y, seed + id) < 0.025 ? -1 : noise3(x, y - 1, seed + id) < 0.025 ? 0.7 : 0),
    },
    0,
    y0,
    TEX,
    y1 - y0,
  );
  return m;
}

export function redMarbleAshlar(seed = 2101): PixelBuffer {
  const g = texBuf();
  redMarbleField(g, seed);
  return g;
}

/** Old blood running down: from sources at the top joints, streaks that thin, pause on ledges and pool on joints. */
function bloodRuns(g: PixelBuffer, seed: number, count: number, opts: { y0?: number; y1?: number; heavy?: boolean } = {}): void {
  const rng = prng(seed);
  const y0 = opts.y0 ?? 0;
  const y1 = opts.y1 ?? g.h;
  for (let k = 0; k < count; k++) {
    let x = rng.int(0, g.w - 1);
    const start = y0 + rng.int(0, Math.max(1, Math.floor((y1 - y0) * 0.5)));
    const len = rng.int(14, Math.max(16, y1 - start));
    let w = rng.chance(0.4) ? 2 : 1;
    // a dried splash where it started
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) if (rng.chance(0.5)) wset(g, x + i, start + j, BL[rng.chance(0.5) ? 1 : 2]!);
    for (let q = 0; q < len; q++) {
      const y = start + q;
      if (y >= y1) break;
      const age = q / len;
      for (let i = 0; i < w; i++) wset(g, x + i, y, i === 0 && w > 1 ? BL[3]! : age > 0.7 ? BL[1]! : BL[2]!);
      // a wetter core on heavy runs
      if (opts.heavy && w > 1 && q % 5 === 1) wset(g, x, y, BL[4]!);
      // meander and thin out
      if (rng.chance(0.08)) x += rng.chance(0.5) ? 1 : -1;
      if (w > 1 && rng.chance(0.06)) w--;
      // pooling on a horizontal joint: a little spread
      if ((y + 1) % ASHLAR_H === 0 && rng.chance(0.6)) {
        const spread = rng.int(2, 5);
        for (let i = -spread; i <= spread; i++) wset(g, x + i, y + 1, BL[1]!);
        wset(g, x - spread, y + 1, BL[2]!);
      }
    }
    // the drop at its foot
    const fy = Math.min(y1 - 1, start + len);
    wset(g, x, fy, BL[3]!);
    wset(g, x, fy + 1, BL[2]!);
  }
}

/** Grey ashlar with runs and streaks of old blood from above (and a smeared handprint). */
export function bloodStainedAshlar(seed = 2201): PixelBuffer {
  const g = texBuf();
  greyAshlarField(g, seed);
  // a stain of soaked stone (the porous limestone drinks it): darker, warmer tint along the top
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const s = tfbm(x, y, 18, seed + 5, 3) * 0.85 + tnoise(x, y, 4, seed + 6) * 0.15;
    if (s < 0.58) continue;
    const c = g.get(x, y);
    const i = S.indexOf(c);
    if (i < 4) continue;
    // soaked stone: a step darker, then dried blood at the heart of the stain (hard edged, a dithered rim only)
    if (s > 0.68) g.set(x, y, s > 0.72 ? BL[1]! : BL[2]!);
    else if (s > 0.6 || (s - 0.58) * 25 > bayer4(x, y)) g.set(x, y, ramp('stone', i - 1));
  }
  bloodRuns(g, seed + 1, 9, { heavy: true });
  // a smeared handprint dragged down a block
  const hx = 40;
  const hy = 20;
  const hand = ['.x.x.x.', 'xx.xx.x', 'xxxxxxx', 'xxxxxx.', '.xxxxx.', '.xxxx..'];
  hand.forEach((row, j) => [...row].forEach((ch, i) => ch === 'x' && wset(g, hx + i, hy + j, j < 2 ? BL[3]! : BL[2]!)));
  for (let q = 0; q < 9; q++) for (let i = 1; i < 6; i++) if (noise3(i, q, seed) < 0.6 - q * 0.05) wset(g, hx + i, hy + 6 + q, BL[1]!);
  return g;
}

// ---- wainscot --------------------------------------------------------------------------------------------------

/**
 * Carved dark-wood dado (base tile): a course of red marble on top, a moulded cap rail, a frieze of quatrefoils,
 * four traceried panels (pointed arch with a trefoil, linenfold below), a skirting rail.
 */
export function wainscot(seed = 2301): PixelBuffer {
  const g = texBuf();
  redMarbleField(g, seed - 200, 0, 17);
  const wood = (x: number, y: number, v: number) => rd('rust', v - 0.7 + (tnoise(x * 3, y / 2, 6, seed, TEX * 3, TEX) - 0.5) * 0.6, x, y, 0.4);
  // cap rail rows 17..22: lit roll, cove, fillet
  const cap = [5.6, 4.6, 3.6, 2.4, 3.4, 1.4];
  for (let x = 0; x < TEX; x++) cap.forEach((v, j) => g.set(x, 17 + j, wood(x, 17 + j, v)));
  // frieze rows 23..29: quatrefoils carved in a band
  for (let y = 23; y < 30; y++) for (let x = 0; x < TEX; x++) {
    const cx = (x % 8) + 0.5 - 4;
    const cy = y + 0.5 - 26.5;
    const d = Math.hypot(cx, cy);
    const lobes = Math.min(Math.hypot(cx - 1.4, cy), Math.hypot(cx + 1.4, cy), Math.hypot(cx, cy - 1.4), Math.hypot(cx, cy + 1.4));
    let v = 3.2;
    if (lobes < 1.3) v = 1.6; // the pierced lobes, deep
    else if (lobes < 1.9) v = cx + cy < 0 ? 2.4 : 4.6; // the carved rim: shadowed on the upper left, lit lower right
    if (d < 0.8) v = 4.6;
    if (y === 23) v = 4.2;
    if (y === 29) v = 1.8;
    g.set(x, y, wood(x, y, v));
  }
  // panels rows 30..57: stiles 2 px, four panels of 14 px
  for (let y = 30; y < 58; y++) for (let x = 0; x < TEX; x++) {
    const px = x % 16;
    let v: number;
    if (px < 2) v = px === 0 ? 4.8 : 3.8; // stile
    else {
      const u = px - 2; // 0..13 inside the panel
      const inner = inPointedArch(u, y - 31, 1, 13, 9, 0.62);
      const rim = !inner && inPointedArch(u, y - 31, 0, 14, 9, 0.62);
      if (y === 30) v = 2;
      else if (rim) v = u < 7 ? 2.4 : 4.6;
      else if (!inner) v = 3.4;
      else {
        // trefoil head of the tracery
        const ty = y - 31;
        const tre = ty < 9 && (Math.hypot(u - 7, ty - 5) < 2.2 || Math.hypot(u - 4.6, ty - 7) < 1.8 || Math.hypot(u - 9.4, ty - 7) < 1.8);
        if (tre) v = 1.4;
        else if (ty < 12) v = 3;
        else {
          // linenfold: vertical folds of carved cloth
          const f = (u - 1) % 4;
          v = f === 0 ? 4.8 : f === 1 ? 3.8 : f === 2 ? 2.8 : 2;
          if (ty === 12) v = 1.8;
          if (y === 56) v = 2;
        }
      }
    }
    g.set(x, y, wood(x, y, v));
  }
  // skirting rows 58..63
  const sk = [5, 4, 3.4, 3.2, 3, 1.6];
  for (let x = 0; x < TEX; x++) sk.forEach((v, j) => g.set(x, 58 + j, wood(x, 58 + j, v)));
  // scuffs and a split in the wood, a smear of old blood on the rail
  for (let k = 0; k < 6; k++) {
    const x = (hash3(seed, k, 1) % 60) | 0;
    g.set(x, 60 + (k % 3), R[1]!);
    g.set(x + 1, 60 + (k % 3), R[5]!);
  }
  for (let x = 38; x < 50; x++) if (noise3(x, 1, seed) < 0.7) g.set(x, 18, x < 44 ? BL[2]! : BL[1]!);
  g.set(41, 19, BL[2]!);
  g.set(41, 20, BL[1]!);
  return g;
}

// ---- stained glass ---------------------------------------------------------------------------------------------

interface GlassPane {
  ramp: RampName;
  /** tone of the pane (glass is drawn as-is: emissive) */
  v: number;
}

/**
 * Lead cames between glass regions: label map → glass with cames where labels differ (1 px, dark). Each pane
 * glows a step brighter toward its upper-left heart (dithered), so the panes read as glass, not paint.
 */
function leadGlass(g: PixelBuffer, mask: Uint8Array, labels: Int32Array, panes: Map<number, GlassPane>, x0: number, y0: number, w: number, h: number): void {
  const at = (x: number, y: number) => (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h ? -1 : labels[(y - y0) * w + (x - x0)]!);
  // distance-to-came per texel (cheap: 4-neighbour steps up to 4)
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const id = at(x, y);
      if (id < 0) continue;
      const came = at(x - 1, y) !== id || at(x, y - 1) !== id;
      if (came) {
        g.set(x, y, S[1]!);
        continue;
      }
      const p = panes.get(id)!;
      let d = 0;
      for (let r = 1; r <= 3; r++) {
        if (at(x + r, y) === id && at(x, y + r) === id && at(x - r, y) === id && at(x, y - r) === id) d = r;
        else break;
      }
      // inner glow plus the outer edge a touch darker; a streak of cold moonlight across the upper panes
      let v = p.v + (d >= 2 ? 0.7 : d === 0 ? -0.5 : 0);
      const ry = (y - y0) / h;
      if ((x - x0) - (y - y0) * 0.35 > w * 0.2 && (x - x0) - (y - y0) * 0.35 < w * 0.42 && ry < 0.55) v += 0.6;
      g.set(x, y, rd(p.ramp, v, x, y, 0.5));
      mask[y * g.w + x] = 1;
    }
  }
}

export interface GlassTexture {
  buf: PixelBuffer;
  emissive: Uint8Array;
}

/**
 * Moulded stone frame of a pointed opening, concentric with the glass arch: three splayed orders (distance bands
 * from the glass edge), each a chamfer lit on the right (it faces the light) and shadowed on the left, with a dark
 * violet quirk between the orders.
 */
function frameOpening(g: PixelBuffer, cx: number, half: number, spring: number, ratio: number, sill: number, seed: number): void {
  const xa = cx - half;
  const xb = cx + half;
  for (let y = 0; y < sill; y++) {
    for (let x = 0; x < g.w; x++) {
      const d = archDist(x, y, xa, xb, spring, ratio);
      if (d < 0 || d >= 9) continue;
      const right = x >= cx;
      let v: number;
      if (d < 2) v = right ? 7.8 : 5;
      else if (d < 3) v = 3;
      else if (d < 6) v = (right ? 7 : 5.6) + (d < 4 ? (right ? 0.6 : -0.6) : 0);
      else if (d < 7) v = 3.4;
      else v = right ? 6.6 : 6;
      if (d >= 2 && d < 3) {
        g.set(x, y, V[2]!);
        continue;
      }
      g.set(x, y, rd('stone', v + (tnoise(x, y, 4, seed) - 0.5) * 0.5, x, y, 0.35));
    }
  }
}

/**
 * A tall lancet (64 × 128) of blood-red, violet and gold glass in lead cames: an all-seeing eye in the head of the
 * arch, a haloed martyr holding a bleeding heart, blood drops falling into the base panel, diamond quarries around
 * them; set in red marble with a moulded stone frame, a hood moulding and a sloped sill. The glass is emissive.
 */
export function lancetWindow(seed = 2401): GlassTexture {
  const W = TEX;
  const H = TEX * 2;
  const g = new PixelBuffer(W, H);
  const mask = new Uint8Array(W * H);
  redMarbleField(g, seed);
  const cx = 32;
  const half = 14; // glass from x 18 to 46
  const spring = 42;
  const ratio = 0.78;
  const sill = 114;
  const gx0 = cx - half;
  const gx1 = cx + half;
  // hood moulding above the frame (concentric, beyond the orders)
  for (let y = 0; y < spring + 2; y++) for (let x = 0; x < W; x++) {
    const d = archDist(x, y, gx0, gx1, spring, ratio);
    if (d >= 9 && d < 10) g.set(x, y, V[1]!);
    else if (d >= 10 && d < 11) g.set(x, y, S[8]!);
    else if (d >= 11 && d < 12.2) g.set(x, y, S[6]!);
    else if (d >= 12.2 && d < 13) g.set(x, y, V[1]!);
  }
  // label stops: little carved heads where the hood ends
  for (const lx of [gx0 - 13, gx1 + 9]) {
    g.fillRect(lx, spring + 1, 4, 4, (x, y) => (y === spring + 1 ? S[8]! : x === lx ? S[7]! : S[5]!));
    g.set(lx + 1, spring + 3, S[2]!);
    g.set(lx + 2, spring + 3, S[2]!);
    g.hline(lx, lx + 3, spring + 5, V[1]!);
  }
  frameOpening(g, cx, half, spring, ratio, sill, seed);
  // the glass: label map over the opening
  const gw = gx1 - gx0;
  const gh = sill - 4;
  const labels = new Int32Array(gw * gh).fill(-1);
  const panes = new Map<number, GlassPane>();
  let next = 1;
  const pane = (p: GlassPane) => {
    panes.set(next, p);
    return next++;
  };
  // diamond quarries for the background (alternating blood / violet, a few cold teal ones: the moon)
  const quarry = new Map<string, number>();
  const quarryId = (qx: number, qy: number) => {
    const k = `${qx},${qy}`;
    let id = quarry.get(k);
    if (id === undefined) {
      const h = hash3(seed, qx, qy);
      const p: GlassPane = h % 11 === 0 ? { ramp: 'teal', v: 3.6 } : (qx + qy) % 2 ? { ramp: 'violet', v: 3.4 } : { ramp: 'blood', v: 3.4 };
      quarry.set(k, (id = pane(p)));
    }
    return id;
  };
  const halo = pane({ ramp: 'gold', v: 5.6 });
  const face = pane({ ramp: 'bone', v: 5 });
  const hood = pane({ ramp: 'violet', v: 4.4 });
  const robeL = pane({ ramp: 'violet', v: 5 });
  const robeR = pane({ ramp: 'violet', v: 3.8 });
  const mantle = pane({ ramp: 'blood', v: 5 });
  const heart = pane({ ramp: 'blood', v: 6.2 });
  const hands = pane({ ramp: 'bone', v: 4.4 });
  const border = pane({ ramp: 'gold', v: 4.4 });
  const eyeRing = pane({ ramp: 'blood', v: 5.2 });
  const eyeWhite = pane({ ramp: 'gold', v: 6.4 });
  const iris = pane({ ramp: 'blood', v: 4.4 });
  const roundel = pane({ ramp: 'teal', v: 3.2 });
  const rays = pane({ ramp: 'gold', v: 4.8 });
  const drops = pane({ ramp: 'blood', v: 5.6 });
  const base = pane({ ramp: 'blood', v: 3 });
  const baseGold = pane({ ramp: 'gold', v: 4 });
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const x = gx0 + i;
      const y = 4 + j;
      if (!inPointedArch(x, y, gx0, gx1, spring, ratio)) continue;
      const u = x + 0.5 - cx;
      let id: number;
      // a narrow gold border just inside the stone
      if (archDist(x, y, gx0, gx1, spring, ratio) > -2) id = border;
      else if (y < 46) {
        // the eye in a roundel, rays around it
        const ry = 33;
        const d = Math.hypot(u, y + 0.5 - ry);
        const almond = Math.abs(u) < 8 && Math.abs(y + 0.5 - ry) < 4.2 * Math.sqrt(Math.max(0, 1 - (u / 8.5) ** 2));
        if (d < 10 && d >= 8.6) id = eyeRing;
        else if (d < 8.6) {
          if (almond) id = Math.hypot(u, y + 0.5 - ry) < 2.6 ? iris : eyeWhite;
          else id = roundel;
        } else {
          const a = Math.atan2(y + 0.5 - ry, u);
          id = Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) < 0.2 ? rays : quarryId(Math.floor((u + (y - ry)) / 6), Math.floor((u - (y - ry)) / 6));
        }
      } else if (y < 102) {
        // the martyr: halo, hooded face, mantle and robe, hands holding a bleeding heart
        const hy = 56;
        const dh = Math.hypot(u, y + 0.5 - hy);
        const robeW = 4 + (y - 61) * 0.18;
        const inFace = Math.hypot(u / 2.6, (y + 0.5 - (hy + 1)) / 3.4) < 1;
        if (dh < 5.2 && y < 61) id = inFace ? face : hood;
        else if (dh < 8.5 && y < 62) id = halo;
        else if (y >= 60 && Math.abs(u) < Math.min(10.5, robeW + 2)) {
          if (y > 70 && y < 78 && Math.abs(u) < 3.2) id = Math.hypot(u, y - 73.5) < 2.4 ? heart : hands;
          else if (Math.abs(u) > robeW - 1.5) id = mantle;
          else id = u < 0 ? robeL : robeR;
        } else id = quarryId(Math.floor((u + y) / 6), Math.floor((u - y) / 6));
      } else {
        // base panel: falling drops over dark blood glass, a gold sill line
        if (y >= sill - 6) id = baseGold;
        else if (Math.abs(u % 7) < 1.2 && (y + Math.floor(u)) % 5 < 2) id = drops;
        else id = base;
      }
      labels[j * gw + i] = id;
    }
  }
  // the hood outline: a slit for the face shadow; robe fold cames (extra lead lines)
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const y = 4 + j;
    const u = gx0 + i + 0.5 - cx;
    const id = labels[j * gw + i]!;
    if ((id === robeL || id === robeR) && y > 80 && Math.abs(u - Math.round(u / 3) * 3) < 0.5 && y % 2 === 0) labels[j * gw + i] = pane({ ramp: 'violet', v: id === robeL ? 4 : 3 });
  }
  leadGlass(g, mask, labels, panes, gx0, 4, gw, gh);
  // the eye's pupil and the martyr's eyes: lead
  g.set(cx - 1, 33, S[0]!);
  g.set(cx, 33, S[0]!);
  g.set(cx, 32, S[0]!);
  mask[33 * W + cx - 1] = 0;
  mask[33 * W + cx] = 0;
  mask[32 * W + cx] = 0;
  for (const ex of [cx - 2, cx + 1]) {
    g.set(ex, 56, S[1]!);
    mask[56 * W + ex] = 0;
  }
  // tears of blood on the martyr's face, a dark mouth
  for (const ex of [cx - 2, cx + 1]) for (let q = 1; q < 4; q++) g.set(ex, 56 + q, q === 3 ? BL[6]! : BL[5]!);
  g.set(cx - 1, 59, S[1]!);
  g.set(cx, 59, S[1]!);
  // a mullion-less lancet: stone sill below (sloped, lit top), then ashlar
  for (let x = gx0 - 7; x < gx1 + 7; x++) {
    g.set(x, sill, S[8]!);
    g.set(x, sill + 1, S[7]!);
    g.set(x, sill + 2, S[6]!);
    g.set(x, sill + 3, S[5]!);
    g.set(x, sill + 4, V[1]!);
    for (let y = sill; y < sill + 5; y++) mask[y * W + x] = 0;
  }
  // old wax and blood on the sill
  for (const [dx, len] of [[-9, 3], [-8, 5], [6, 2], [10, 4]] as const) for (let q = 0; q < len; q++) g.set(cx + dx, sill + 4 + q, q === len - 1 ? BL[3]! : BL[2]!);
  return { buf: g, emissive: mask };
}

/** Rose window tile (64 × 64) for a high wall: twelve petals of glass around the eye, tracery, a moulded ring. */
export function roseWindow(seed = 2501): GlassTexture {
  const g = texBuf();
  const mask = new Uint8Array(TEX * TEX);
  redMarbleField(g, seed);
  const cx = 32;
  const cy = 32;
  const R0 = 29;
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - cy;
    const d = Math.hypot(dx, dy);
    if (d > R0 + 0.5) continue;
    if (d > R0 - 4) {
      // moulded ring: lit lower-right inside edge, upper-left outer edge
      const lit = -(dx + dy) / d;
      const k = R0 - d;
      const v = k < 1 ? 7.6 - (lit < 0 ? 1.4 : 0) : k < 2 ? 6.6 : k < 3 ? 5.6 + (lit < 0 ? 1.2 : -0.6) : 4.4;
      g.set(x, y, rd('stone', v, x, y, 0.3));
    }
  }
  // glass labels
  const labels = new Int32Array(TEX * TEX).fill(-1);
  const panes = new Map<number, GlassPane>();
  let next = 1;
  const pane = (p: GlassPane) => {
    panes.set(next, p);
    return next++;
  };
  const eyeWhite = pane({ ramp: 'gold', v: 6.4 });
  const iris = pane({ ramp: 'blood', v: 4.6 });
  const eyeRing = pane({ ramp: 'violet', v: 3.4 });
  const ring = pane({ ramp: 'gold', v: 4.6 });
  const petals: number[] = [];
  const tips: number[] = [];
  const lights: number[] = [];
  for (let k = 0; k < 12; k++) {
    petals.push(pane(k % 2 ? { ramp: 'blood', v: 4.6 } : { ramp: 'violet', v: 4.4 }));
    tips.push(pane({ ramp: 'gold', v: k % 2 ? 4.6 : 5.2 }));
    lights.push(pane(k % 3 === 0 ? { ramp: 'blood', v: 5.3 } : k % 2 ? { ramp: 'violet', v: 3.8 } : { ramp: 'blood', v: 4 }));
  }
  const stone: [number, number][] = [];
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - cy;
    const d = Math.hypot(dx, dy);
    if (d > R0 - 3) continue;
    const a = Math.atan2(dy, dx) + Math.PI;
    const seg = Math.floor(a / (Math.PI / 6)) % 12;
    const f = ((a / (Math.PI / 6)) % 1 + 1) % 1; // 0..1 across the segment
    const across = Math.abs(f - 0.5) * (Math.PI / 6) * d; // texels from the segment's centre line
    let id = -1;
    if (d < 7.5) {
      const almond = Math.abs(dx) < 5.6 && Math.abs(dy) < 3.2 * Math.sqrt(Math.max(0, 1 - (dx / 6) ** 2));
      id = almond ? (d < 2 ? iris : eyeWhite) : eyeRing;
    } else if (d < 9) id = ring;
    else if (d < 20.5) {
      // a petal: a lancet-shaped light per segment, pointed at its outer end, a gold tip
      const half = Math.min(3 + (d - 9) * 0.3, 3.2 + (20.5 - d) * 0.6);
      if (across < half-.8) id = d > 17.5 ? tips[seg]! : petals[seg]!;
    } else {
      // the outer ring of small round lights, one per segment
      const lx = cx + Math.cos(((seg + 0.5) * Math.PI) / 6 - Math.PI) * 23.2;
      const ly = cy + Math.sin(((seg + 0.5) * Math.PI) / 6 - Math.PI) * 23.2;
      if (Math.hypot(x + 0.5 - lx, y + 0.5 - ly) < 3) id = lights[seg]!;
    }
    if (id < 0) {
      stone.push([x, y]);
      continue;
    }
    labels[y * TEX + x] = id;
  }
  leadGlass(g, mask, labels, panes, 0, 0, TEX, TEX);
  // the tracery: carved stone between the lights, a lit edge toward the upper left, a shadowed one opposite
  const isStone = new Uint8Array(TEX * TEX);
  for (const [x, y] of stone) isStone[y * TEX + x] = 1;
  for (const [x, y] of stone) {
    const litEdge = !isStone[y * TEX + x - 1] || !isStone[(y - 1) * TEX + x];
    const darkEdge = !isStone[y * TEX + x + 1] || !isStone[(y + 1) * TEX + x];
    g.set(x, y, litEdge && !darkEdge ? S[8]! : darkEdge && !litEdge ? S[4]! : rd('stone', 6, x, y, 0.4));
  }
  g.set(cx - 1, cy - 1, S[0]!);
  g.set(cx, cy - 1, S[0]!);
  g.set(cx - 1, cy, S[0]!);
  g.set(cx, cy, S[0]!);
  for (const [x, y] of [[cx - 1, cy - 1], [cx, cy - 1], [cx - 1, cy], [cx, cy]] as const) mask[y * TEX + x] = 0;
  return { buf: g, emissive: mask };
}

// ---- column cluster ---------------------------------------------------------------------------------------------

/**
 * Clustered column face (tileable vertically): a polished red-marble core shaft between pale stone colonnettes and
 * thin outer shafts, deep violet fillets, a tarnished gilt shaft ring binding them every tile.
 */
export function columnCluster(seed = 2601): PixelBuffer {
  const g = texBuf();
  const shafts: { a: number; b: number; ramp: RampName; base: number }[] = [
    { a: 1, b: 7, ramp: 'stone', base: 5.4 },
    { a: 9, b: 19, ramp: 'stone', base: 6 },
    { a: 21, b: 43, ramp: 'blood', base: 3.1 },
    { a: 45, b: 55, ramp: 'stone', base: 5.4 },
    { a: 57, b: 63, ramp: 'stone', base: 4.8 },
  ];
  const cylBand = (u: number, base: number) => (u < 0.1 ? base + 0.8 : u < 0.28 ? base + 2 : u < 0.5 ? base + 1 : u < 0.76 ? base : u < 0.9 ? base - 1 : base - 0.5);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      let c = V[1]!;
      for (const s of shafts) {
        if (x < s.a || x >= s.b) continue;
        const u = (x + 0.5 - s.a) / (s.b - s.a);
        let v = cylBand(u, s.base);
        if (s.ramp === 'blood') {
          const vv = veins(x, y, seed + 7);
          if (vv < 0.02) v += 1.6;
          else if (vv < 0.045) v += 0.7;
        } else v += (tnoise(x, y, 8, seed) - 0.5) * 0.4;
        c = rd(s.ramp, v, x, y, 0.3);
      }
      if (x === 0 || x === 8 || x === 20 || x === 44 || x === 56) c = V[2]!;
      g.set(x, y, c);
    }
  }
  // the shaft ring (annulet) rows 26..33: tarnished gilt bands per shaft, lit top roll
  for (let y = 26; y < 34; y++) {
    for (let x = 0; x < TEX; x++) {
      const s = shafts.find((q) => x >= q.a && x < q.b);
      const u = s ? (x + 0.5 - s.a) / (s.b - s.a) : 0.5;
      const j = y - 26;
      const prof = [4, 3.2, 2.6, 2.1, 1.8, 2.2, 1.4, 0.9][j]!;
      let v = prof + (u < 0.3 ? 0.8 : u > 0.8 ? -0.8 : 0);
      // tarnish: dark green-brown blooms on the gilt
      if (tnoise(x, y, 4, seed + 9) > 0.66) v -= 1;
      g.set(x, y, s && v > 0.6 ? rd('gold', v, x, y, 0.3) : V[1]!);
    }
  }
  // chips on the marble core
  const rng = prng(seed + 3);
  for (let k = 0; k < 3; k++) {
    const x = rng.int(23, 40);
    const y = rng.int(36, 60);
    g.set(x, y, BL[2]!);
    g.set(x + 1, y, BL[2]!);
    g.set(x, y + 1, BL[6]!);
  }
  return g;
}

// ---- banner ----------------------------------------------------------------------------------------------------

/** Draw the eye sigil (ring, almond eye, rays) in gold thread centred on (cx, cy), radius r. */
export function eyeSigil(g: PixelBuffer, cx: number, cy: number, r: number, thread: number, dark: number, iris: number): void {
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (Math.abs(d - r) < 0.55) g.set(x, y, thread);
      const ew = r * 0.75;
      const eh = r * 0.42 * Math.sqrt(Math.max(0, 1 - (dx / ew) ** 2));
      if (Math.abs(dx) <= ew && Math.abs(Math.abs(dy) - eh) < 0.6) g.set(x, y, thread);
      if (d < r * 0.24) g.set(x, y, iris);
      if (d < r * 0.1 + 0.3) g.set(x, y, dark);
    }
  }
  // rays below the ring, like falling tears
  for (const dx of [-r * 0.45, 0, r * 0.45]) {
    const x = Math.round(cx + dx);
    for (let q = 1; q < Math.round(r * 0.6); q++) g.set(x, Math.round(cy + r + q), thread);
  }
}

/** A crimson banner with the eye sigil hanging from an iron rod on grey ashlar. */
export function bannerWall(seed = 2701): PixelBuffer {
  const g = texBuf();
  greyAshlarField(g, seed);
  // the rod with spear finials and its brackets
  for (let x = 10; x < 54; x++) {
    g.set(x, 4, ST[6]!);
    g.set(x, 5, ST[3]!);
  }
  for (const fx of [10, 53]) {
    g.set(fx, 3, ST[5]!);
    g.set(fx, 6, ST[2]!);
  }
  g.set(8, 4, ST[7]!);
  g.set(9, 4, ST[6]!);
  g.set(9, 3, ST[4]!);
  g.set(9, 5, ST[3]!);
  g.set(55, 4, ST[5]!);
  g.set(54, 3, ST[4]!);
  g.set(54, 5, ST[2]!);
  const x0 = 16;
  const x1 = 48;
  const bw = x1 - x0;
  const len = 54;
  for (let i = 0; i < bw; i++) {
    const x = x0 + i;
    // ragged tails: a swallowtail with tatters
    const tail = 6 + len - Math.abs(((i + 0.5) / bw - 0.5) * 2) * 0 - (Math.abs(i - bw / 2) < 4 ? 8 - Math.abs(i - bw / 2) * 2 : 0) - (noise3(i, 3, seed) < 0.3 ? 2 : 0) - (noise3(i, 4, seed) < 0.15 ? 3 : 0);
    for (let y = 6; y < Math.min(TEX, tail); y++) {
      if (y > tail - 8 && noise3(i, y, seed + 9) < 0.1) continue; // moth holes near the tatters
      // folds: soft vertical waves of light, the left edge lit, the right in shadow
      const fold = Math.sin((i / bw) * Math.PI * 4 + 0.6);
      let v = 4.2 + fold * 0.9 - (i > bw - 3 ? 1.2 : 0) + (i < 2 ? 0.6 : 0) - (y < 8 ? -0.5 : 0);
      if (y > tail - 3) v -= 0.8;
      let c = rd('blood', v, x, y, 0.5);
      // gold trim along the sides and a band under the rod
      if ((i === 1 || i === bw - 2) && y < tail - 4) c = G[3]!;
      if (y === 10 || y === 12) c = i % 2 ? G[3]! : G[2]!;
      g.set(x, y, c);
    }
    // the cloth wraps over the rod
    g.set(x, 5, BL[3]!);
    g.set(x, 6, BL[4]!);
  }
  eyeSigil(g, 32, 30, 8, G[4]!, S[0]!, BL[6]!);
  // a few highlights of gold thread catching the light on the left of the sigil
  g.set(25, 27, G[5]!);
  g.set(26, 25, G[5]!);
  // tassels at the swallowtail points
  for (const tx of [x0 + 2, x1 - 3]) {
    for (let q = 0; q < 4; q++) g.set(tx, TEX - 4 + q, q < 2 ? G[3]! : G[2]!);
  }
  void B;
  return g;
}

// ---- flagellant hooks ------------------------------------------------------------------------------------------

/** Iron hooks and chains on a rail over blood-soaked ashlar, flayed strips on one hook, a scourge on a peg. */
export function flagellantHooks(seed = 2801): PixelBuffer {
  const g = texBuf();
  greyAshlarField(g, seed);
  bloodRuns(g, seed + 3, 5, { y0: 14 });
  const rng = prng(seed + 5);
  // the rail on brackets
  for (let x = 0; x < TEX; x++) {
    g.set(x, 6, ST[6]!);
    g.set(x, 7, ST[5]!);
    g.set(x, 8, ST[3]!);
    g.set(x, 9, ST[2]!);
    g.set(x, 10, V[1]!);
  }
  for (const bx of [4, 36]) {
    g.fillRect(bx, 4, 4, 8, (x, y) => (x === bx ? ST[6]! : y === 11 ? ST[1]! : x === bx + 3 ? ST[2]! : ST[4]!));
    g.set(bx + 1, 5, ST[7]!);
    g.set(bx + 1, 12, V[1]!);
    g.set(bx + 2, 12, V[1]!);
  }
  // chains: an open oval link, then one seen edge-on, a dark gap shadow on the stone at the right
  const chain = (x: number, y0: number, len: number) => {
    for (let y = 0; y < len; y++) {
      const yy = y0 + y;
      const k = y % 6;
      if (k < 4) {
        g.set(x - 1, yy, k === 0 || k === 3 ? ST[4]! : ST[6]!);
        g.set(x + 1, yy, ST[3]!);
        g.set(x, yy, k === 0 ? ST[6]! : k === 3 ? ST[3]! : S[1]!);
        g.set(x + 2, yy, V[1]!);
      } else {
        g.set(x, yy, k === 4 ? ST[7]! : ST[4]!);
        g.set(x + 1, yy, V[1]!);
      }
    }
  };
  // a meat hook: ring eye, shank, a deep curve, a sharp point turned up
  const hook = (x: number, y: number) => {
    g.set(x, y, ST[5]!);
    g.set(x - 1, y + 1, ST[6]!);
    g.set(x + 1, y + 1, ST[3]!);
    g.set(x, y + 2, ST[4]!);
    for (let q = 3; q < 10; q++) {
      g.set(x - 1, y + q, ST[6]!);
      g.set(x, y + q, ST[4]!);
      g.set(x + 1, y + q, V[1]!);
    }
    const curve: [number, number, number][] = [
      [-1, 10, 6], [0, 10, 4], [-1, 11, 5], [0, 11, 3], [0, 12, 4], [1, 12, 3], [1, 13, 2], [2, 13, 3], [3, 13, 3],
      [3, 12, 4], [4, 12, 3], [4, 11, 5], [4, 10, 6], [5, 10, 4], [4, 9, 7], [4, 8, 6],
    ];
    for (const [dx, dy, t] of curve) g.set(x + dx, y + dy, ST[t]!);
    g.set(x + 1, y + 14, V[1]!);
    g.set(x + 2, y + 14, V[1]!);
    // dried blood on the point and the curve
    g.set(x + 4, y + 9, BL[3]!);
    g.set(x + 4, y + 10, BL[2]!);
    g.set(x + 1, y + 13, BL[2]!);
  };
  // spatter fanned out under the hooks (dried), denser near the hook
  for (const [sx, sy] of [[14, 40], [47, 46]] as const) {
    for (let k = 0; k < 46; k++) {
      const a = rng.range(-0.2, Math.PI + 0.2);
      const r = Math.pow(rng.next(), 0.7) * 13;
      wset(g, sx + Math.cos(a) * r * 1.3, sy + Math.sin(a) * r * 0.9 - 2, BL[r < 5 ? 2 : 1]!);
      if (r < 4 && rng.chance(0.4)) wset(g, sx + Math.cos(a) * r, sy + Math.sin(a) * r * 0.6 - 2, BL[3]!);
    }
  }
  chain(14, 11, 18);
  hook(14, 29);
  chain(31, 11, 6);
  hook(31, 17);
  chain(48, 11, 24);
  hook(48, 35);
  // flayed strips hanging from the middle hook: ribbons of skin, raw edges, bloody ends
  for (const [dx, l] of [[-2, 20], [1, 27], [4, 17]] as const) {
    for (let q = 0; q < l; q++) {
      const x = 31 + dx + Math.round(Math.sin(q / 5 + dx) * 0.9);
      const y = 29 + q;
      const end = q > l - 4;
      g.set(x, y, end ? BL[4]! : q % 6 === 2 ? F[4]! : F[3]!);
      g.set(x + 1, y, end ? BL[3]! : q % 5 === 1 ? BL[4]! : F[2]!);
      g.set(x + 2, y, BL[2]!);
    }
    g.set(31 + dx, 29 + l, BL[5]!);
    g.set(31 + dx, 30 + l + 1, BL[3]!);
  }
  // a scourge hanging from a peg: wrapped handle, knotted thongs
  g.set(57, 15, ST[6]!);
  g.set(58, 15, ST[3]!);
  for (let y = 16; y < 26; y++) {
    g.set(57, y, y % 2 ? R[3]! : R[5]!);
    g.set(58, y, y % 2 ? R[2]! : R[3]!);
  }
  for (let k = 0; k < 5; k++) {
    const tx = 55 + k;
    for (let q = 0; q < 14 + (k % 2) * 3; q++) {
      const x = tx + Math.round((q / 16) * (k - 2) * 1.6);
      g.set(x, 26 + q, q % 5 === 4 ? R[5]! : q > 12 ? BL[2]! : R[2]!);
    }
  }
  void T;
  void crackIn;
  void PAL;
  return g;
}
