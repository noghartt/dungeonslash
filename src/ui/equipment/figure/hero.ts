/**
 * The hero of the equipment doll, painted from a `FigureLook` (DOM-free, deterministic, master palette): a body
 * per origin, then every worn piece layered on it (hood or helm, robe / coat / mail / plate, gloves, greaves,
 * boots, belt, necklace and medallion, backpack straps), rarity trims (magic teal, rare gold, cursed violet,
 * relic gilt-and-blood), and the body's damage (a severed limb ends in a bandaged, bleeding stump or its
 * prosthetic; a mangled limb is torn flesh and bone; lost eyes are sockets). Lit by the candles at the feet
 * (warm from below-right) with a cold rim on the upper-left edges, 1 px ink outline.
 *
 * Returns three layers so held items can be slotted between the body and the gripping hands, plus anchors.
 */
import type { ItemBaseId, Rarity } from '../../../data/ids';
import { getItemBase } from '../../../data/items';
import { outline } from '../../../render/pixel/post';
import { PixelBuffer } from '../../../render/pixel/buffer';
import { noise3 } from '../../../render/pixel/prng';
import type { FigureLook, GearLook, LimbLook } from './look';
import { BL, BN, GO, MAT, Painter, RU, S, ST, TE, VI } from './paint';

export const FIG_W = 108;
export const FIG_H = 232;
export const FLOOR_Y = 213;

type P = readonly [number, number];

// --- the skeleton (R = hero's right = viewer's left) ---------------------------------------------------------------
const J = {
  head: [54, 40] as P,
  neckTop: [54, 49] as P,
  neckBot: [54, 58] as P,
  shoulder: { R: [36, 64] as P, L: [72, 64] as P },
  elbow: { R: [31, 100] as P, L: [77, 100] as P },
  wrist: { R: [29, 130] as P, L: [79, 130] as P },
  hand: { R: [29, 137] as P, L: [79, 137] as P },
  hip: { R: [45, 124] as P, L: [63, 124] as P },
  knee: { R: [44, 166] as P, L: [64, 166] as P },
  ankle: { R: [44, 203] as P, L: [64, 203] as P },
  foot: { R: [42, 208] as P, L: [66, 208] as P },
};
const TORSO: P[] = [
  [37, 57],
  [71, 57],
  [77, 65],
  [71, 108],
  [37, 108],
  [31, 65],
];
const PELVIS: P[] = [
  [36, 106],
  [72, 106],
  [73, 128],
  [35, 128],
];
const torsoHalf = (y: number): number => (y < 65 ? 22 : 22 - ((y - 65) / 43) * 5);

// tags
const T = { skin: 1, hair: 2, shirt: 3, trousers: 4, head: 10, chest: 11, chain: 12, hands: 13, legs: 14, feet: 15, belt: 16, jewel: 17, pack: 18, pouch: 19, blood: 20, bandage: 21, prosthetic: 22 } as const;
const SLOT_TAGS: Partial<Record<keyof FigureLook['gear'], number[]>> = { head: [T.head], chest: [T.chest, T.chain], hands: [T.hands], legs: [T.legs], feet: [T.feet] };

export interface Grip {
  /** Where the hand closes, in figure pixels. */
  x: number;
  y: number;
  present: boolean;
}
export interface HeroFigure {
  back: PixelBuffer;
  body: PixelBuffer;
  hands: PixelBuffer;
  grips: { R: Grip; L: Grip };
  beltHook: { x: number; y: number };
}

function kind(base: string, words: string[]): boolean {
  return words.some((w) => base.includes(w));
}

function baseWords(g: GearLook | undefined): string {
  if (!g) return '';
  let name = '';
  try {
    name = getItemBase(g.base as ItemBaseId).name.toLowerCase();
  } catch {
    name = '';
  }
  return `${g.base} ${name}`;
}

function armorValue(g: GearLook): number {
  try {
    return getItemBase(g.base as ItemBaseId).armor?.armor ?? 0;
  } catch {
    return 0;
  }
}

export function trimColour(rarity: Rarity): ((x: number, y: number) => number) | null {
  switch (rarity) {
    case 'magic':
      return () => TE[5]!;
    case 'rare':
      return (x, y) => ((x + y) % 3 === 0 ? GO[6]! : GO[4]!);
    case 'cursed':
      return (x, y) => ((x + y) % 3 === 0 ? VI[6]! : VI[4]!);
    case 'relic':
      return (x, y) => (((x + y) >> 1) % 2 === 0 ? GO[6]! : BL[5]!);
    default:
      return null;
  }
}

function skinOf(origin: string): readonly number[] {
  return origin === 'occultist' ? MAT.fleshPale : origin === 'gravedigger' ? MAT.fleshDirty : MAT.flesh;
}

const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Seeded blood: drops falling below (x, y). */
function drips(p: Painter, x: number, y: number, seed: number, n = 3): void {
  for (let i = 0; i < n; i++) {
    const dx = Math.round((noise3(seed, i, 1) - 0.5) * 4);
    const dy = 3 + Math.floor(noise3(seed, i, 2) * 10) + i * 4;
    p.put(Math.round(x + dx), Math.round(y + dy), BL[4]!, T.blood);
    p.put(Math.round(x + dx), Math.round(y + dy + 1), BL[3]!, T.blood);
  }
}

/** A bandaged stump at `end` of a limb going along a→end: linen wraps, a blood seep, a few drops. */
function stump(p: Painter, a: P, end: P, r: number, seed: number): void {
  const back = lerp(end, a, 0.18);
  p.capsule(back[0], back[1], end[0], end[1], r + 0.6, r + 0.2, MAT.bandage, T.bandage);
  // wraps
  const dx = end[0] - a[0];
  const dy = end[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  for (let k = 0; k < 3; k++) {
    const q = lerp(back, end, k / 3 + 0.1);
    for (let s = -r; s <= r; s++) p.put(Math.round(q[0] - (dy / len) * s), Math.round(q[1] + (dx / len) * s), BN[2]!, T.bandage);
  }
  // seep at the tip, wet glint on the lit side
  p.ellipse(end[0], end[1], r * 0.9, r * 0.6, MAT.blood, T.blood, 0.1);
  p.put(Math.round(end[0] + 1), Math.round(end[1]), BL[6]!, T.blood);
  drips(p, end[0], end[1] + r * 0.4, seed, 3);
}

interface LimbSeg {
  a: P;
  b: P;
  ra: number;
  rb: number;
}

/** Tear a mangled limb: flesh and cloth ripped to blood, a splinter of bone, drops below. */
function mangle(p: Painter, segs: LimbSeg[], seed: number, density: number, bone: boolean): void {
  const { w } = p.buf;
  for (const sg of segs) {
    const x0 = Math.floor(Math.min(sg.a[0], sg.b[0]) - sg.ra - 1);
    const x1 = Math.ceil(Math.max(sg.a[0], sg.b[0]) + sg.ra + 1);
    const y0 = Math.floor(Math.min(sg.a[1], sg.b[1]) - sg.ra - 1);
    const y1 = Math.ceil(Math.max(sg.a[1], sg.b[1]) + sg.ra + 1);
    const dx = sg.b[0] - sg.a[0];
    const dy = sg.b[1] - sg.a[1];
    const len2 = dx * dx + dy * dy || 1;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const t = Math.max(0, Math.min(1, ((x + 0.5 - sg.a[0]) * dx + (y + 0.5 - sg.a[1]) * dy) / len2));
        const r = sg.ra + (sg.rb - sg.ra) * t;
        if (Math.hypot(x + 0.5 - sg.a[0] - dx * t, y + 0.5 - sg.a[1] - dy * t) > r) continue;
        if (!(p.buf.data[y * w + x]! >>> 24)) continue;
        // clumps: low-frequency noise so tears are patches, not salt
        const n = noise3(x >> 1, y >> 1, seed) * 0.7 + noise3(x, y, seed + 1) * 0.3;
        if (n < density) p.put(x, y, n < density * 0.25 ? BL[5]! : n < density * 0.6 ? BL[3]! : BL[2]!, T.blood);
      }
  }
  if (bone && segs[1]) {
    const m = lerp(segs[1].a, segs[1].b, 0.45);
    const q = lerp(segs[1].a, segs[1].b, 0.62);
    p.capsule(m[0] + 1, m[1], q[0] + 1, q[1], 1, 0.8, MAT.bone, T.blood, { bias: 0.2 });
    p.put(Math.round(q[0] + 1), Math.round(q[1] + 1), BL[4]!, T.blood);
  }
  const last = segs[segs.length - 1];
  if (last) drips(p, last.b[0], last.b[1] + last.rb, seed + 7, 4);
}

/** Smears on a hurt part: a few small blood clumps. */
function smear(p: Painter, x0: number, y0: number, x1: number, y1: number, seed: number, density = 0.07): void {
  const { w } = p.buf;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!(p.buf.data[y * w + x]! >>> 24)) continue;
      const n = noise3(x >> 1, y >> 2, seed);
      if (n < density) p.put(x, y, n < density * 0.3 ? BL[4]! : BL[2]!, T.blood);
    }
}

// --- pieces -------------------------------------------------------------------------------------------------------

type ChestStyle = 'none' | 'jerkin' | 'chain' | 'plate' | 'coat' | 'robe' | 'occult';
function chestStyle(g: GearLook | undefined): ChestStyle {
  if (!g) return 'none';
  const w = baseWords(g);
  if (kind(w, ['vestment', 'occult', 'cassock'])) return 'occult';
  if (kind(w, ['robe', 'shroud', 'habit'])) return 'robe';
  if (kind(w, ['coat', 'cloak', 'duster'])) return 'coat';
  if (kind(w, ['chain', 'mail', 'hauberk'])) return 'chain';
  if (kind(w, ['plate', 'cuirass', 'breastplate'])) return 'plate';
  if (kind(w, ['jerkin', 'leather', 'gambeson'])) return 'jerkin';
  return armorValue(g) >= 6 ? 'plate' : 'jerkin';
}

type HeadStyle = 'none' | 'hood' | 'sallet' | 'plague' | 'greathelm' | 'crown';
function headStyle(g: GearLook | undefined): HeadStyle {
  if (!g) return 'none';
  const w = baseWords(g);
  if (kind(w, ['plague', 'beak', 'mask'])) return 'plague';
  if (kind(w, ['greathelm', 'great helm', 'bucket'])) return 'greathelm';
  if (kind(w, ['crown', 'circlet', 'diadem'])) return 'crown';
  if (kind(w, ['hood', 'cowl'])) return 'hood';
  return 'sallet';
}

function sleeveMat(style: ChestStyle): readonly number[] {
  switch (style) {
    case 'chain':
      return MAT.steel;
    case 'plate':
      return MAT.steel;
    case 'coat':
      return MAT.coat;
    case 'robe':
      return MAT.robe;
    case 'occult':
      return MAT.occult;
    default:
      return MAT.linen;
  }
}

function paintChest(p: Painter, style: ChestStyle, seed: number): void {
  const axis = 54;
  // the shirt is always there
  p.body(TORSO, MAT.linen, T.shirt, axis, torsoHalf, -0.05);
  if (style === 'none') {
    // laces of the shirt
    for (let y = 60; y < 74; y += 3) p.put(54, y, S[1]!, T.shirt);
    return;
  }
  const grow = (pts: P[], d: number): P[] => pts.map(([x, y]) => [x + Math.sign(x - axis) * d, y] as P);
  switch (style) {
    case 'jerkin': {
      p.body(grow(TORSO, 1), MAT.leather, T.chest, axis, (y) => torsoHalf(y) + 1, -0.05);
      p.body([[35, 104], [73, 104], [75, 119], [33, 119]], MAT.leather, T.chest, axis, () => 20, 0.15);
      for (let y = 60; y < 104; y++) p.put(54, y, S[1]!, T.chest);
      for (let y = 62; y < 102; y += 4) {
        p.put(53, y, BN[3]!, T.chest);
        p.put(55, y + 1, BN[3]!, T.chest);
      }
      // stitched seams
      for (let y = 64; y < 104; y += 3) {
        p.put(40, y, RU[2]!, T.chest);
        p.put(68, y, RU[2]!, T.chest);
      }
      break;
    }
    case 'chain': {
      p.body(grow(TORSO, 1), MAT.steel, T.chain, axis, (y) => torsoHalf(y) + 1, -0.05, -0.12);
      p.body([[35, 104], [73, 104], [76, 136], [32, 136]], MAT.steel, T.chain, axis, () => 21, 0.15, -0.12);
      // a coif rim at the neck
      p.capsule(44, 58, 64, 58, 3, 3, MAT.steel, T.chain, { bias: -0.05 });
      break;
    }
    case 'plate': {
      p.body([[35, 104], [73, 104], [75, 124], [33, 124]], MAT.steel, T.chest, axis, () => 20, 0.2);
      p.body(grow(TORSO, 1), MAT.steel, T.chest, axis, (y) => torsoHalf(y) + 1, -0.1, 0.05);
      for (let y = 62; y < 100; y++) p.put(54, y, ST[6]!, T.chest);
      for (const y of [94, 100, 106, 112, 118]) for (let x = 34; x <= 74; x++) if (p.tag(x, y) === T.chest) p.put(x, y, ST[2]!, T.chest);
      for (let y = 66; y < 120; y += 8) {
        p.put(36, y, GO[4]!, T.chest);
        p.put(72, y, GO[4]!, T.chest);
      }
      break;
    }
    case 'coat': {
      const skirt: P[] = [[34, 104], [74, 104], [83, 178], [25, 178]];
      p.body(skirt, MAT.coat, T.chest, axis, (y) => 20 + (y - 104) / 8, 0.1);
      p.body(grow(TORSO, 1), MAT.coat, T.chest, axis, (y) => torsoHalf(y) + 1, -0.05);
      // the slit and the fold shadows of the skirt
      for (let y = 110; y < 178; y++) {
        p.put(54, y, S[0]!, T.chest);
        if (y % 2 === 0) p.put(55, y, RU[0]!, T.chest);
      }
      for (let y = 116; y < 178; y += 1) {
        const k = (y - 116) / 62;
        p.put(Math.round(42 - k * 6), y, RU[0]!, T.chest);
        p.put(Math.round(66 + k * 6), y, RU[0]!, T.chest);
      }
      // capelet
      p.body([[29, 57], [79, 57], [84, 78], [24, 78]], MAT.coat, T.chest, axis, (y) => 26 + (y - 57) / 6, -0.15, 0.06);
      for (let x = 25; x <= 83; x++) if (p.tag(x, 79) !== T.chest && p.tag(x, 78) === T.chest) p.put(x, 78, RU[1]!, T.chest);
      // raised collar
      p.buf.fillPolygon([[44, 47], [51, 58], [43, 60]], RU[3]!);
      p.buf.fillPolygon([[64, 47], [57, 58], [65, 60]], RU[2]!);
      for (let y = 84; y < 104; y += 6) p.put(58, y, GO[5]!, T.chest);
      break;
    }
    case 'robe':
    case 'occult': {
      const mat = style === 'robe' ? MAT.robe : MAT.occult;
      const hem: P[] = [];
      for (let x = 86; x >= 22; x -= 4) {
        const ragged = style === 'robe' ? Math.floor(noise3(x, 3, seed) * 7) : 0;
        hem.push([x, 205 - ragged]);
      }
      p.body([[34, 104], [74, 104], ...hem], mat, T.chest, axis, (y) => 20 + (y - 104) / 6, 0.05);
      p.body(grow(TORSO, 1), mat, T.chest, axis, (y) => torsoHalf(y) + 1, -0.05);
      // folds
      for (const fx of [40, 47, 61, 68]) for (let y = 116; y < 200; y++) if (p.tag(fx + Math.round((y - 116) / (fx < 54 ? -14 : 14)), y) === T.chest) p.put(fx + Math.round((y - 116) / (fx < 54 ? -14 : 14)), y, mat[1]!, T.chest);
      if (style === 'occult') {
        // gilt orphrey with sigils down the front
        for (let y = 60; y < 202; y++) {
          p.put(53, y, GO[3]!, T.chest);
          p.put(54, y, GO[4]!, T.chest);
          p.put(55, y, GO[3]!, T.chest);
        }
        for (let y = 70; y < 196; y += 14) {
          p.put(54, y, VI[6]!, T.chest);
          p.put(53, y + 1, GO[5]!, T.chest);
          p.put(55, y + 1, GO[5]!, T.chest);
          p.put(54, y + 2, GO[5]!, T.chest);
        }
        // the hood thrown back behind the neck
        p.ellipse(54, 57, 13, 5, MAT.occult, T.chest, -0.1);
      }
      break;
    }
  }
}

function paintArm(p: Painter, hp: Painter, side: 'R' | 'L', limb: LimbLook, style: ChestStyle, gloves: GearLook | undefined, skin: readonly number[], seed: number): Grip {
  const sh = J.shoulder[side];
  const el = J.elbow[side];
  const wr = J.wrist[side];
  const hd = J.hand[side];
  const sleeve = sleeveMat(style);
  const wide = style === 'robe' || style === 'occult';
  const sleeveTag = style === 'chain' ? T.chain : style === 'none' || style === 'jerkin' ? T.shirt : T.chest;
  const segs: LimbSeg[] = [
    { a: sh, b: el, ra: 6.5, rb: 5.2 },
    { a: el, b: wr, ra: 5.2, rb: 4 },
  ];
  if (limb.state === 'severed') {
    const end = lerp(sh, el, 0.6);
    p.capsule(sh[0], sh[1], el[0], el[1], 6.5, 5.2, sleeve, sleeveTag, { t1: 0.5 });
    if (limb.prosthetic === 'hook_hand') {
      stump(p, sh, end, 5, seed);
      p.capsule(end[0], end[1], wr[0], wr[1], 2.4, 1.8, MAT.steel, T.prosthetic);
      p.capsule(end[0], end[1], end[0] + (wr[0] - end[0]) * 0.25, end[1] + (wr[1] - end[1]) * 0.25, 5.6, 5.2, MAT.darkLeather, T.prosthetic);
      // the hook
      hp.capsule(wr[0], wr[1], wr[0], wr[1] + 9, 1.4, 1.2, MAT.steel, T.prosthetic);
      hp.capsule(wr[0], wr[1] + 9, wr[0] + 3, wr[1] + 12, 1.2, 1.1, MAT.steel, T.prosthetic);
      hp.capsule(wr[0] + 3, wr[1] + 12, wr[0] + 5, wr[1] + 8, 1.1, 0.8, MAT.steel, T.prosthetic);
      return { x: hd[0], y: hd[1], present: true };
    }
    if (limb.prosthetic === 'clockwork_arm') {
      p.capsule(end[0], end[1], el[0], el[1], 5.4, 5, MAT.steel, T.prosthetic);
      p.capsule(el[0], el[1], wr[0], wr[1], 4.6, 3.6, MAT.steel, T.prosthetic, { bias: -0.05 });
      for (const t of [0.2, 0.5, 0.8]) {
        const q = lerp(el, wr, t);
        for (let s = -4; s <= 4; s++) p.put(Math.round(q[0] + s), Math.round(q[1]), GO[4]!, T.prosthetic);
      }
      p.ellipse(el[0], el[1], 3, 3, MAT.gold, T.prosthetic);
      hp.ellipse(hd[0], hd[1], 4.6, 5.4, MAT.steel, T.prosthetic);
      return { x: hd[0], y: hd[1], present: true };
    }
    stump(p, sh, end, 5.4, seed);
    return { x: end[0], y: end[1], present: false };
  }
  // whole (or mangled) arm: sleeve to the forearm, bare wrist, gloves over
  p.capsule(sh[0], sh[1], el[0], el[1], 6.5, 5.2, sleeve, sleeveTag);
  const sleeveEnd = style === 'chain' ? 0.45 : style === 'plate' ? 0.15 : 0.85;
  p.capsule(el[0], el[1], wr[0], wr[1], 5.2, 4, skin, T.skin);
  p.capsule(el[0], el[1], wr[0], wr[1], wide ? 5.4 : 5.4, wide ? 7.5 : 4.4, style === 'plate' ? MAT.linen : sleeve, style === 'plate' ? T.shirt : sleeveTag, { t1: sleeveEnd });
  if (style === 'plate') {
    p.ellipse(sh[0], sh[1] - 1, 9, 7, MAT.steel, T.chest, 0.05);
    for (let k = -6; k <= 6; k++) p.put(Math.round(sh[0] + k), Math.round(sh[1] + 3), ST[2]!, T.chest);
    p.capsule(sh[0], sh[1], el[0], el[1], 7, 6, MAT.steel, T.chest, { t0: 0.35, t1: 0.95 });
    p.ellipse(el[0], el[1], 5, 4, MAT.steel, T.chest, 0.1);
  }
  if (style === 'chain') p.capsule(sh[0], sh[1], el[0], el[1], 7, 6, MAT.steel, T.chain, { t1: 0.3 });
  const gw = baseWords(gloves);
  const gMat = !gloves ? null : kind(gw, ['plate']) ? MAT.steel : kind(gw, ['chain', 'mail']) ? MAT.steel : MAT.darkLeather;
  if (gloves && gMat) {
    const plate = kind(gw, ['plate']);
    p.capsule(el[0], el[1], wr[0], wr[1], plate ? 6 : 5.6, plate ? 5.2 : 4.6, gMat, kind(gw, ['chain']) ? T.chain : T.hands, { t0: plate ? 0.4 : 0.6 });
    if (plate) {
      const q = lerp(el, wr, 0.4);
      for (let s = -6; s <= 6; s++) p.put(Math.round(q[0] + s), Math.round(q[1]), ST[6]!, T.hands);
    }
  }
  // the hand (its own layer: it closes over the held item)
  hp.ellipse(hd[0], hd[1], 4.8, 6.2, gMat ?? skin, gMat ? T.hands : T.skin, 0.05);
  hp.capsule(hd[0] + (side === 'R' ? 3 : -3), hd[1] - 3, hd[0] + (side === 'R' ? 5 : -5), hd[1] + 1, 1.6, 1.4, gMat ?? skin, gMat ? T.hands : T.skin);
  // knuckles
  hp.put(hd[0] - 2, hd[1] - 2, (gMat ?? skin)[1]!, T.skin);
  hp.put(hd[0], hd[1] - 2, (gMat ?? skin)[1]!, T.skin);
  hp.put(hd[0] + 2, hd[1] - 2, (gMat ?? skin)[1]!, T.skin);
  if (limb.state === 'mangled') {
    mangle(p, segs, seed, 0.34, true);
    mangle(hp, [{ a: [hd[0], hd[1] - 4], b: [hd[0], hd[1] + 4], ra: 4.4, rb: 4.4 }], seed + 3, 0.3, false);
  } else if (limb.state === 'hurt') {
    mangle(p, segs, seed, 0.08, false);
  }
  return { x: hd[0], y: hd[1], present: true };
}

function paintLeg(p: Painter, side: 'R' | 'L', limb: LimbLook, legs: GearLook | undefined, feet: GearLook | undefined, trousers: readonly number[], skin: readonly number[], seed: number): void {
  const hip = J.hip[side];
  const kn = J.knee[side];
  const an = J.ankle[side];
  const ft = J.foot[side];
  const segs: LimbSeg[] = [
    { a: hip, b: kn, ra: 8.5, rb: 6.4 },
    { a: kn, b: an, ra: 6.4, rb: 4.4 },
  ];
  if (limb.state === 'severed') {
    const end = lerp(hip, kn, 0.55);
    p.capsule(hip[0], hip[1], kn[0], kn[1], 8.5, 6.4, trousers, T.trousers, { t1: 0.45 });
    if (limb.prosthetic === 'peg_leg') {
      p.capsule(end[0], end[1], hip[0], hip[1], 8.2, 8, MAT.darkLeather, T.prosthetic, { t1: 0.25 });
      p.capsule(end[0], end[1], an[0], FLOOR_Y - 3, 3.2, 2, MAT.wood, T.prosthetic);
      p.capsule(an[0], FLOOR_Y - 5, an[0], FLOOR_Y - 1, 2.2, 2, MAT.iron, T.prosthetic);
      return;
    }
    if (limb.prosthetic === 'iron_leg') {
      p.capsule(end[0], end[1], kn[0], kn[1], 7, 6, MAT.steel, T.prosthetic);
      p.ellipse(kn[0], kn[1], 5, 4, MAT.gold, T.prosthetic);
      p.capsule(kn[0], kn[1], an[0], an[1], 4.5, 3.5, MAT.steel, T.prosthetic);
      p.ellipse(ft[0], ft[1], 7.5, 4, MAT.steel, T.prosthetic);
      return;
    }
    stump(p, hip, end, 7, seed);
    return;
  }
  p.capsule(hip[0], hip[1], kn[0], kn[1], 8.5, 6.4, trousers, T.trousers);
  p.capsule(kn[0], kn[1], an[0], an[1], 6.4, 4.4, trousers, T.trousers);
  const lw = baseWords(legs);
  if (legs) {
    if (kind(lw, ['plate', 'greave']) && kind(lw, ['plate'])) {
      p.capsule(hip[0], hip[1], kn[0], kn[1], 9.2, 7.2, MAT.steel, T.legs, { t0: 0.2 });
      p.ellipse(kn[0], kn[1], 6, 5, MAT.steel, T.legs, 0.1);
      p.capsule(kn[0], kn[1], an[0], an[1], 7, 5, MAT.steel, T.legs, { t0: 0.1 });
      p.put(kn[0], kn[1], GO[4]!, T.legs);
    } else if (kind(lw, ['greave', 'leather'])) {
      p.capsule(kn[0], kn[1], an[0], an[1], 7, 5, MAT.leather, T.legs, { t0: 0.05, t1: 0.85 });
      p.ellipse(kn[0], kn[1], 6, 5, MAT.leather, T.legs, 0.05);
      for (let t = 0.2; t < 0.85; t += 0.22) {
        const q = lerp(kn, an, t);
        for (let s = -5; s <= 5; s++) p.put(Math.round(q[0] + s), Math.round(q[1]), RU[1]!, T.legs);
      }
    }
  }
  // feet
  const fw = baseWords(feet);
  if (!feet) {
    p.ellipse(ft[0], ft[1], 6.5, 3.6, skin, T.skin);
  } else if (kind(fw, ['sabaton', 'iron', 'plate'])) {
    p.capsule(an[0], an[1], kn[0], kn[1], 5.2, 6, MAT.steel, T.feet, { t1: 0.2 });
    p.ellipse(ft[0], ft[1], 7.6, 4.4, MAT.steel, T.feet, 0.05);
    for (const dx of [-4, -1, 2]) p.put(ft[0] + dx, ft[1] - 1, ST[2]!, T.feet);
  } else {
    const tall = kind(fw, ['hunter', 'riding', 'high']) ? 0.5 : 0.18;
    p.capsule(an[0], an[1], kn[0], kn[1], 5.2, 6.4, kind(fw, ['worn']) ? MAT.darkLeather : MAT.leather, T.feet, { t1: tall });
    p.ellipse(ft[0], ft[1], 7.4, 4.2, kind(fw, ['worn']) ? MAT.darkLeather : MAT.leather, T.feet);
    if (tall > 0.3) {
      const q = lerp(an, kn, 0.3);
      p.put(Math.round(q[0]), Math.round(q[1]), GO[5]!, T.feet);
      p.put(Math.round(q[0]) + 1, Math.round(q[1]), GO[3]!, T.feet);
    }
  }
  if (limb.state === 'mangled') mangle(p, segs, seed, 0.34, true);
  else if (limb.state === 'hurt') mangle(p, segs, seed, 0.08, false);
}

function paintHair(p: Painter, origin: string, under: boolean): void {
  const [hx, hy] = J.head;
  if (origin === 'gravedigger') {
    // bald, a scar, stubble
    p.put(hx - 3, hy - 9, BN[3]!, T.skin);
    p.put(hx - 2, hy - 8, BN[3]!, T.skin);
    return;
  }
  const mat = origin === 'templar' ? MAT.hairGrey : origin === 'occultist' ? MAT.hairBlack : MAT.hairBrown;
  if (origin === 'occultist' && !under) {
    // long hair down to the shoulders, behind the face
    p.capsule(hx - 8, hy - 2, hx - 10, hy + 18, 3.2, 2.4, mat, T.hair);
    p.capsule(hx + 8, hy - 2, hx + 10, hy + 18, 3.2, 2.4, mat, T.hair);
  }
  // the cap of hair over the skull
  for (let y = hy - 12; y <= hy - 4; y++)
    for (let x = hx - 10; x <= hx + 10; x++) {
      const nx = (x + 0.5 - hx) / 9.6;
      const ny = (y + 0.5 - hy) / 12;
      if (nx * nx + ny * ny > 1) continue;
      const fringe = origin === 'templar' ? 6 + ((x & 1) ? 1 : 0) : 5 + Math.floor(noise3(x, 9, 4) * 3);
      if (y > hy - 12 + fringe && Math.abs(x - hx) < 7) continue;
      p.put(x, y, mat[Math.min(mat.length - 1, Math.max(0, Math.round((1 - (y - hy + 12) / 10) * (mat.length - 2)) + (x > hx ? 1 : 0)))]!, T.hair);
    }
}

function paintFace(p: Painter, look: FigureLook, skin: readonly number[], shadowed: boolean): void {
  const [hx, hy] = J.head;
  const ey = hy - 1;
  const dark = shadowed ? S[0]! : skin[1]!;
  // brow shadow, nose, mouth
  for (let x = hx - 6; x <= hx + 6; x++) if (x !== hx) p.put(x, ey - 2, skin[shadowed ? 0 : 2]!, T.skin);
  p.put(hx, ey + 2, skin[2]!, T.skin);
  p.put(hx + 1, ey + 3, dark, T.skin);
  for (let x = hx - 2; x <= hx + 2; x++) p.put(x, ey + 6, skin[1]!, T.skin);
  if (look.origin === 'hunter' || look.origin === 'gravedigger') {
    for (let y = ey + 4; y <= ey + 10; y++)
      for (let x = hx - 6; x <= hx + 6; x++) if ((x + y) % 2 === 0 && noise3(x, y, 5) < 0.3 && p.tag(x, y) === T.skin) p.put(x, y, skin[2]!, T.skin);
  }
  const eyeAt = (side: 'R' | 'L'): number => (side === 'R' ? hx - 4 : hx + 3);
  for (const side of ['R', 'L'] as const) {
    const x = eyeAt(side);
    const e = look.eyes[side];
    if (e === 'lost') {
      p.put(x, ey, BL[1]!, T.blood);
      p.put(x + 1, ey, BL[1]!, T.blood);
      p.put(x, ey + 1, BL[2]!, T.blood);
      p.put(x + 1, ey + 1, BL[3]!, T.blood);
      for (let k = 2; k < 6; k++) p.put(x + (k > 3 ? 1 : 0), ey + k, k % 2 ? BL[4]! : BL[3]!, T.blood);
    } else if (e === 'glass') {
      p.put(x, ey, S[1]!, T.skin);
      p.put(x + 1, ey, ST[7]!, T.skin);
    } else if (e === 'eldritch') {
      p.put(x, ey, TE[7]!, T.skin);
      p.put(x + 1, ey, TE[6]!, T.skin);
      p.put(x, ey - 1, TE[4]!, T.skin);
      p.put(x + 1, ey + 1, TE[4]!, T.skin);
    } else {
      p.put(x, ey, shadowed ? S[0]! : S[1]!, T.skin);
      p.put(x + 1, ey, shadowed ? BN[2]! : BN[5]!, T.skin);
      if (e === 'injured') {
        p.put(x - 1, ey, VI[3]!, T.blood);
        p.put(x + 2, ey + 1, VI[3]!, T.blood);
        p.put(x, ey + 1, BL[4]!, T.blood);
      }
    }
  }
}

function paintHead(p: Painter, look: FigureLook, skin: readonly number[], seed: number): void {
  const [hx, hy] = J.head;
  const g = look.gear.head;
  const style = headStyle(g);
  p.capsule(J.neckTop[0], J.neckTop[1], J.neckBot[0], J.neckBot[1], 4.2, 4.6, skin, T.skin, { bias: -0.1 });
  if (style === 'hood') {
    // the hood: a pointed cowl and a short cape, the face in its shadow
    p.capsule(hx, hy - 16, hx, hy - 6, 3, 9, MAT.darkLeather, T.head);
    p.ellipse(hx, hy - 1, 13, 15, MAT.darkLeather, T.head, 0.02);
    p.body([[38, 50], [70, 50], [80, 70], [28, 70]], MAT.darkLeather, T.head, 54, () => 26, -0.2);
    p.ellipse(hx, hy + 1, 7.4, 9.5, skin, T.skin, -0.3);
    paintFace(p, look, skin, true);
    // inner shadow of the cowl over the brow
    for (let x = hx - 7; x <= hx + 7; x++) {
      p.put(x, hy - 7, S[0]!, T.head);
      if (Math.abs(x - hx) < 6) p.put(x, hy - 6, S[1]!, T.head);
    }
    return;
  }
  if (style === 'plague') {
    p.ellipse(hx, hy, 9, 11.5, MAT.darkLeather, T.head);
    p.ellipse(hx - 4, hy - 1, 2.6, 2.6, [TE[1]!, TE[2]!, TE[3]!, TE[4]!], T.head);
    p.ellipse(hx + 4, hy - 1, 2.6, 2.6, [TE[1]!, TE[2]!, TE[3]!, TE[4]!], T.head);
    p.put(hx - 5, hy - 2, TE[6]!, T.head);
    p.put(hx + 3, hy - 2, TE[6]!, T.head);
    p.buf.fillPolygon(
      [
        [hx - 5, hy + 3],
        [hx + 5, hy + 3],
        [hx + 1, hy + 21],
        [hx, hy + 21],
      ],
      (x, y) => (x < hx ? BN[2]! : y > hy + 14 ? BN[4]! : BN[3]!),
    );
    for (let y = hy + 4; y < hy + 20; y += 4) p.put(hx, y, RU[1]!, T.head);
    p.ellipse(hx, hy - 9, 17, 3.5, MAT.darkLeather, T.head, -0.05);
    p.capsule(hx, hy - 20, hx, hy - 11, 7.5, 8.5, MAT.darkLeather, T.head, { flat: 0.4 });
    for (let x = hx - 8; x <= hx + 8; x++) p.put(x, hy - 12, RU[3]!, T.head);
    return;
  }
  if (style === 'greathelm') {
    p.body(
      [
        [hx - 11, hy - 14],
        [hx + 11, hy - 14],
        [hx + 12, hy + 12],
        [hx - 12, hy + 12],
      ],
      MAT.steel,
      T.head,
      hx,
      () => 12,
      -0.05,
    );
    p.ellipse(hx, hy - 14, 11, 3, MAT.steel, T.head, 0.1);
    for (let x = hx - 8; x <= hx + 8; x++) {
      p.put(x, hy - 1, S[0]!, T.head);
      p.put(x, hy, x % 2 ? S[1]! : S[0]!, T.head);
    }
    for (let y = hy - 1; y <= hy + 9; y++) p.put(hx, y, S[0]!, T.head);
    for (const [dx, dy] of [[-6, 5], [-6, 7], [6, 5], [6, 7], [-4, 6], [4, 6]] as const) p.put(hx + dx, hy + dy, S[1]!, T.head);
    for (let y = hy - 13; y <= hy + 11; y += 4) p.put(hx, y, GO[4]!, T.head);
    return;
  }
  // bare head (and the crown / sallet over it)
  if (look.origin === 'occultist') paintHair(p, look.origin, false);
  p.ellipse(hx, hy, 9, 11.5, skin, T.skin);
  p.ellipse(hx - 9, hy + 1, 1.6, 3, skin, T.skin, -0.2);
  p.ellipse(hx + 9, hy + 1, 1.6, 3, skin, T.skin);
  paintFace(p, look, skin, false);
  if (style !== 'sallet') paintHair(p, look.origin, true);
  if (style === 'sallet') {
    for (let y = hy - 13; y <= hy + 1; y++)
      for (let x = hx - 11; x <= hx + 11; x++) {
        const nx = (x + 0.5 - hx) / 10.5;
        const ny = (y + 0.5 - (hy - 2)) / 12;
        if (nx * nx + ny * ny > 1) continue;
        p.put(x, y, MAT.steel[Math.max(1, Math.min(MAT.steel.length - 1, Math.round((nx * 0.4 + 0.5 - ny * 0.4) * 6)))]!, T.head);
      }
    p.capsule(hx - 12, hy + 1, hx - 9, hy + 4, 2, 1.5, MAT.steel, T.head);
    p.capsule(hx + 12, hy + 1, hx + 9, hy + 4, 2, 1.5, MAT.steel, T.head);
    for (let x = hx - 7; x <= hx + 7; x++) p.put(x, hy - 1, S[0]!, T.head);
    p.put(hx - 4, hy - 1, look.eyes.R === 'eldritch' ? TE[7]! : BN[3]!, T.head);
    p.put(hx + 4, hy - 1, look.eyes.L === 'eldritch' ? TE[7]! : BN[3]!, T.head);
    for (let y = hy - 12; y < hy - 2; y++) p.put(hx, y, ST[6]!, T.head);
  }
  if (style === 'crown') {
    p.capsule(hx - 10, hy - 8, hx + 10, hy - 8, 1.8, 1.8, MAT.bone, T.head);
    const eyes = g?.relicId === 'crown_of_ten_thousand_eyes';
    for (let i = 0; i < 7; i++) {
      const x = hx - 9 + i * 3;
      const tall = i % 2 === 0 ? 7 : 4;
      p.capsule(x, hy - 8, x + (i < 3 ? -1 : i > 3 ? 1 : 0), hy - 8 - tall, 1.2, 0.6, MAT.bone, T.head);
      if (eyes) {
        p.put(x, hy - 8, i % 2 ? GO[6]! : TE[6]!, T.head);
        p.put(x, hy - 7, S[0]!, T.head);
      }
    }
  }
  if (look.head === 'hurt') smear(p, hx - 9, hy - 12, hx + 9, hy + 10, seed + 11, 0.05);
}

function paintNeckAndMedallion(p: Painter, look: FigureLook): void {
  const neck = look.gear.neck;
  if (neck) {
    const w = baseWords(neck);
    const bead = kind(w, ['rosary']) ? MAT.bone : kind(w, ['bone']) ? MAT.bone : kind(w, ['silver', 'chain']) ? MAT.steel : MAT.gold;
    const pts: P[] = [];
    for (let t = 0; t <= 1.0001; t += 0.08) {
      pts.push([45 + 9 * t, 59 + 15 * t]);
      pts.push([63 - 9 * t, 59 + 15 * t]);
    }
    for (const [i, [x, y]] of pts.entries()) {
      if (kind(w, ['rosary', 'bone'])) {
        if (i % 2 === 0) p.ellipse(x, y, 1.2, 1.2, bead, T.jewel, 0.2);
      } else p.put(Math.round(x), Math.round(y), i % 2 ? bead[bead.length - 2]! : bead[2]!, T.jewel);
    }
    if (kind(w, ['rosary'])) {
      for (let y = 76; y <= 84; y++) p.put(54, y, GO[4]!, T.jewel);
      for (let x = 51; x <= 57; x++) p.put(x, 78, GO[5]!, T.jewel);
    } else if (kind(w, ['bone'])) {
      p.capsule(52, 76, 56, 83, 1.2, 0.8, MAT.bone, T.jewel);
    } else p.ellipse(54, 77, 1.8, 2.4, MAT.steel, T.jewel, 0.2);
  }
  const med = look.gear.medallion;
  if (med) {
    const w = baseWords(med);
    p.ellipse(54, 90, 4, 4, MAT.gold, T.jewel, 0.1);
    if (kind(w, ['blood'])) {
      p.put(54, 90, BL[6]!, T.jewel);
      p.put(53, 90, BL[4]!, T.jewel);
      p.put(54, 91, BL[3]!, T.jewel);
    } else if (kind(w, ['eye'])) {
      p.put(53, 90, TE[6]!, T.jewel);
      p.put(55, 90, TE[6]!, T.jewel);
      p.put(54, 90, S[0]!, T.jewel);
    } else {
      p.put(54, 88, GO[7]!, T.jewel);
      p.put(54, 90, GO[2]!, T.jewel);
    }
  }
}

function paintBelt(p: Painter, look: FigureLook): void {
  const b = look.gear.belt;
  if (!b) return;
  const w = baseWords(b);
  if (kind(w, ['bandolier'])) {
    p.capsule(36, 62, 70, 110, 2.6, 2.6, MAT.darkLeather, T.belt);
    for (let t = 0.08; t < 1; t += 0.11) {
      const q = lerp([36, 62], [70, 110], t);
      p.put(Math.round(q[0]), Math.round(q[1]) - 1, GO[5]!, T.belt);
      p.put(Math.round(q[0]), Math.round(q[1]), GO[3]!, T.belt);
    }
  }
  const rope = kind(w, ['rope', 'cord']);
  p.body(
    [
      [34, 106],
      [74, 106],
      [74, 112],
      [34, 112],
    ],
    rope ? MAT.robe : MAT.leather,
    T.belt,
    54,
    () => 21,
    0.05,
  );
  if (rope) {
    for (let x = 34; x <= 74; x += 2) p.put(x, 108 + ((x >> 1) % 2), BN[1]!, T.belt);
    p.capsule(52, 112, 50, 124, 1.2, 1, MAT.robe, T.belt);
    p.capsule(56, 112, 58, 122, 1.2, 1, MAT.robe, T.belt);
  } else {
    p.buf.fillRect(51, 104, 6, 10, GO[4]!);
    p.buf.strokeRect(51, 104, 6, 10, GO[2]!);
    p.buf.fillRect(53, 106, 2, 6, S[0]!);
    p.put(52, 105, GO[6]!, T.belt);
    // pouches
    p.ellipse(40, 115, 3.6, 4.2, MAT.darkLeather, T.belt);
    p.put(40, 112, GO[4]!, T.belt);
  }
}

// --- the whole figure ---------------------------------------------------------------------------------------------

export function paintHero(look: FigureLook, seed = 7): HeroFigure {
  const back = new Painter(FIG_W, FIG_H);
  const p = new Painter(FIG_W, FIG_H);
  const hp = new Painter(FIG_W, FIG_H);
  const skin = skinOf(look.origin);
  const chest = chestStyle(look.gear.chest);
  const steelChest = chest === 'plate';
  const steelHead = ['sallet', 'greathelm'].includes(headStyle(look.gear.head));
  const reliefFn = (x: number, y: number, tag: number, nx: number, nz: number): number => {
    const metal = tag === T.chain || tag === T.prosthetic || (tag === T.chest && steelChest) || (tag === T.head && steelHead) || tag === T.legs || tag === T.feet || tag === T.hands;
    if (metal) {
      // a hard specular streak where the surface turns toward the candles, a dark core reflection beside it
      if (nx > 0.25 && nx < 0.5 && nz > 0.6) return 0.3;
      if (nx > -0.15 && nx < 0.05) return -0.12;
      return 0;
    }
    if (tag === T.skin || tag === T.hair || tag === T.jewel || tag === T.blood || tag === T.bandage) return 0;
    // cloth and leather: long vertical folds that waver, a few creases
    const fold = Math.sin(x * 0.8 + Math.sin(y * 0.09 + x * 0.05) * 1.6) * 0.1;
    return fold;
  };
  back.relief = reliefFn;
  p.relief = reliefFn;
  hp.relief = reliefFn;

  // backpack: behind, peeking over the shoulders
  const pack = look.gear.backpack;
  if (pack) {
    const w = baseWords(pack);
    const tall = kind(w, ['reliquary', 'gravedigger']);
    const mat = kind(w, ['reliquary']) ? MAT.wood : MAT.leather;
    back.body(
      [
        [31, tall ? 40 : 52],
        [77, tall ? 40 : 52],
        [80, 104],
        [28, 104],
      ],
      mat,
      T.pack,
      54,
      () => 26,
      -0.3,
      -0.1,
    );
    if (kind(w, ['reliquary'])) {
      for (let y = 40; y < 52; y++) back.put(54, y, GO[4]!, T.pack);
      for (let x = 50; x <= 58; x++) back.put(x, 44, GO[5]!, T.pack);
    }
    if (kind(w, ['gravedigger'])) back.capsule(78, 30, 84, 96, 1.6, 1.6, MAT.wood, T.pack);
  }

  // legs first (the torso and skirts overlap their tops)
  const trousers = look.gear.legs && kind(baseWords(look.gear.legs), ['cloth', 'trouser']) ? MAT.linen : MAT.darkLeather;
  paintLeg(p, 'R', look.legs.R, look.gear.legs, look.gear.feet, trousers, skin, seed + 1);
  paintLeg(p, 'L', look.legs.L, look.gear.legs, look.gear.feet, trousers, skin, seed + 2);
  p.body(PELVIS, trousers, T.trousers, 54, () => 19, 0.1);
  paintChest(p, chest, seed);
  if (look.torso === 'hurt') smear(p, 34, 62, 74, 120, seed + 5, 0.06);
  paintBelt(p, look);
  // pouch at the off-hand hip
  if (look.gear.pouch) {
    p.ellipse(72, 118, 4, 5, MAT.darkLeather, T.pouch);
    p.put(72, 115, GO[5]!, T.pouch);
  }
  paintNeckAndMedallion(p, look);
  // backpack straps over the chest
  if (pack) {
    p.capsule(42, 58, 40, 88, 1.8, 1.8, MAT.darkLeather, T.pack);
    p.capsule(66, 58, 68, 88, 1.8, 1.8, MAT.darkLeather, T.pack);
    p.put(40, 80, GO[4]!, T.pack);
    p.put(68, 80, GO[4]!, T.pack);
  }
  const gripR = paintArm(p, hp, 'R', look.arms.R, chest, look.gear.hands, skin, seed + 3);
  const gripL = paintArm(p, hp, 'L', look.arms.L, chest, look.gear.hands, skin, seed + 4);
  paintHead(p, look, skin, seed + 6);

  // rings on the fingers
  for (const [slot, side] of [
    ['ring1', 'R'],
    ['ring2', 'L'],
  ] as const) {
    const r = look.gear[slot];
    const grip = side === 'R' ? gripR : gripL;
    if (!r || !grip.present || look.arms[side].prosthetic) continue;
    const w = baseWords(r);
    const metal = kind(w, ['iron', 'silver']) ? ST[kind(w, ['silver']) ? 7 : 5]! : kind(w, ['bone']) ? BN[5]! : GO[5]!;
    hp.put(grip.x + (side === 'R' ? 2 : -2), grip.y + 1, metal, T.jewel);
    if (kind(w, ['ruby', 'blood'])) hp.put(grip.x + (side === 'R' ? 2 : -2), grip.y, BL[6]!, T.jewel);
  }

  // rarity trims on the edges of each worn piece
  for (const layer of [p, hp]) {
    for (const [slot, tags] of Object.entries(SLOT_TAGS) as [keyof FigureLook['gear'], number[]][]) {
      const g = look.gear[slot];
      const col = g ? trimColour(g.rarity) : null;
      if (!col) continue;
      for (const t of tags) layer.trim(t, col, slot === 'head' || slot === 'hands' ? 'all' : 'below');
    }
  }
  // mail rings
  {
    const { w, h, data } = p.buf;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (p.tags[y * w + x] !== T.chain) continue;
        if (y % 2 === 0 && (x + (y >> 1)) % 2 === 0) data[y * w + x] = S[1]! >>> 0;
      }
  }

  const steel = new Set<number>(ST.map((c) => c >>> 0));
  const gold = new Set<number>(GO.map((c) => c >>> 0));
  const rimCol = (col: number, tag: number): number | null => {
    if (tag === T.blood) return null;
    if (steel.has(col >>> 0)) return ST[7]!;
    if (gold.has(col >>> 0)) return GO[6]!;
    return TE[3]!;
  };
  for (const layer of [back, p, hp]) {
    layer.rim(rimCol);
    outline(layer.buf);
  }
  return {
    back: back.buf,
    body: p.buf,
    hands: hp.buf,
    grips: { R: gripR, L: gripL },
    beltHook: { x: 70, y: 112 },
  };
}

// --- held items -------------------------------------------------------------------------------------------------

export type HoldMode = 'hold' | 'hang' | 'strap' | 'lean';

/**
 * Where to put a held item's icon (w × h, unrotated) so the hand closes on its grip: the top-left in figure
 * pixels. Long hafts (shovels, polearms) are held high and rest on the floor; blades rise from the fist; lanterns
 * and censers hang; shields are strapped to the forearm; an item the hand cannot use leans against the wall.
 */
export function placeHeld(baseId: string, w: number, h: number, grip: { x: number; y: number }, side: 'R' | 'L', usable: boolean): { x: number; y: number; mode: HoldMode } {
  if (!usable) return { x: side === 'R' ? 2 : FIG_W - w - 2, y: FLOOR_Y + 1 - h, mode: 'lean' };
  let base: ReturnType<typeof getItemBase> | null = null;
  try {
    base = getItemBase(baseId as ItemBaseId);
  } catch {
    base = null;
  }
  const words = `${baseId} ${base?.name.toLowerCase() ?? ''}`;
  if (kind(words, ['lantern', 'censer'])) return { x: Math.round(grip.x - w / 2), y: Math.round(grip.y - 3), mode: 'hang' };
  if (kind(words, ['shield', 'buckler', 'pavise'])) return { x: Math.round(grip.x - w / 2 + (side === 'L' ? 4 : -4)), y: Math.round(grip.y - h / 2 - 12), mode: 'strap' };
  if (w > h) return { x: Math.round(grip.x - w * (side === 'R' ? 0.72 : 0.28)), y: Math.round(grip.y - h * 0.55), mode: 'hold' };
  const t = base?.weapon?.type;
  const long = h >= 5 * 24 || t === 'spear' || t === 'scythe' || t === 'shovel' || kind(words, ['shovel', 'halberd', 'scythe', 'staff']);
  if (long) {
    const top = Math.max(grip.y - h * 0.25, 2);
    return { x: Math.round(grip.x - w / 2), y: Math.round(Math.min(top, FLOOR_Y + 1 - h)), mode: 'hold' };
  }
  if (kind(words, ['grimoire', 'tome', 'catalyst', 'book'])) return { x: Math.round(grip.x - w / 2), y: Math.round(grip.y - h * 0.45), mode: 'hold' };
  return { x: Math.round(grip.x - w / 2), y: Math.round(grip.y - h * 0.8), mode: 'hold' };
}
