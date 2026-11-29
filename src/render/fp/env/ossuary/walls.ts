// Ossuary wall textures (64 × 64, tileable horizontally; the bone wall and the brick also vertically): stacked femur
// heads banded with a skull course, catacomb brick and its base course, a skull niche with a candle, burial loculi,
// a crypt door leaf, an iron gate and a pointed arch opening (see-through), a clustered pillar face.
// Albedo, fully lit, light from the upper left as a gentle bevel only. No outlines on architecture.

import { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { ramp } from '../../../pixel/palette';
import { hash3, noise3, prng } from '../../../pixel/prng';
import { TEX } from '../../types';
import { drawFlame } from '../flame';
import { SKULLS_11, SKULLS_8 } from '../skull';
import {
  B,
  BL,
  crackIn,
  regionMap,
  renderRegions,
  R,
  S,
  SK,
  ST,
  archDist,
  clamp,
  drawBlock,
  drawCrack,
  inPointedArch,
  mod,
  rd,
  texBuf,
  tfbm,
  tnoise,
  wblit,
  wline,
  wset,
} from '../tex';

/** Darken/lighten bone stamps by n steps. */
const dimBone = (n: number) => (c: number) => {
  const i = B.indexOf(c);
  return i >= 0 ? ramp('bone', i + n) : c;
};

// ---- bone wall -------------------------------------------------------------------------------------------------

// Bone ends seen end-on, 7 × 4 (+ the dark gap row under them). Tone codes: * +2, + +1, o 0, - -1, = -2, # void.
const KNOBS = [
  // femoral head: one round ball
  ['.+*+o..', '+*+oo-.', '+ooo--=', '.o--==.'],
  // distal end: two condyles and the notch between them
  ['+*o#+o.', '*+o-+o-', '+oo-oo=', '.o-=-=.'],
  // snapped shaft: a tube with the marrow cavity
  ['.+*+o..', '+o##o-.', '+o##-=.', '.o--==.'],
  // a missing bone: a hole with a deeper bone glimpsed inside
  ['.####..', '######.', '##==##.', '.####..'],
  // humerus head: smaller, set deeper
  ['.......', '..+o-..', '.+oo--.', '..o-=..'],
  // condyles, turned
  ['.+*o+o.', '+*o-+o-', '+o-#o-=', '.o=.-=.'],
] as const;

function femurKnob(g: PixelBuffer, x: number, y: number, kind: number, tone: number): void {
  const rows = KNOBS[kind % KNOBS.length]!;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 7; i++) {
      const ch = rows[j]![i]!;
      if (ch === '.') continue;
      const c = ch === '#' ? (j === 0 ? S[1]! : kind === 3 && j === 2 ? B[1]! : S[1]!) : ramp('bone', tone + ({ '*': 2, '+': 1, o: 0, '-': -1, '=': -2 } as Record<string, number>)[ch]!);
      wset(g, x + i, y + j, c);
    }
  }
}

const BONE_ROWS_TOP = 4;
const BONE_ROWS_BOTTOM = 5;
const KNOB_H = 5;
const KNOB_W = 8;

export function boneWall(seed = 101): PixelBuffer {
  const g = texBuf();
  // the dark between the bones (earth and the gaps of the stack)
  g.fillRect(0, 0, TEX, TEX, (x, y) => (tnoise(x, y, 8, seed) < 0.3 && bayer4(x, y) < 0.5 ? S[3]! : S[2]!));
  const rng = prng(seed);
  const femurRows = (y0: number, rows: number, k0: number) => {
    for (let r = 0; r < rows; r++) {
      const k = k0 + r;
      const y = y0 + r * KNOB_H;
      const stagger = k % 2 ? KNOB_W / 2 : 0;
      for (let i = 0; i < TEX / KNOB_W; i++) {
        const x = i * KNOB_W + stagger + (rng.chance(0.25) ? rng.int(-1, 1) : 0);
        const roll = rng.next();
        const kind = roll < 0.05 ? 3 : roll < 0.11 ? 2 : roll < 0.2 ? 4 : roll < 0.55 ? 0 : roll < 0.85 ? 1 : 5;
        const tone = 3 + (rng.chance(0.3) ? 1 : 0) - (rng.chance(0.15) ? 1 : 0);
        femurKnob(g, x, y + (rng.chance(0.15) ? 1 : 0), kind, tone);
      }
    }
  };
  femurRows(0, BONE_ROWS_TOP, 0);
  // skull course (rows 20..33) on a bed of packed fragments
  const skullTop = BONE_ROWS_TOP * KNOB_H;
  for (let y = skullTop; y < skullTop + 14; y++) for (let x = 0; x < TEX; x++) {
    const n = noise3(x, y, seed + 3);
    wset(g, x, y, n < 0.12 ? B[2]! : n < 0.2 ? B[1]! : y === skullTop ? S[1]! : S[2]!);
  }
  for (let i = 0; i < 5; i++) {
    const x = Math.round((i * TEX) / 5) + rng.int(0, 1);
    const s = SKULLS_11[rng.int(0, SKULLS_11.length - 1)]!;
    const shift = rng.chance(0.4) ? -1 : 0;
    wblit(g, s, x, skullTop + 1 + rng.int(0, 1), dimBone(shift), rng.chance(0.5));
  }
  // shaft course: long bones laid lengthwise under the skulls (rows 34..38)
  const shaftY = skullTop + 14;
  let x = rng.int(0, 7);
  const lens = [18, 15, 17, 14];
  for (const len of lens) {
    const tone = 3 + (rng.chance(0.3) ? 1 : 0);
    const b = (v: number) => ramp('bone', v);
    // the shaft: 3 px at the flared ends, 2 px in the waist, lit top edge
    for (let i = 3; i < len - 4; i++) {
      const waist = i > 5 && i < len - 7;
      if (!waist) wset(g, x + i, shaftY + 1, b(tone + 1));
      wset(g, x + i, shaftY + 2, b(waist ? tone + 1 : tone));
      wset(g, x + i, shaftY + 3, b(tone - 1));
      if (waist && noise3(i, x, seed) < 0.2) wset(g, x + i, shaftY + 2, b(tone + 2));
    }
    // knuckled ends: two condyles, 4 wide, 5 tall
    const end = ['.+o.', '+*o-', '+o-=', '.o-=', '..=.'];
    for (const [ex, flip] of [[x, false], [x + len - 4, true]] as const) {
      for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) {
        const ch = end[j]![flip ? 3 - i : i]!;
        if (ch === '.') continue;
        const d = ({ '*': 2, '+': 1, o: 0, '-': -1, '=': -2 } as Record<string, number>)[ch]!;
        wset(g, ex + i, shaftY + j, b(tone + (flip && d > 0 ? d - 1 : d)));
      }
    }
    x += len;
  }
  femurRows(shaftY + 5, BONE_ROWS_BOTTOM, BONE_ROWS_TOP);
  // An iron keeper holds the packed dead in place. Oxidised back plate, brown rivets and
  // one dented numbered mortuary tag. Let the silhouettes of the skulls stay uninterrupted.
  for (let px=0; px<TEX; px++) {
    g.set(px,43,ST[2]!);g.set(px,44,px%19<3?R[4]!:ST[4]!);g.set(px,45,ST[2]!);
    if(px%15===2){g.set(px,44,ST[6]!);g.set(px+1,45,R[2]!);}
  }
  g.fillRect(13,46,10,5,B[2]!);g.fillRect(14,46,8,3,B[4]!);
  for(const px of [16,18,19,21])g.set(px,47,B[1]!);
  return g;
}

// ---- catacomb brick --------------------------------------------------------------------------------------------

export const BRICK_W = 16;
export const BRICK_H = 8;

/**
 * Catacomb brick: running bond 16 × 8, mortar stone[2], per-brick tone (grey stone and a few tan limestone
 * bricks), chipped corners, spalled faces, cracks and nitre (white salt bloom) seeping from the joints.
 */
export function brickField(g: PixelBuffer, seed: number, y0 = 0, y1 = TEX, opts: { nitre?: number } = {}): void {
  const nitre = opts.nitre ?? 1;
  const cols = TEX / BRICK_W;
  // joints waver: each vertical joint sits 0..2 texels right of its nominal place; a few bricks are halves
  const jit = (row: number, col: number) => hash3(seed, row, mod(col, cols) + 50) % 3;
  const off = (row: number) => (row % 2 ? BRICK_W / 2 : 0);
  const idAt = (x: number, y: number) => {
    const row = Math.floor(mod(y, TEX) / BRICK_H);
    const xx = mod(x - off(row), TEX);
    let col = Math.floor(xx / BRICK_W);
    if (xx - col * BRICK_W < jit(row, col)) col = mod(col - 1, cols);
    const start = col * BRICK_W + jit(row, col);
    const half = hash3(seed, row, col) % 5 === 1 && mod(xx - start, TEX) >= 7 + (hash3(seed, row, col + 9) % 3);
    return row * 32 + col * 2 + (half ? 1 : 0);
  };
  const m = regionMap(TEX, TEX, idAt);
  const tan = (_id: number) => false;
  renderRegions(g, m, {
    tone: (id) => {
      const h = hash3(seed, id, 1);
      return tan(id) ? { ramp: 'bone', base: 1.9 } : { ramp: 'stone', base: 5.6 + ((h >>> 4) % 100) / 100 * 1.3 - 0.65 + (h % 13 === 0 ? -0.6 : 0) };
    },
    joint: (x, y) => (noise3(x, y, seed) < 0.12 ? S[3]! : S[2]!),
    wear: 0.3,
    grain: 6,
    dither: 0.4,
    seed,
    // pits: a few dark pocks with a lit lower lip (hand-placed texture instead of noise)
    extra: (id, x, y) => (noise3(x, y, seed + id) < 0.03 ? -1 : noise3(x, y - 1, seed + id) < 0.03 ? 0.7 : 0),
  }, 0, y0, TEX, y1 - y0);
  // per brick: a worn corner catching the light, spalls, hairline cracks
  for (let row = Math.floor(y0 / BRICK_H); row < Math.ceil(y1 / BRICK_H); row++) {
    for (let col = 0; col < cols; col++) {
      const id = row * 32 + col * 2;
      const h = hash3(seed, id, 1);
      const x = col * BRICK_W + off(row) + jit(row, col);
      const y = row * BRICK_H;
      const isTan = tan(id);
      if (y + 1 < y1 && m[mod(y + 1, TEX) * TEX + mod(x + 1, TEX)] === id) wset(g, x + 1, y + 1, ramp(isTan ? 'bone' : 'stone', isTan ? 4 : 8));
      if (h % 7 === 3 && y + 5 < y1) {
        // spalled face: a flaked hollow, a step darker, shadowed top edge, lit bottom lip
        const sx = x + 3 + ((h >>> 8) % 7);
        const sy = y + 2 + ((h >>> 12) % 2);
        const sw = 3 + ((h >>> 14) % 4);
        for (let k = 0; k < sw; k++) {
          const edge = k === 0 || k === sw - 1;
          wset(g, sx + k, sy, isTan ? B[1]! : S[3]!);
          if (!edge) wset(g, sx + k, sy + 1, isTan ? B[2]! : S[4]!);
          if (!edge) wset(g, sx + k, sy + 2, isTan ? B[3]! : S[7]!);
        }
      }
      if (h % 11 === 5 && y + BRICK_H <= y1) {
        const inside = (px: number, py: number) => m[py * TEX + px] === id && py > mod(y, TEX);
        crackIn(g, x + 4 + ((h >>> 9) % 8), y + 2, 7, Math.PI / 2 + 0.5, h, S[3]!, 0, inside);
      }
    }
  }
  // nitre: pale salt seeping out of some joints and running down the brick face in short streaks, over a faint
  // lighter haze where the wall is wettest
  if (nitre > 0) {
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < TEX; x++) {
        const field = tfbm(x, y, 24, seed + 9, 2) + (y / TEX) * 0.1 * nitre - (1 - nitre) * 0.25;
        if (field < 0.62) continue;
        const c = g.get(x, y);
        const i = S.indexOf(c);
        if (i < 0) continue;
        if (i <= 3) {
          if ((field - 0.62) * 8 > bayer4(x, y)) g.set(x, y, S[6]!);
        } else if ((field - 0.64) * 2.2 > bayer4(x, y)) g.set(x, y, ramp('stone', Math.min(9, i + 1)));
      }
    }
    const rng = prng(seed + 77);
    const streaks = Math.round(10 * nitre);
    for (let k = 0; k < streaks; k++) {
      const x = rng.int(0, TEX - 1);
      const row = rng.int(Math.ceil(y0 / BRICK_H), Math.floor((y1 - 1) / BRICK_H));
      const y = row * BRICK_H;
      if (y < y0 || y >= y1) continue;
      const len = rng.int(2, 6);
      wset(g, x, y, S[8]!);
      if (rng.chance(0.5)) wset(g, x + 1, y, S[7]!);
      for (let q = 1; q <= len && y + q < y1; q++) {
        const c = g.get(mod(x, TEX), y + q);
        const i = S.indexOf(c);
        if (i < 0) continue;
        wset(g, x, y + q, ramp('stone', Math.min(9, i + (q < len - 1 ? 2 : 1))));
      }
    }
  }
}

export function catacombBrick(seed = 201): PixelBuffer {
  const g = texBuf();
  brickField(g, seed);
  return g;
}

/**
 * Base course for the catacomb brick: five courses of brick, a chamfered plinth cap, big plinth blocks with an
 * arched drain culvert (iron bars) and bone grit swept against the foot. Its top joins catacomb_brick.
 */
export function catacombBrickBase(seed = 211): PixelBuffer {
  const g = texBuf();
  brickField(g, seed, 0, 40, { nitre: 0.6 });
  // plinth cap (rows 40..43): lit top, chamfer, shadowed undercut
  for (let x = 0; x < TEX; x++) {
    g.set(x, 40, S[8]!);
    g.set(x, 41, rd('stone', 7 - (tnoise(x, 41, 6, seed) - 0.5) * 0.6, x, 41));
    g.set(x, 42, rd('stone', 6, x, 42, 0.5));
    g.set(x, 43, x % 21 === 0 ? S[2]! : S[4]!);
  }
  // plinth blocks (rows 44..63), two per tile, joints offset
  for (const [bx, bw] of [[9, 31], [40, 33]] as const) {
    for (let k = 0; k < 20; k++) wset(g, bx, 44 + k, S[2]!);
    // drafted margin: a smooth 2 px border around a rough-pointed (rusticated) face
    const base = 5.7 + (bx === 9 ? 0.3 : 0);
    for (let j = 0; j < 20; j++) for (let i = 1; i < bw; i++) {
      const x = bx + i;
      const y = 44 + j;
      const mx = Math.min(i - 1, bw - 1 - i);
      const my = Math.min(j, 19 - j);
      let v: number;
      if (j === 0 || i === 1) v = base + 1.2;
      else if (j === 19 || i === bw - 1) v = base - 1.2;
      else if (mx < 2 || my < 2) v = base + 0.3 + (tnoise(x, y, 6, seed + 3) - 0.5) * 0.5;
      else {
        // rough face: chunky 2-texel clusters, the edge of the boss catches the light / falls in shadow
        const n = noise3(x >> 1, y >> 1, seed + bx) - 0.5;
        v = base - 0.2 + n * 1.1;
        const litEdge = (my === 2 && j < 10) || (mx === 2 && i < bw / 2);
        const darkEdge = (my === 2 && j >= 10) || (mx === 2 && i >= bw / 2);
        if (litEdge) v = base + 1;
        else if (darkEdge) v = base - 1;
      }
      wset(g, x, y, rd('stone', v, x, y, 0.35));
    }
  }
  // rising damp: the foot of the wall is a step darker in a ragged band, with moss in the joints
  for (let y = 50; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const edge = 56 + (tnoise(x, 0, 6, seed + 11) - 0.5) * 10;
    if (y < edge) continue;
    const c = g.get(x, y);
    const i = S.indexOf(c);
    if (i > 3 && (y > edge + 1 || bayer4(x, y) < 0.5)) g.set(x, y, ramp('stone', i - 1));
    if ((c === S[2]! || i === 4) && noise3(x, y, seed + 12) < 0.35) g.set(x, y, noise3(x, y, seed + 13) < 0.5 ? SK[3]! : SK[2]!);
  }
  // drain culvert: a little round-headed opening at the foot, iron bars, dark water stain spilling out
  const cx = 24;
  const top = 50;
  for (let y = top; y < TEX; y++) {
    for (let x = cx - 8; x <= cx + 8; x++) {
      const d = archDist(x, y, cx - 7, cx + 8, top + 7, 0.5);
      if (d < 0) {
        g.set(x, y, y < top + 3 ? S[1]! : S[2]!);
      } else if (d < 2.2) {
        // voussoir ring of the culvert
        const a = Math.atan2(y + 0.5 - (top + 7), x + 0.5 - (cx + 0.5));
        const joint = Math.abs(((a / 0.5) % 1 + 1) % 1 - 0.5) > 0.42;
        g.set(x, y, joint ? S[3]! : d < 1 ? (x < cx ? S[4]! : S[7]!) : S[6]!);
      }
    }
  }
  for (const bx of [cx - 4, cx, cx + 4]) {
    for (let y = top + 1; y < TEX - 1; y++) {
      if (archDist(bx, y, cx - 7, cx + 8, top + 7, 0.5) >= 0) continue;
      g.set(bx, y, noise3(bx, y, seed) < 0.3 ? R[3]! : ST[4]!);
      g.set(bx + 1, y, noise3(bx, y, seed + 1) < 0.3 ? R[2]! : ST[2]!);
    }
  }
  // a slimy stain dribbling from the culvert lip
  for (let y = 44; y < top; y++) for (let x = cx - 3; x <= cx + 4; x++) {
    if (tnoise(x, y, 3, seed + 5) - (top - y) * 0.06 > 0.48 && bayer4(x, y) < 0.6) g.set(x, y, SK[3]!);
  }
  // bone grit swept against the foot: chips, finger bones, a jaw, a small skull
  const rng = prng(seed + 17);
  for (let i = 0; i < 70; i++) {
    const x = rng.int(0, TEX - 1);
    if (Math.abs(x - cx) < 9 && rng.chance(0.7)) continue;
    const y = TEX - 1 - Math.floor(Math.pow(rng.next(), 2.2) * 7);
    const c = rng.pick([B[3]!, B[4]!, B[5]!, B[2]!, B[6]!]);
    wset(g, x, y, c);
    if (rng.chance(0.4)) wset(g, x + 1, y, c === B[6]! ? B[4]! : B[3]!);
    if (rng.chance(0.25)) wset(g, x, y - 1, B[5]!);
  }
  for (let i = 0; i < 6; i++) {
    // finger bones / rib shards lying in the grit
    const x = rng.int(0, TEX - 6);
    if (Math.abs(x - cx) < 10) continue;
    const y = TEX - rng.int(2, 5);
    const len = rng.int(3, 6);
    for (let k = 0; k < len; k++) wset(g, x + k, y - (rng.chance(0.2) ? 1 : 0), k === 0 ? B[6]! : B[4]!);
    for (let k = 0; k < len; k++) wset(g, x + k, y + 1, B[2]!);
  }
  wblit(g, SKULLS_8[1]!, 50, TEX - 8, dimBone(-1));
  wblit(g, SKULLS_8[0]!, 3, TEX - 7, dimBone(-1), true);
  return g;
}

// ---- skull niche -----------------------------------------------------------------------------------------------

/** Flame anchors (texel coordinates) of textures with a candle, for the renderer's lights and animated flames. */
export const OSSUARY_TEX_FLAMES: Record<string, { u: number; v: number; size: number }[]> = {
  skull_niche: [{ u: 32, v: 14, size: 6 }],
};

export function skullNiche(seed = 301): { buf: PixelBuffer; emissive: Uint8Array } {
  const g = texBuf();
  brickField(g, seed, 0, TEX, { nitre: 0.7 });
  const xa = 13;
  const xb = 51;
  const spring = 26;
  const ratio = 0.62;
  const sill = 52;
  // voussoir ring + jambs (cut stone, wedge joints, keystone)
  for (let y = 0; y < sill; y++) {
    for (let x = xa - 6; x < xb + 6; x++) {
      const d = archDist(x, y, xa, xb, spring, ratio);
      if (d < 0 || d >= 5) continue;
      let c: number;
      if (y + 0.5 < spring) {
        const cxx = x < 32 ? xb - (xb - xa) * ratio : xa + (xb - xa) * ratio;
        const a = Math.atan2(y + 0.5 - spring, x + 0.5 - cxx);
        const rad = Math.hypot(y + 0.5 - spring, x + 0.5 - cxx);
        const step = 5 / ((xb - xa) * ratio + 2.5);
        const kk = a / step + 0.5;
        const seg = Math.floor(kk);
        const joint = Math.abs(kk - Math.round(kk)) * step * rad < 0.6;
        const key = Math.abs(x + 0.5 - 32) < 3.5 && y < 10;
        if (joint && !key) c = S[3]!;
        else {
          const tone = (key ? 7.2 : 6.6 + (noise3(seed, seg, 2) - 0.5) * 0.9) + (d < 1.2 ? 0.8 : d > 4 ? -0.8 : 0);
          c = rd('stone', tone + (tnoise(x, y, 4, seed + seg) - 0.5) * 0.6, x, y, 0.6);
        }
      } else {
        // jamb quoins: alternating long and short blocks
        const q = Math.floor((y - spring) / 6);
        const long = q % 2 === 0;
        const w = long ? 5 : 3;
        if ((y - spring) % 6 === 0) c = S[3]!;
        else if (d > w) continue;
        else c = rd('stone', 6.2 + (d < 1.2 ? 0.8 : 0) + (noise3(q, x < 32 ? 1 : 2, seed) - 0.5) * 0.8, x, y, 0.6);
      }
      g.set(x, y, c);
    }
  }
  // keystone carving: a tiny cross
  g.set(32, 3, S[4]!);
  g.set(31, 4, S[4]!);
  g.set(32, 4, S[4]!);
  g.set(33, 4, S[4]!);
  g.set(32, 5, S[4]!);
  // niche interior: small rubble masonry, one to two steps under the wall (it is a recess, not darkness)
  for (let y = 0; y < sill; y++) {
    for (let x = xa; x < xb; x++) {
      if (!inPointedArch(x, y, xa, xb, spring, ratio)) continue;
      const row = Math.floor(y / 5);
      const off = row % 2 ? 4 : 0;
      const joint = y % 5 === 0 || (x + off) % 9 === 0;
      const depth = clamp((y - 4) / 40, 0, 1);
      const reveal = archDist(x, y, xa, xb, spring, ratio) > -2.5;
      let c = joint ? S[2]! : rd('stone', 4.1 + depth * 0.6 + (noise3(row, Math.floor((x + off) / 9), seed) - 0.5) * 0.8, x, y, 0.5);
      // the reveal (the niche's side walls): lit on the right side, shadowed on the left
      if (reveal) c = x < 32 ? S[3]! : S[6]!;
      g.set(x, y, c);
    }
  }
  // sill: projecting slab with a lit top
  for (let x = xa - 4; x < xb + 4; x++) {
    g.set(x, sill, S[8]!);
    g.set(x, sill + 1, rd('stone', 6.5, x, sill + 1));
    g.set(x, sill + 2, S[5]!);
    g.set(x, sill + 3, S[3]!);
  }
  g.set(xa - 4, sill + 1, S[7]!);
  // skull pyramid on the sill: 3, 2, 1
  const rows = [3, 2, 1];
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const sx = Math.round(32 - (n * 10) / 2 + i * 10 - 0.5);
      const sy = sill - 11 - r * 9;
      g.blit(SKULLS_11[(i + r * 2 + 1) % SKULLS_11.length]!, sx, sy, { map: r === 0 ? dimBone(-1) : undefined, flipX: (i + r) % 2 === 1 });
    }
  });
  // candle stub on the top skull, wax running down over the cranium
  const cy = sill - 11 - 2 * 9; // top skull's top
  g.fillRect(31, cy - 5, 3, 5, (x) => (x === 31 ? B[6]! : x === 33 ? B[4]! : B[5]!));
  g.set(30, cy - 1, B[5]!);
  g.set(30, cy, B[5]!);
  g.set(29, cy + 1, B[6]!);
  g.set(34, cy - 2, B[5]!);
  g.set(34, cy, B[5]!);
  g.set(35, cy + 1, B[5]!);
  g.set(35, cy + 2, B[4]!);
  g.set(32, cy - 6, S[1]!); // wick
  const emissive = new Uint8Array(TEX * TEX);
  drawFlame(g, 32, cy - 7, 6, 0, seed, emissive);
  // wax drips over the sill's edge
  for (const [dx, len] of [[-12, 4], [-11, 2], [9, 5], [14, 3]] as const) {
    for (let k = 0; k < len; k++) g.set(32 + dx, sill + 1 + k, k === len - 1 ? B[6]! : B[5]!);
  }
  return { buf: g, emissive };
}

// ---- loculi ----------------------------------------------------------------------------------------------------

/** Burial shelves: two loculi cut in the rock, a shrouded body above, a skeleton and a broken closing slab below. */
export function loculi(seed = 401): PixelBuffer {
  const g = texBuf();
  // the rock face / piers: coarse ashlar
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) g.set(x, y, S[2]!);
  const courses = [0, 9, 18, 28, 36, 45, 55];
  for (let c = 0; c < courses.length; c++) {
    const y0 = courses[c]!;
    const y1 = c + 1 < courses.length ? courses[c + 1]! : TEX;
    const off = c % 2 ? 13 : 0;
    for (const [bx, bw] of [[off, 21], [off + 21, 22], [off + 43, 21]] as const) {
      drawBlock(g, bx + 1, y0 + 1, bw - 1, y1 - y0 - 1, { ramp: 'stone', base: 5.7 + (noise3(c, bx, seed) - 0.5) * 1.1, wear: 0.4, grain: 6, seed: hash3(seed, c, bx), chip: 0.5, joint: S[2]! });
    }
  }
  const x0 = 4;
  const x1 = 60;
  const recess = (y0: number, y1: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const top = y - y0 < 2;
      const side = x - x0 < 2 || x1 - 1 - x < 2;
      let c = rd('stone', 3.6 + (tnoise(x, y, 5, seed) - 0.5) * 0.7, x, y, 0.6);
      if (top) c = S[3]!;
      if (side) c = x < 32 ? S[3]! : S[5]!;
      g.set(x, y, c);
    }
    // sill lip
    for (let x = x0 - 2; x < x1 + 2; x++) {
      g.set(x, y1, S[8]!);
      g.set(x, y1 + 1, S[6]!);
      g.set(x, y1 + 2, S[4]!);
    }
  };
  // upper loculus: a shrouded body, head to the left
  recess(3, 26);
  // the shroud's shadow on the shelf
  for (let x = 8; x < 58; x++) g.set(x, 25, S[2]!);
  // height above the shelf along the body (side view, lying on its back, head to the left)
  const prof: [number, number][] = [[0, 3], [0.02, 7], [0.065, 9.6], [0.11, 8], [0.14, 4.6], [0.19, 9], [0.28, 11], [0.38, 10], [0.48, 8.4], [0.6, 8.2], [0.71, 9.2], [0.84, 6.6], [0.89, 6.8], [0.94, 11.4], [0.98, 10.4], [1, 4]];
  const heightAt = (u: number) => {
    for (let k = 1; k < prof.length; k++) {
      const [u1, h1] = prof[k]!;
      const [u0, h0] = prof[k - 1]!;
      if (u <= u1) return h0 + ((u - u0) / (u1 - u0)) * (h1 - h0);
    }
    return 0;
  };
  for (let y = 10; y < 25; y++) {
    for (let x = 6; x < 59; x++) {
      const u = (x + 0.5 - 6) / 53;
      const top = 25 - heightAt(u);
      if (y + 0.5 < top) continue;
      const depth = (y + 0.5 - top) / (25 - top);
      // linen: lit top, rounded underside, binding strips wound diagonally (not over the head)
      const edgeTop = y + 0.5 - top < 1.2;
      const band = mod(x + y * 0.9, 6) < 1.1 && u > 0.15 && u < 0.93 && !edgeTop && y < 24;
      let v = 4.7 - depth * 2.2 + (tnoise(x * 2, y, 6, seed + 1) - 0.5) * 0.5;
      if (band) v -= 1;
      if (edgeTop) v = 5.6;
      let c = rd('bone', v, x, y, 0.4);
      // cords at the neck, waist, knees and ankles
      const cord = [0.135, 0.48, 0.7, 0.875].some((k) => Math.abs(u - k) < 0.011);
      if (cord && !edgeTop) c = R[2]!;
      // old seepage soaked through the linen: under the face, a band at the waist
      const stain = tnoise(x, y, 3, seed + 2);
      if ((u < 0.12 && depth > 0.55 && stain > 0.45) || (u > 0.44 && u < 0.52 && depth > 0.6 && stain > 0.5)) c = depth > 0.8 ? R[2]! : R[3]!;
      g.set(x, y, c);
    }
  }
  // the nose and brow pressing through the cloth
  g.set(6, 20, B[4]!);
  g.set(7, 19, B[2]!);
  g.set(10, 17, B[2]!);
  // lower loculus: a skeleton among dust, the closing slab broken and leaning
  recess(32, 55);
  const rng = prng(seed + 3);
  // dust and bone grit on the shelf
  for (let x = x0 + 1; x < x1 - 1; x++) {
    if (rng.chance(0.6)) g.set(x, 54, rng.pick([B[2]!, B[3]!, S[5]!]));
    if (rng.chance(0.2)) g.set(x, 53, rng.pick([B[3]!, B[4]!]));
  }
  // remains pushed into a heap: long bones crossing, a jaw, ribs, two skulls
  const bone = (x0: number, y0: number, x1: number, y1: number, t: number) => {
    g.line(x0, y0, x1, y1, ramp('bone', t));
    g.line(x0, y0 + 1, x1, y1 + 1, ramp('bone', t - 2));
    g.set(x0, y0 - 1, ramp('bone', t + 1));
    g.set(x0 - 1, y0, ramp('bone', t + 1));
    g.set(x1, y1 - 1, ramp('bone', t));
    g.set(x1 + 1, y1, ramp('bone', t - 1));
  };
  bone(9, 52, 30, 50, 4);
  bone(14, 49, 33, 53, 3);
  bone(22, 46, 40, 52, 4);
  bone(27, 53, 44, 51, 5);
  bone(34, 47, 46, 53, 3);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) g.set(17 + i * 3 + Math.round(k * 0.6), 46 + k - Math.round(Math.sin((k / 5) * Math.PI) * 2), k < 2 ? B[5]! : B[3]!);
  g.blit(SKULLS_8[1]!, 6, 44, { map: dimBone(-1) });
  g.blit(SKULLS_8[0]!, 30, 40, { map: dimBone(-2), flipX: true });
  // a jaw lying on the shelf
  g.hline(39, 43, 53, B[4]!);
  g.set(38, 52, B[4]!);
  g.set(44, 52, B[3]!);
  g.set(40, 52, B[6]!);
  // broken closing slab leaning across the right end, carved letters and a crack
  const slab: [number, number][] = [
    [47, 33],
    [60, 33],
    [60, 55],
    [51, 55],
    [49, 48],
    [52, 43],
    [48, 39],
  ];
  const inSlab = (x: number, y: number) => {
    let inside = false;
    for (let i = 0, j = slab.length - 1; i < slab.length; j = i++) {
      const [xi, yi] = slab[i]!;
      const [xj, yj] = slab[j]!;
      if (yi > y + 0.5 !== yj > y + 0.5 && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  for (let y = 33; y < 55; y++) for (let x = 46; x < 60; x++) {
    if (!inSlab(x, y)) continue;
    const edgeL = !inSlab(x - 1, y);
    let c = rd('stone', 7.2 - (y - 33) / 40 + (tnoise(x, y, 4, seed + 7) - 0.5) * 0.5, x, y, 0.4);
    if (edgeL) c = S[9]!; // the broken edge catches the light
    else if (y === 33) c = S[9]!;
    else if (x === 59 || y === 54) c = S[5]!;
    else if ((x === 57 || y === 35) && x > 52 && y < 52) c = S[5]!; // incised border
    g.set(x, y, c);
  }
  // inscription: three worn lines of letters
  for (const [ly, lx0, n] of [[38, 54, 2], [42, 53, 3], [46, 53, 3], [50, 54, 2]] as const) {
    for (let k = 0; k < n; k++) {
      const lx = lx0 + k * 2;
      g.set(lx, ly, S[4]!);
      if ((k + ly) % 3) g.set(lx, ly + 1, S[4]!);
    }
  }
  drawCrack(g, 59, 34, 8, Math.PI * 0.7, seed, S[4]!, 0, (x, y) => inSlab(x, y) && x < 59);
  return g;
}

// ---- crypt door ------------------------------------------------------------------------------------------------

/** Iron-banded oak door leaf (the whole 64 × 64): planks, strap hinges, studs, a barred grille, a ring pull. */
export function cryptDoor(seed = 501): PixelBuffer {
  const g = texBuf();
  const planks = [11, 10, 11, 10, 11, 11];
  let px = 0;
  planks.forEach((w, p) => {
    const base = 3.9 + (noise3(p, seed, 1) - 0.5) * 0.9;
    for (let y = 0; y < TEX; y++) {
      for (let i = 0; i < w; i++) {
        const x = px + i;
        // vertical grain: long streaks + a few darker lines
        const grain = tnoise(x * 4, y / 3, 6, seed + p, TEX * 4, TEX) - 0.5;
        let v = base + grain * 0.9 + (noise3(x, p, seed) < 0.18 ? -0.7 : 0);
        if (i === 0) v += 1;
        if (i === w - 1) v = 1.3;
        if (y > 56) v -= (y - 56) * 0.12; // the foot of the door, damp and scuffed
        g.set(x, y, rd('rust', v, x, y, 0.55));
      }
    }
    // a knot
    const ky = 14 + ((hash3(p, seed, 3) % 34) | 0);
    if (p % 2 === 0) {
      const kx = px + 3 + (hash3(p, seed, 4) % 4);
      g.set(kx, ky, R[2]!);
      g.set(kx + 1, ky, R[1]!);
      g.set(kx, ky + 1, R[1]!);
      g.set(kx + 1, ky + 1, R[2]!);
      g.set(kx - 1, ky - 1, R[5]!);
      g.set(kx, ky - 2, R[3]!);
      g.set(kx + 1, ky + 3, R[3]!);
    }
    px += w;
  });
  // iron straps with fleur ends and hinge knuckles at the left
  // a band of dark wood shadow under each strap (it stands proud of the planks)
  const strap = (y: number, len: number) => {
    for (let x = 0; x < len; x++) {
      // taper into a spear point over the last 8 texels
      const tip = len - x;
      const half = tip < 8 ? Math.max(0, Math.floor(tip / 3)) : 2;
      for (let k = -half; k <= half; k++) {
        const yy = y + 2 + k;
        const rust = tnoise(x, yy, 4, seed + 9) > 0.64;
        const tone = k === -half ? 6 : k === half ? 2 : k < 0 ? 5 : 4;
        g.set(x, yy, rust && k > -half ? (k === half ? R[2]! : R[4]!) : ST[tone]!);
      }
      if (half === 2 && x % 7 === 3 && x < len - 9) {
        // stud: a lit dome proud of the strap
        g.set(x, y + 1, ST[7]!);
        g.set(x + 1, y + 1, ST[5]!);
        g.set(x, y + 2, ST[6]!);
        g.set(x + 1, y + 2, ST[4]!);
        g.set(x + 1, y + 3, ST[2]!);
      }
      g.set(x, y + 3 + half, R[1]!); // cast shadow on the wood
    }
    // rust bleeding down from the strap
    for (let k = 0; k < 5; k++) {
      const rx = 6 + ((hash3(y, k, seed) % (len - 14)) | 0);
      const rl = 2 + (hash3(y, k, seed + 1) % 5);
      for (let q = 0; q < rl; q++) g.set(rx, y + 6 + q, q < rl - 1 ? R[4]! : R[3]!);
    }
    // hinge knuckle (pintle side)
    g.fillRect(0, y - 1, 2, 7, (x, yy) => (x === 0 ? ST[6]! : yy === y + 5 ? ST[2]! : ST[4]!));
    g.set(1, y + 2, ST[2]!);
  };
  strap(4, 58);
  strap(29, 40);
  strap(52, 58);
  // claw marks gouged low in the planks (something wanted out): four parallel raking strokes
  for (let k = 0; k < 4; k++) {
    const len = 14 - Math.round(Math.abs(k - 1.5) * 2);
    for (let q = 0; q < len; q++) {
      const x = 5 + k * 4 + Math.round(q * 0.45);
      const y = 36 + q + Math.round(Math.abs(k - 1.5));
      g.set(x, y, R[1]!);
      if (q > 0 && q < len - 1) g.set(x + 1, y, q < 3 ? R[6]! : R[5]!);
    }
  }
  // barred grille (judas window): dark behind, three bars
  const gx = 25;
  const gy = 12;
  g.fillRect(gx, gy, 14, 12, ST[3]!);
  g.strokeRect(gx, gy, 14, 12, ST[2]!);
  g.hline(gx, gx + 13, gy, ST[5]!);
  g.vline(gx, gy, gy + 11, ST[5]!);
  g.fillRect(gx + 2, gy + 2, 10, 8, (x, y) => (y === gy + 2 ? S[2]! : S[1]!));
  for (const bx of [gx + 4, gx + 7, gx + 10]) {
    g.vline(bx, gy + 2, gy + 9, ST[5]!);
    g.vline(bx + 1, gy + 2, gy + 9, ST[3]!);
  }
  g.hline(gx + 2, gx + 11, gy + 6, ST[3]!);
  for (const [cx, cy] of [[gx + 1, gy + 1], [gx + 12, gy + 1], [gx + 1, gy + 10], [gx + 12, gy + 10]] as const) g.set(cx, cy, ST[7]!);
  // keyhole escutcheon
  const ex = 47;
  const ey = 18;
  g.fillRect(ex - 2, ey, 5, 8, (x, y) => (x === ex - 2 || y === ey ? ST[5]! : x === ex + 2 || y === ey + 7 ? ST[2]! : ST[4]!));
  g.set(ex, ey + 2, S[0]!);
  g.set(ex, ey + 3, S[0]!);
  g.set(ex, ey + 4, S[1]!);
  g.set(ex - 1, ey + 2, S[1]!);
  // ring pull hanging from a skull-faced boss
  const bx = 47;
  const by = 38;
  g.fillEllipse(bx - 3, by - 3, 7, 7, (x, y) => (x + y < bx + by - 2 ? ST[6]! : x + y > bx + by + 2 ? ST[2]! : ST[4]!));
  g.set(bx - 1, by - 1, S[1]!);
  g.set(bx + 1, by - 1, S[1]!);
  g.set(bx, by + 1, ST[2]!);
  g.set(bx - 1, by + 2, ST[3]!);
  g.set(bx + 1, by + 2, ST[3]!);
  const rcy = by + 8;
  for (let a = 0; a < 64; a++) {
    const t = (a / 64) * Math.PI * 2;
    const rx = Math.round(bx + Math.cos(t) * 5);
    const ry = Math.round(rcy + Math.sin(t) * 5);
    const lit = Math.cos(t) + Math.sin(t) < -0.3;
    const dark = Math.cos(t) + Math.sin(t) > 0.6;
    g.set(rx, ry, lit ? ST[7]! : dark ? ST[2]! : ST[4]!);
  }
  // the ring's shadow on the wood, a worn patch where hands grip it
  for (let a = 0; a < 32; a++) {
    const t = (a / 32) * Math.PI;
    const rx = Math.round(bx + 1 + Math.cos(t) * 5);
    const ry = Math.round(rcy + 1 + Math.sin(t) * 5);
    const c = g.get(rx, ry);
    if (R.includes(c)) g.set(rx, ry, R[1]!);
  }
  // scattered nail heads on the planks
  const rng = prng(seed + 5);
  for (let i = 0; i < 10; i++) {
    const x = rng.int(2, 54);
    const y = rng.int(12, 52);
    if (Math.abs(y - 30) < 4 || (x > gx - 2 && x < gx + 16 && y < gy + 14)) continue;
    g.set(x, y, ST[5]!);
    g.set(x + 1, y + 1, R[1]!);
  }
  return g;
}

// ---- iron gate -------------------------------------------------------------------------------------------------

/** See-through iron gate: bars with spear finials, rails with rivets, quatrefoil rings, dog bars, rust. */
export function ironGate(seed = 601): PixelBuffer {
  const g = texBuf();
  // rust: patches that bloom around joints and creep down the bars (not whole bars)
  const rustAt = (x: number, y: number) => {
    // rust collects just under the rails (water sits on them) and runs down
    const below = [11, 39, 61].map((j) => y - j).filter((d) => d >= 0 && d < 7);
    const boost = below.length ? (7 - Math.min(...below)) * 0.035 : 0;
    return noise3(Math.floor(x / 2), Math.floor(y / 3), seed) * 0.45 + tnoise(x, y, 5, seed + 1) * 0.45 + boost;
  };
  const rust = (x: number, y: number, base: number, lit: boolean) => {
    const r = rustAt(x, y);
    if (r > 0.74) return lit ? R[5]! : R[3]!;
    if (r > 0.66) return lit ? R[4]! : R[2]!;
    return ST[base]!;
  };
  const bar = (x: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) {
      g.set(x, y, rust(x, y, 6, true));
      g.set(x + 1, y, rust(x + 1, y, 3, false));
    }
  };
  // main bars
  for (let i = 0; i < 8; i++) {
    const x = 3 + i * 8;
    bar(x, 6, TEX - 1);
    // spear finial
    g.set(x, 0, ST[7]!);
    g.set(x + 1, 0, ST[5]!);
    g.set(x - 1, 1, ST[6]!);
    g.set(x, 1, ST[7]!);
    g.set(x + 1, 1, ST[5]!);
    g.set(x + 2, 1, ST[3]!);
    g.hline(x - 1, x + 2, 2, ST[5]!);
    g.set(x + 2, 2, ST[3]!);
    g.set(x - 1, 3, ST[4]!);
    g.set(x + 2, 3, ST[2]!);
    g.set(x, 3, ST[6]!);
    g.set(x + 1, 3, ST[4]!);
    g.set(x, 4, ST[6]!);
    g.set(x + 1, 4, ST[3]!);
    g.hline(x - 1, x + 2, 5, ST[4]!); // collar
    g.set(x - 1, 5, ST[6]!);
  }
  // rails: top, middle, bottom
  const rail = (y: number) => {
    for (let x = 0; x < TEX; x++) {
      const r = noise3(x >> 1, y, seed + 5) < 0.12;
      g.set(x, y, ST[6]!);
      g.set(x, y + 1, r ? R[3]! : ST[4]!);
      g.set(x, y + 2, ST[2]!);
    }
    for (let i = 0; i < 8; i++) {
      const x = 3 + i * 8;
      g.set(x, y + 1, ST[7]!);
      g.set(x + 1, y + 1, ST[5]!);
      // rust bleeding from the rivet
      if (noise3(i, y, seed) < 0.5) {
        g.set(x + 1, y + 3, R[3]!);
        g.set(x + 1, y + 4, R[2]!);
      }
    }
  };
  rail(8);
  rail(36);
  rail(58);
  // a second, thin rail under the top one and a frieze of rings between them
  for (let x = 0; x < TEX; x++) {
    g.set(x, 20, ST[5]!);
    g.set(x, 21, ST[2]!);
  }
  for (let i = 0; i < 8; i++) {
    const cx = 7.5 + i * 8;
    const cy = 15.5;
    for (let y = 11; y < 20; y++) for (let x = Math.floor(cx - 4); x <= cx + 4; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d < 2.4 || d > 3.6) continue;
      const lit = (x + 0.5 - cx) + (y + 0.5 - cy) < 0;
      g.set(x, y, lit ? ST[6]! : ST[3]!);
    }
  }
  // dog bars: short spear-tipped bars between the main ones above the bottom rail
  for (let i = 0; i < 8; i++) {
    const x = 7 + i * 8;
    bar(x, 50, 57);
    g.set(x, 47, ST[7]!);
    g.set(x, 48, ST[6]!);
    g.set(x + 1, 48, ST[4]!);
    g.set(x - 1, 49, ST[5]!);
    g.set(x, 49, ST[6]!);
    g.set(x + 1, 49, ST[4]!);
    g.set(x + 2, 49, ST[3]!);
  }
  // a bar bent by something forcing its way through
  for (let y = 38; y < 47; y++) {
    const x = 35 + Math.round(Math.sin(((y - 38) / 9) * Math.PI) * 2);
    g.set(35, y, 0);
    g.set(36, y, 0);
    g.set(x, y, rust(x, y, 6, true));
    g.set(x + 1, y, rust(x + 1, y, 3, false));
  }
  // feet: bars set in lead, a bent bar
  for (let i = 0; i < 8; i++) {
    const x = 3 + i * 8;
    g.set(x, 61, ST[4]!);
    g.set(x + 1, 61, ST[2]!);
  }
  return g;
}

// ---- arch opening ----------------------------------------------------------------------------------------------

/** A pointed arch in catacomb brick: voussoirs with a keystone, quoined jambs, a visible reveal; inside is clear. */
export function archOpening(seed = 701): PixelBuffer {
  const g = texBuf();
  brickField(g, seed, 0, TEX, { nitre: 0.4 });
  const xa = 14;
  const xb = 50;
  const spring = 28;
  const ratio = 0.62;
  const band = 6;
  const r = (xb - xa) * ratio;
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const d = archDist(x, y, xa, xb, spring, ratio);
      // hood moulding over the voussoirs: a lit roll and the shadow line under it
      if (y + 0.5 < spring + 1 && d >= band && d < band + 2) {
        g.set(x, y, d < band + 1 ? S[3]! : S[7]!);
        continue;
      }
      if (d < 0) {
        // the reveal: the arch's thickness seen inside the opening, lit on the right, shadowed on the left
        if (d > -3) {
          const right = x >= 32;
          const c = right ? rd('stone', 7.2 + (tnoise(x, y, 4, seed) - 0.5) * 0.6, x, y, 0.5) : rd('stone', 4.2, x, y, 0.5);
          g.set(x, y, d > -1 ? (right ? S[8]! : S[4]!) : c);
        } else g.set(x, y, 0);
        continue;
      }
      if (d >= band) continue;
      if (y + 0.5 < spring) {
        const cx = x < 32 ? xb - r : xa + r;
        const a = Math.atan2(y + 0.5 - spring, x + 0.5 - cx);
        const rad = Math.hypot(y + 0.5 - spring, x + 0.5 - cx);
        const step = 5.2 / (r + band / 2);
        const kk = a / step + 0.5;
        const seg = Math.floor(kk);
        const joint = Math.abs(kk - Math.round(kk)) * step * rad < 0.6;
        const key = Math.abs(x + 0.5 - 32) < 3 && y < spring - 14;
        let c: number;
        if (key) c = d > band - 1.2 ? S[6]! : rd('stone', 7.4 + (d < 1.2 ? 0.8 : 0), x, y, 0.4);
        else if (joint) c = S[3]!;
        else c = rd('stone', 7 + (noise3(seed, seg, x < 32 ? 1 : 2) - 0.5) * 0.9 + (d < 1.2 ? 1 : d > band - 1.2 ? -1.2 : 0) + (tnoise(x, y, 3, seed + seg) - 0.5) * 0.5, x, y, 0.4);
        g.set(x, y, c);
      } else {
        const q = Math.floor((y - spring) / 6);
        const w = q % 2 === 0 ? band : band - 2;
        if (d >= w) continue;
        if ((y - spring) % 6 === 0) {
          g.set(x, y, S[2]!);
          continue;
        }
        g.set(x, y, rd('stone', 7 + (noise3(q, x < 32 ? 1 : 2, seed) - 0.5) * 0.9 + (d < 1.2 ? 1 : d > w - 1.2 ? -1.2 : 0) + (tnoise(x, y, 3, seed + q) - 0.5) * 0.5, x, y, 0.4));
      }
    }
  }
  // impost blocks at the springing: a small projecting moulding
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? xa - band - 1 : xb - 2;
    for (let x = x0; x < x0 + band + 3; x++) {
      g.set(x, spring - 1, S[8]!);
      g.set(x, spring, S[6]!);
      g.set(x, spring + 1, S[3]!);
    }
  }
  return g;
}

// ---- pillar ----------------------------------------------------------------------------------------------------

/** Stepped cylinder shading lit from the left (u 0..1 across the shaft): edge, highlight, lit, mid, core, reflected. */
function cyl(u: number, base: number): number {
  if (u < 0.1) return base + 0.8;
  if (u < 0.3) return base + 2;
  if (u < 0.52) return base + 1;
  if (u < 0.78) return base;
  if (u < 0.92) return base - 1;
  return base - 0.4;
}

/**
 * Ossuary pillar face: two round colonnettes framing a sunken panel of stacked skulls between upright femurs,
 * a crocketed capital and a moulded base (one tile = floor to vault of a 1.0 Ossuary wall).
 */
export function pillar(seed = 801): PixelBuffer {
  const g = texBuf();
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      let v: number;
      if (x === 0) v = 8;
      else if (x === 1) v = 6;
      else if (x < 12) v = cyl((x - 2 + 0.5) / 10, 5);
      else if (x === 12) v = 3;
      else if (x === 13) v = 2;
      else if (x < 50) {
        // the pier face around the panel: flat, a lit left arris
        v = x === 14 ? 7.5 : 6 + (tnoise(x, y, 5, seed) - 0.5) * 0.7;
      } else if (x === 50) v = 2;
      else if (x === 51) v = 3;
      else if (x < 62) v = cyl((x - 52 + 0.5) / 10, 4.6);
      else v = x === 62 ? 3.5 : 3;
      g.set(x, y, rd('stone', v + (x >= 2 && x < 12 || x >= 52 && x < 62 ? (tnoise(x, y, 8, seed + 3) - 0.5) * 0.3 : 0), x, y, 0.3));
    }
  }
  // sunken panel: dark packed bone fragments, the reveal lit on the right, shadowed on the left/top
  const px0 = 18;
  const px1 = 46;
  const py0 = 14;
  const py1 = 50;
  for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) {
    let c: number;
    if (y === py0 || x === px0) c = S[3]!;
    else if (x === px1 - 1) c = S[7]!;
    else if (y === py1 - 1) c = S[8]!;
    else {
      const n = noise3(x, y, seed + 4);
      c = n < 0.14 ? B[2]! : n < 0.2 ? B[1]! : S[2]!;
    }
    g.set(x, y, c);
  }
  // upright femurs at both sides of the panel, two per side end to end
  for (const fx of [px0 + 2, px1 - 6]) {
    for (const [fy0, fy1] of [[py0 + 1, py0 + 17], [py0 + 18, py1 - 2]] as const) {
      for (let y = fy0 + 2; y <= fy1 - 2; y++) {
        g.set(fx + 1, y, B[5]!);
        g.set(fx + 2, y, B[3]!);
        g.set(fx, y, (y + fx) % 5 === 0 ? B[3]! : B[2]!);
      }
      for (const ey of [fy0, fy1 - 1]) {
        g.hline(fx - 1, fx + 3, ey, B[4]!);
        g.hline(fx - 1, fx + 3, ey + (ey === fy0 ? 1 : -1), ey === fy0 ? B[5]! : B[3]!);
        g.set(fx - 1, ey, B[6]!);
        g.set(fx + 1, ey === fy0 ? ey + 1 : ey, B[2]!);
      }
    }
  }
  // three skulls stacked down the panel, the top one crowned with a jawbone
  for (let k = 0; k < 3; k++) g.blit(SKULLS_11[(k + 1) % SKULLS_11.length]!, 27, py0 + 2 + k * 11, { map: dimBone(k === 1 ? 0 : -1), flipX: k === 2 });
  // capital (rows 0..12): abacus, a bell of curling leaf crockets, necking ring
  for (let x = 0; x < TEX; x++) {
    g.set(x, 0, S[8]!);
    g.set(x, 1, S[7]!);
    g.set(x, 2, S[6]!);
    g.set(x, 3, S[3]!);
    for (let y = 4; y < 11; y++) {
      const leaf = (x + 2) % 8;
      const lobe = Math.hypot(leaf - 3.5, (y - 6) * 1.2);
      let v = 5.4 - (y - 4) * 0.2;
      if (lobe < 3.2) v = lobe < 1.4 ? 7.4 : leaf < 3.5 && y < 7 ? 6.8 : 5.4;
      if (lobe >= 3.2 && lobe < 4) v = 3.4;
      g.set(x, y, rd('stone', v, x, y, 0.4));
    }
    g.set(x, 11, S[7]!);
    g.set(x, 12, S[4]!);
    g.set(x, 13, S[3]!);
  }
  // base (rows 52..63): torus, scotia, plinth
  for (let x = 0; x < TEX; x++) {
    g.set(x, 51, S[3]!);
    g.set(x, 52, S[7]!);
    g.set(x, 53, S[6]!);
    g.set(x, 54, S[5]!);
    g.set(x, 55, S[3]!);
    g.set(x, 56, S[2]!);
    g.set(x, 57, S[8]!);
    for (let y = 58; y < TEX; y++) g.set(x, y, rd('stone', 5.8 - (x > 48 ? 0.8 : 0) + (tnoise(x, y, 5, seed + 2) - 0.5) * 0.6, x, y, 0.6));
  }
  for (let y = 57; y < TEX; y++) g.set(0, y, S[8]!);
  return g;
}

function shiftStone(c: number, d: number): number {
  const i = S.indexOf(c);
  return i >= 0 ? ramp('stone', i + d) : c;
}

/** Carved stone version of a bone sprite (a skull carved in the capital). */
function shiftBoneToStone(c: number): number {
  const i = B.indexOf(c);
  if (i >= 0) return ramp('stone', 3 + i * 0.85);
  return c === S[1]! || c === S[2]! ? S[3]! : c;
}

void BL;
void wline;
