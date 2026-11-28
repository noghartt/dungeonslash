// Hero armour visuals: chest (torso, skirt, sleeves, cape), legs, feet and hands for every armour base, plus the
// bare defaults. Drawn by rig parts on the humanoid skeleton; polygons are authored for a 60 px figure and scaled by K.

import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { tone, type Material } from '../../pixel/materials';
import { PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { osc, stepTime, type BoneXf, type RigContext } from '../../pixel/rig';
import type { ItemBaseId } from '../../../data/ids';
import { along, limb, pt } from '../humanoid';

const S = PAL.stone;
const R = PAL.rust;
const B = PAL.bone;
const BL = PAL.blood;
const ST = PAL.steel;
const G = PAL.gold;
const V = PAL.violet;
const F = PAL.flesh;

export const K = 1.5;
const r2 = (p: readonly [number, number]): [number, number] => [Math.round(p[0]), Math.round(p[1])];

export type Texture = 'cloth' | 'leather' | 'mail' | 'plate' | 'linen';

export interface ChestLook {
  torso: Material;
  texture: Texture;
  sleeve: Material;
  sleeveTexture: Texture;
  /** forearm: bare/linen under short sleeves */
  forearm?: Material;
  skirt: 'none' | 'short' | 'coat' | 'robe';
  skirtMat: Material;
  cape?: Material;
  /** gold/bone trim colour along edges */
  trim?: number;
  bandolier?: boolean;
  belt: 'leather' | 'rope' | 'none';
  /** draw a breastplate ridge + faulds */
  plate?: boolean;
  /** lacing down the front */
  lacing?: boolean;
  /** sigils/emblems on the chest */
  emblem?: 'occult' | 'none';
  /** what closes the neck between the shoulders and the jaw */
  collar: Collar;
}

/** shirt: open collar; cowl: draped robe hood; coif: mail; high: upturned coat collar; gorget: plate lames; band: stiff vestment collar */
export type Collar = 'shirt' | 'cowl' | 'coif' | 'high' | 'gorget' | 'band';

const M = (ramp: Material['ramp'], base: number, extra: Partial<Material> = {}): Material => ({ ramp, base, shadow: 1, light: 1, ...extra });

const LINEN = M('bone', 3);
const SHIRT = M('stone', 4);

export const CHEST_LOOKS: Record<string, ChestLook> = {
  none: { torso: SHIRT, texture: 'linen', sleeve: SHIRT, sleeveTexture: 'linen', skirt: 'none', skirtMat: SHIRT, belt: 'leather', collar: 'shirt' },
  tattered_robe: { torso: M('stone', 5), texture: 'cloth', sleeve: M('stone', 5), sleeveTexture: 'cloth', skirt: 'robe', skirtMat: M('stone', 5), belt: 'rope', collar: 'cowl' },
  leather_jerkin: { torso: M('rust', 3), texture: 'leather', sleeve: LINEN, sleeveTexture: 'linen', skirt: 'short', skirtMat: M('rust', 3), belt: 'leather', lacing: true, collar: 'shirt' },
  chainmail: { torso: M('steel', 4), texture: 'mail', sleeve: M('steel', 4), sleeveTexture: 'mail', forearm: M('stone', 3), skirt: 'short', skirtMat: M('steel', 4), belt: 'leather', collar: 'coif' },
  hunter_coat: { torso: M('rust', 2), texture: 'leather', sleeve: M('rust', 2), sleeveTexture: 'leather', skirt: 'coat', skirtMat: M('rust', 2), cape: M('stone', 4), bandolier: true, belt: 'leather', collar: 'high' },
  plate_cuirass: { torso: M('steel', 5, { specular: true, light: 2 }), texture: 'plate', sleeve: M('steel', 4), sleeveTexture: 'mail', forearm: M('steel', 5, { specular: true }), skirt: 'short', skirtMat: M('steel', 4), belt: 'leather', plate: true, collar: 'gorget' },
  occult_vestments: { torso: M('violet', 1, { light: 2 }), texture: 'cloth', sleeve: M('violet', 1, { light: 2 }), sleeveTexture: 'cloth', skirt: 'robe', skirtMat: M('violet', 1, { light: 2 }), trim: G[3]!, belt: 'rope', emblem: 'occult', collar: 'band' },
};

export function chestLook(base?: ItemBaseId): ChestLook {
  return (base && CHEST_LOOKS[base]) || CHEST_LOOKS.none!;
}

/** Surface texture over a material tone. */
export function textured(m: Material, tex: Texture, s: number, x: number, y: number): number {
  switch (tex) {
    case 'mail': {
      // interlocked rings: a 2 px brick of lit and dark pixels
      const ring = ((x + (y % 2)) % 2 === 0) as boolean;
      return tone({ ...m, specular: false }, s + (ring ? 0.35 : -0.35), x, y);
    }
    case 'plate':
      return tone(m, s, x, y);
    case 'cloth':
      return tone({ ...m, soft: true }, s, x, y);
    case 'leather':
      return tone(m, s + (hash3(x, y, 9) % 11 === 0 ? -0.6 : 0), x, y);
    case 'linen':
      return tone({ ...m, soft: true }, s, x, y);
  }
}

// ---- torso -----------------------------------------------------------------------------------------------------

export function drawTorso(g: PixelBuffer, ctx: RigContext, c: ChestLook): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x * K, y * K);
  const body = [P(-6, 2), P(5, 2), P(6, -4), P(5, -10), P(3, -14), P(-2, -15), P(-6, -13), P(-7, -6)];
  g.fillPolygon(body, (x, y) => textured(c.torso, c.texture, (b.x0 - x) * 0.1 + 0.15 + (y < b.y0 - 18 ? 0.3 : 0), x, y));
  const ox = Math.round(b.x0);
  if (c.plate) {
    // breastplate: a lit medial ridge, a dark flank, faulds (lames) at the waist, rivets
    g.line(...r2(P(4, -13)), ...r2(P(5.5, -4)), ST[7]!);
    g.line(...r2(P(3, -13)), ...r2(P(4.5, -4)), ST[6]!);
    g.line(...r2(P(-5.5, -12)), ...r2(P(-6, -3)), ST[2]!);
    for (const yy of [-1, 1]) g.line(...r2(P(-6, yy)), ...r2(P(5.5, yy)), ST[2]!);
    for (const [xx, yy] of [[-4, -12], [3, -2], [-4, -2]] as const) g.plot(...r2(P(xx, yy)), ST[8]!);
  }
  if (c.lacing) {
    for (let i = 0; i < 5; i++) {
      const a = P(4, -12 + i * 2.2);
      g.plot(Math.round(a[0]), Math.round(a[1]), i % 2 ? R[5]! : R[1]!);
      g.plot(Math.round(a[0]) + 1, Math.round(a[1]) + 1, i % 2 ? R[1]! : R[5]!);
    }
  }
  if (c.texture === 'leather' && c.skirt === 'coat') {
    // the hunter coat: dark waistcoat between lapels, brass buttons, a back seam
    g.fillPolygon([P(2, -13), P(5.5, -11), P(5.5, -3), P(3, -5)], S[2]!);
    g.line(...r2(P(2, -13)), ...r2(P(3, -4)), R[3]!);
    for (const yy of [-11, -8.5, -6]) g.plot(...r2(P(4.6, yy)), G[4]!);
    g.line(...r2(P(-5, -11)), ...r2(P(-5.5, 0)), R[1]!);
  }
  if (c.trim !== undefined) {
    g.line(...r2(P(3, -14)), ...r2(P(5.5, 0)), c.trim);
    g.line(...r2(P(-2, -15)), ...r2(P(3, -14)), c.trim);
  }
  if (c.emblem === 'occult') {
    // a stitched eye sigil on the breast
    const e = r2(P(1.5, -9));
    g.hline(e[0] - 2, e[0] + 2, e[1], G[4]!);
    g.plot(e[0] - 3, e[1] + 1, G[3]!);
    g.plot(e[0] + 3, e[1] + 1, G[3]!);
    g.hline(e[0] - 2, e[0] + 2, e[1] + 2, G[4]!);
    g.plot(e[0], e[1] + 1, BL[5]!);
  }
  if (c.bandolier) {
    const a = P(-4, -13);
    const z = P(5, 0);
    g.line(...r2(a), ...r2(z), R[4]!);
    g.line(...r2([a[0], a[1] + 1]), ...r2([z[0], z[1] + 1]), R[2]!);
    for (let i = 1; i < 7; i++) {
      const x = a[0] + ((z[0] - a[0]) * i) / 7;
      const y = a[1] + ((z[1] - a[1]) * i) / 7;
      g.plot(Math.round(x), Math.round(y), ST[7]!);
    }
  }
  // belt
  const bl = P(-6, 0);
  const br = P(5.5, 0);
  if (c.belt === 'leather') {
    g.line(...r2(bl), ...r2(br), R[1]!);
    g.line(...r2([bl[0], bl[1] - 1]), ...r2([br[0], br[1] - 1]), R[3]!);
    const bk = P(3, -0.5);
    g.fillRect(Math.round(bk[0]) - 1, Math.round(bk[1]) - 1, 3, 3, G[4]!);
    g.plot(Math.round(bk[0]) - 1, Math.round(bk[1]) - 1, G[6]!);
  } else if (c.belt === 'rope') {
    g.line(...r2(bl), ...r2(br), B[3]!);
    g.line(...r2([bl[0], bl[1] + 1]), ...r2([br[0], br[1] + 1]), B[1]!);
    const kn = P(3, 0.5);
    g.vline(Math.round(kn[0]), Math.round(kn[1]), Math.round(kn[1]) + 6, B[2]!);
  }
  void ox;
}

/**
 * The collar on the neck bone, between the shoulders and the jaw: no bare stalk of neck shows. Drawn under the head
 * (the jaw overlaps its top row). `b` is the neck bone (joint = top of the torso).
 */
export function drawCollar(g: PixelBuffer, b: BoneXf, c: ChestLook): void {
  const P = (x: number, y: number) => pt(b, x, y);
  const fill = (poly: [number, number][], m: Material, tex: Texture) =>
    g.fillPolygon(poly, (x, y) => textured(m, tex, (b.x0 - x) * 0.12 + (y - b.y0) * -0.06 + 0.1, x, y));
  switch (c.collar) {
    case 'shirt':
      // an open shirt collar: two lit flaps, the throat in shadow between them
      fill([P(-4, 1), P(4, 1), P(3, -3), P(-3, -3)], c.texture === 'leather' ? LINEN : c.torso, 'linen');
      g.line(...r2(P(1, 0)), ...r2(P(2, -3)), F[1]!);
      g.plot(...r2(P(1, -1)), F[0]!);
      g.line(...r2(P(3, 1)), ...r2(P(3, -2)), B[5]!);
      break;
    case 'cowl':
      // the robe's hood fallen to the shoulders: a thick fold ring
      fill([P(-6, 2), P(6, 2), P(5, -2), P(2, -4), P(-3, -4), P(-6, -1)], c.torso, 'cloth');
      g.line(...r2(P(-5, 0)), ...r2(P(4, 0)), tone(c.torso, -1));
      g.line(...r2(P(-4, -3)), ...r2(P(2, -3)), tone(c.torso, 1));
      break;
    case 'coif':
      // mail coif skirt over the shoulders, up to the jaw
      fill([P(-5, 2), P(5, 2), P(4, -4), P(-4, -4)], c.torso, 'mail');
      g.line(...r2(P(-5, 2)), ...r2(P(5, 2)), ST[2]!);
      break;
    case 'high':
      // upturned coat collar, lit lapel edge in front
      fill([P(-5, 1), P(4, 1), P(4, -5), P(1, -3), P(-4, -5)], c.torso, 'leather');
      g.line(...r2(P(4, 0)), ...r2(P(4, -5)), R[4]!);
      g.line(...r2(P(-4, -5)), ...r2(P(-1, -3)), R[3]!);
      break;
    case 'gorget':
      // two plate lames around the neck, a lit ridge on each
      fill([P(-5, 2), P(5, 2), P(4, -3), P(-4, -3)], c.torso, 'plate');
      g.line(...r2(P(-5, 0)), ...r2(P(5, 0)), ST[2]!);
      g.line(...r2(P(-4, -2)), ...r2(P(4, -2)), ST[7]!);
      g.line(...r2(P(-4, 1)), ...r2(P(4, 1)), ST[6]!);
      g.plot(...r2(P(3, -1)), ST[8]!);
      break;
    case 'band':
      // a stiff vestment collar with gold trim at its lip
      fill([P(-4, 1), P(4, 1), P(4, -4), P(-4, -4)], c.torso, 'cloth');
      g.line(...r2(P(-4, -4)), ...r2(P(4, -4)), c.trim ?? G[3]!);
      g.plot(...r2(P(3, -2)), G[5]!);
      break;
  }
}

/** A shoulder cape (hunter coat), ragged hem, swaying. */
export function drawCape(g: PixelBuffer, ctx: RigContext, m: Material): void {
  const b = ctx.xf.torso!;
  const P = (x: number, y: number) => pt(b, x * K, y * K);
  const sway = osc(stepTime(ctx.t, 10), 1500, 0.8, 1.3);
  const pts = [P(-3, -17), P(2, -17), P(5, -15), P(7, -12), P(7, -8), P(5, -7 + sway), P(3, -8), P(1, -6 + sway), P(-2, -7), P(-4, -5 + sway), P(-7, -7), P(-8, -10), P(-7, -14)];
  const minY = Math.min(...pts.map((p) => p[1]));
  const ox = Math.round(b.x0);
  g.fillPolygon(pts, (x, y) => {
    const v = y - minY;
    if (v < 1) return S[7]!;
    if (v < 3) return S[6]!;
    const fx = x - ox;
    if ((fx === -7 || fx === 3) && v > 5) return S[2]!;
    if ((fx === -6 || fx === 4) && v > 5) return S[6]!;
    return tone(m, v < 8 ? 0.2 : -0.2, x, y);
  });
  const cl = P(3.5, -16);
  g.fillRect(Math.round(cl[0]), Math.round(cl[1]), 2, 2, G[4]!);
}

/** Pauldrons for plate (a cupped shoulder plate over the near arm's top). */
export function drawPauldron(g: PixelBuffer, b: BoneXf, back: boolean): void {
  const P = (x: number, y: number) => r2(pt(b, x, y));
  const pts: [number, number][] = [P(-6, 3), P(-5, -2), P(0, -4), P(5, -2), P(6, 3), P(0, 1)];
  g.fillPolygon(pts, (x, y) => tone(M('steel', back ? 4 : 5, { specular: true, light: 2 }), (y < pts[2]![1] + 2 ? 0.8 : -0.2) + (x < pts[2]![0] ? 0.2 : -0.3), x, y));
  g.line(...P(-6, 3), ...P(6, 3), ST[2]!);
  g.plot(...P(-2, -1), ST[8]!);
}

// ---- skirts ----------------------------------------------------------------------------------------------------

export function drawSkirt(g: PixelBuffer, ctx: RigContext, c: ChestLook): void {
  if (c.skirt === 'none') return;
  const { xf, t } = ctx;
  const pel = xf.pelvis!;
  const thF = xf.thighF!;
  const thB = xf.thighB!;
  const shF = xf.shinF!;
  const shB = xf.shinB!;
  const P = (x: number, y: number) => pt(pel, x * K, y * K);
  const sway = osc(stepTime(t, 10), 1700, 1.5, 0.6);
  const sway2 = osc(stepTime(t, 10), 1300, 1.2, 2.1);
  const waistB = P(-5, 0);
  const waistF = P(5, 0);
  let pts: [number, number][];
  if (c.skirt === 'short') {
    // hauberk / jerkin skirt to mid-thigh, split front
    const f = along(thF, 11, 4.5);
    const bk = along(thB, 11, -4);
    pts = [waistB, waistF, [Math.max(waistF[0] + 1, f[0]), f[1]], [f[0] - 3, f[1] + 2], [(f[0] + bk[0]) / 2, Math.max(f[1], bk[1]) + 1], [bk[0] - 1, bk[1] + 2], [bk[0] - 3, bk[1]], P(-6, 4)];
  } else {
    const long = c.skirt === 'robe';
    const [kfx, kfy] = along(shF, long ? 17 : 5, 0);
    const [kbx, kby] = along(shB, long ? 17 : 7, 0);
    const front = along(thF, 9, 5.2);
    pts = [
      waistB,
      waistF,
      [Math.max(waistF[0] + 1, front[0]), front[1]],
      [kfx + (long ? 4 : 5), kfy + 1],
      [kfx - 1, kfy + 4 + sway2 * 0.5],
      [(kfx + kbx) / 2 - 3, Math.max(kfy, kby) + (long ? 2 : 5)],
      [kbx - (long ? 6 : 7) + sway, kby + (long ? 3 : 6)],
      [kbx - (long ? 9 : 12) + sway, kby + 1],
      [P(-6, 5)[0] - 4, P(-6, 5)[1] + 6],
      P(-6, 5),
    ];
  }
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const ox = Math.round(pel.x0);
  const m = c.skirtMat;
  const ragged = c.skirt === 'coat' || c.texture === 'cloth';
  g.fillPolygon(pts, (x, y) => {
    const v = (y - minY) / Math.max(1, maxY - minY);
    if (ragged && y > maxY - 4 && hash3(x - ox, Math.floor((maxY - y) / 2), 77) % 4 === 0) return 0;
    if (c.texture === 'mail') return textured(m, 'mail', 0.2 - v * 0.7, x, y);
    const fold = (x - ox + 42 + Math.floor((y - minY) / 8)) % 7;
    if (fold === 0 && v > 0.15) return tone(m, -1, x, y);
    if (fold === 4 && v > 0.3 && v < 0.88) return tone(m, 0.6, x, y);
    return textured(m, c.texture, 0.3 - v * 0.9, x, y);
  });
  if (c.trim !== undefined) g.line(...r2(waistF), Math.round(pts[3]![0]), Math.round(pts[3]![1]), c.trim);
  if (c.plate) {
    // tassets: two hanging lames
    for (const dy of [3, 6]) g.line(...r2(P(-5, dy)), ...r2(P(6, dy)), ST[2]!);
  }
}

// ---- limbs -----------------------------------------------------------------------------------------------------

export interface LegLook {
  thigh: Material;
  shin: Material;
  texture: Texture;
  knee?: boolean;
}

export const LEG_LOOKS: Record<string, LegLook> = {
  none: { thigh: M('stone', 2), shin: M('stone', 2), texture: 'cloth' },
  cloth_trousers: { thigh: M('stone', 3), shin: M('stone', 3), texture: 'cloth' },
  leather_greaves: { thigh: M('stone', 2), shin: M('rust', 3), texture: 'leather', knee: true },
  plate_greaves: { thigh: M('steel', 4), shin: M('steel', 5, { specular: true, light: 2 }), texture: 'plate', knee: true },
};

export interface FootLook {
  mat: Material;
  /** how far up the shin the boot shaft goes (0..1 from the ankle) */
  shaft: number;
  straps?: boolean;
  plate?: boolean;
  bare?: boolean;
}

export const FOOT_LOOKS: Record<string, FootLook> = {
  none: { mat: M('flesh', 2), shaft: 0, bare: true },
  worn_boots: { mat: M('rust', 1, { light: 1 }), shaft: 0.45 },
  hunter_boots: { mat: M('rust', 1, { light: 2, specular: true }), shaft: 0.85, straps: true },
  iron_sabatons: { mat: M('steel', 4, { specular: true, light: 2 }), shaft: 0.4, plate: true },
};

export interface HandLook {
  mat: Material;
  /** gauntlet cuff over the end of the forearm */
  cuff?: boolean;
  bare?: boolean;
}

export const HAND_LOOKS: Record<string, HandLook> = {
  none: { mat: M('flesh', 3), bare: true },
  leather_gloves: { mat: M('rust', 1) },
  chain_gauntlets: { mat: M('steel', 4), cuff: true },
  plate_gauntlets: { mat: M('steel', 5, { specular: true, light: 2 }), cuff: true },
};

export function legLook(base?: ItemBaseId): LegLook {
  return (base && LEG_LOOKS[base]) || LEG_LOOKS.none!;
}
export function footLook(base?: ItemBaseId): FootLook {
  return (base && FOOT_LOOKS[base]) || FOOT_LOOKS.none!;
}
export function handLook(base?: ItemBaseId): HandLook {
  return (base && HAND_LOOKS[base]) || HAND_LOOKS.none!;
}

/** A sleeve segment with a crease line. */
export function drawSleeve(g: PixelBuffer, b: BoneXf, light: readonly [number, number], r0: number, r1: number, m: Material, tex: Texture, shift: number, crease: number): void {
  const mm = shift ? { ...m, base: m.base + shift } : m;
  const [x0, y0] = along(b, 0);
  const [x1, y1] = along(b, b.len);
  g.capsule(x0, y0, x1, y1, r0, r1, (s, _t, x, y) => textured(mm, tex, s, x, y), light);
  if (tex !== 'mail' && tex !== 'plate') {
    const [cx0, cy0] = along(b, b.len * crease, -r0 + 0.5);
    const [cx1, cy1] = along(b, b.len * crease + 1.5, r0 - 0.5);
    g.line(Math.round(cx0), Math.round(cy0), Math.round(cx1), Math.round(cy1), tone(mm, -1));
  }
}

/** Thigh in trouser/greave material with an optional knee cop. */
export function drawThigh(g: PixelBuffer, b: BoneXf, light: readonly [number, number], l: LegLook, shift: number): void {
  limb(g, b, 4.0, 3.25, shift ? { ...l.thigh, base: l.thigh.base + shift } : l.thigh, light);
  if (l.knee) {
    const [x, y] = along(b, b.len - 1);
    g.fillEllipse(Math.round(x) - 3, Math.round(y) - 3, 6, 5, (px, py) => tone(l.shin, (py < y ? 0.6 : -0.3) + shift * 0.5, px, py));
  }
}

/** Shin: the legging above the boot shaft, the boot below, straps/plates; bare feet show skin. */
export function drawShin(g: PixelBuffer, b: BoneXf, light: readonly [number, number], l: LegLook, f: FootLook, shift: number): void {
  const shaftStart = b.len * (1 - f.shaft);
  const sh = (m: Material) => (shift ? { ...m, base: m.base + shift } : m);
  if (shaftStart > 0.5) limb(g, b, 3.5, 3.0, sh(l.shin), light, 0, 0, shaftStart);
  if (f.shaft > 0) {
    limb(g, b, 3.6, 3.0, sh(f.mat), light, 0, shaftStart, b.len);
    const [x, y] = along(b, shaftStart + 1);
    g.line(Math.round(x) - 4, Math.round(y), Math.round(x) + 4, Math.round(y), tone(sh(f.mat), 1));
    g.line(Math.round(x) - 4, Math.round(y) + 1, Math.round(x) + 4, Math.round(y) + 1, tone(sh(f.mat), -1));
  } else if (f.bare) {
    limb(g, b, 2.6, 2.2, sh(f.mat), light, 0, b.len - 3, b.len);
  }
  if (f.straps) {
    for (const d of [b.len - 6, b.len - 11]) {
      const [sx0, sy0] = along(b, d, -3);
      const [sx1, sy1] = along(b, d, 3);
      g.line(Math.round(sx0), Math.round(sy0), Math.round(sx1), Math.round(sy1), R[0]!);
      const [bx, by] = along(b, d, 2.5);
      g.plot(Math.round(bx), Math.round(by), shift < 0 ? ST[4]! : ST[6]!);
    }
  }
  if (f.plate) {
    for (const d of [b.len - 3, b.len - 6]) {
      const [sx0, sy0] = along(b, d, -3);
      const [sx1, sy1] = along(b, d, 3);
      g.line(Math.round(sx0), Math.round(sy0), Math.round(sx1), Math.round(sy1), ST[2]!);
    }
  }
}

export function drawFoot(g: PixelBuffer, b: BoneXf, light: readonly [number, number], f: FootLook, shift: number): void {
  const m = shift ? { ...f.mat, base: f.mat.base + shift } : f.mat;
  if (f.bare) {
    limb(g, b, 2.0, 1.6, m, light, 0, -1, b.len - 1);
    const [x, y] = along(b, b.len - 1, -1);
    g.plot(Math.round(x), Math.round(y), F[1]!);
    return;
  }
  limb(g, b, 2.75, 2.25, m, light, 0, -1, b.len);
  const [x, y] = along(b, b.len - 0.5, 1);
  g.plot(Math.round(x), Math.round(y), tone(m, 1.5));
  if (f.plate) {
    const [px, py] = along(b, b.len * 0.5, 2);
    g.plot(Math.round(px), Math.round(py), ST[2]!);
  }
}

export function drawHand(g: PixelBuffer, b: BoneXf, light: readonly [number, number], h: HandLook, shift: number): void {
  const m = shift ? { ...h.mat, base: h.mat.base + shift } : h.mat;
  limb(g, b, 2.6, 2.1, m, light, 0, 0, b.len);
  const [kx, ky] = along(b, b.len - 1.5, 1);
  g.plot(Math.round(kx), Math.round(ky), tone(m, 1));
  if (h.cuff) {
    const [x, y] = along(b, -1);
    g.fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 4, (px, py) => tone(m, px < x ? 0.6 : -0.3, px, py));
  } else if (!h.bare) {
    const [x, y] = along(b, 0.5);
    g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 2, tone(m, 1));
  }
}

/** Bloodstains on everything drawn so far (0..1), deterministic per pixel: the fight soaks into the hero. */
export function soak(g: PixelBuffer, amount: number): void {
  if (amount <= 0.01) return;
  g.map((c, x, y) => {
    if (c === PAL.stone[0]) return c; // keep the ink outline
    const n = hash3(x >> 1, y >> 1, 13) / 4294967296;
    if (n > amount * 0.55) return c;
    const lum = (c & 255) + ((c >>> 8) & 255);
    return n < amount * 0.2 ? (lum > 200 ? BL[4]! : BL[2]!) : bayer4(x, y) < 0.5 ? (lum > 220 ? BL[3]! : BL[1]!) : c;
  });
}

export { V as VIOLET };
