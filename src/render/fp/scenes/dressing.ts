// Scene dressing painted by the scenes area: the billboards the composed frames need that no other area owns
// (bedroll, ration, coins, blood bowl, light shaft, hanging hooks ...) and stand-ins for env props until
// `src/render/fp/env` lands (scenes/assets.ts decides which one a scene gets). Generated natively at the requested
// pxPerUnit (design units: 1 u = 1/100 world unit), cached per (prop, scale, seed).

import { ArtCache } from '../../pixel/cache';
import { PAL } from '../../pixel/palette';
import { bayer4 } from '../../pixel/dither';
import { hash3, prng } from '../../pixel/prng';
import type { FpSprite } from '../types';
import { drawSkull } from '../env';
import { Draw, rc } from './draw';

const S = PAL.stone;
const BN = PAL.bone;
const BL = PAL.blood;
const RU = PAL.rust;
const GO = PAL.gold;
const ST = PAL.steel;
const TE = PAL.teal;

const cache = new ArtCache<FpSprite>(768);
const keyOf = (id: string, ppu: number, seed = 0): string => `${id}:${ppu.toFixed(2)}:${seed}`;

// ---- small parts ------------------------------------------------------------------------------------------------

/** A skull facing the camera (fp/env's skull painter). r = half its width in design units. */
function skull(d: Draw, cx: number, cz: number, r: number, turn = 0, dark = 0): void {
  const w = Math.max(5, Math.round(r * 2 * d.u));
  const before = d.buf.data.slice();
  drawSkull(d.buf, Math.round(d.ox + cx * d.u - w / 2), Math.round(d.oy - (cz + r) * d.u), w, { jaw: w >= 9, shift: -dark, turn, seed: Math.round(cx * 7 + cz * 3) });
  // the skull overpaints whatever was there: its pixels are not emissive
  for (let i = 0; i < before.length; i++) if (before[i] !== d.buf.data[i]) d.em[i] = 0;
}

/** A long bone with knobbed ends. */
function femur(d: Draw, x0: number, z0: number, x1: number, z1: number, w: number, base = 4): void {
  d.bar(x0, z0, x1, z1, w, 'bone', base);
  d.ell(x0, z0, w * 0.8, w * 0.8, rc('bone', base + 1));
  d.ell(x1, z1, w * 0.8, w * 0.8, rc('bone', base));
}

// ---- ossuary ----------------------------------------------------------------------------------------------------

/** A heap of long bones with a few skulls on it (0.64 wide, ~0.22 tall). */
export function bonePile(ppu: number, seed = 1): FpSprite {
  return cache.get(keyOf('bone_pile', ppu, seed), () => {
    const d = new Draw(ppu, -36, 36, 30);
    const r = prng(seed * 977 + 5);
    // the dark mass underneath
    d.poly([[-33, 0], [-24, 9], [-8, 16], [10, 15], [25, 8], [33, 0]], (x, y) => rc('bone', (hash3(x >> 1, y >> 1, seed) & 3) === 0 ? 1 : 0));
    for (let i = 0; i < 16; i++) {
      const cx = r.range(-26, 26);
      const top = 15 * (1 - Math.abs(cx) / 34);
      const cz = r.range(1.5, Math.max(3, top));
      const a = r.range(-0.5, 0.5) + (r.chance(0.3) ? 1.2 : 0);
      const len = r.range(6, 11);
      femur(d, cx - Math.cos(a) * len, Math.max(1.5, cz - Math.sin(a) * len * 0.5), cx + Math.cos(a) * len, Math.max(1.5, cz + Math.sin(a) * len * 0.5), 2.2, cz > top * 0.6 ? 4 : 3);
    }
    // ribs poking out
    for (let i = 0; i < 4; i++) {
      const x = -20 + i * 5;
      d.line(x, 4, x + 3, 13 + (i & 1) * 2, BN[3]!);
    }
    skull(d, r.range(-14, -4), 17, 5.2, 0.6);
    skull(d, r.range(8, 18), 11, 4.6, -0.5, 1);
    if (seed % 2) skull(d, -24, 5, 4.2, 0, 1);
    return d.sprite();
  });
}

/** Stacked skulls: a small pyramid (3-2-1), 0.36 wide. */
export function skullPile(ppu: number, seed = 1): FpSprite {
  return cache.get(keyOf('skull_pile', ppu, seed), () => {
    const d = new Draw(ppu, -22, 22, 36);
    const r = 5.6;
    const rows = seed % 3 === 0 ? [4, 3, 2, 1] : [3, 2, 1];
    rows.forEach((n, row) => {
      for (let i = 0; i < n; i++) {
        const cx = (i - (n - 1) / 2) * r * 2.05;
        skull(d, cx, r * 1.35 + row * r * 1.75, r, ((hash3(i, row, seed) % 3) - 1) * 0.6, row === 0 ? 1 : 0);
      }
    });
    return d.sprite();
  });
}

/** A single skull on the floor (0.11 tall). */
export function looseSkull(ppu: number, seed = 1): FpSprite {
  return cache.get(keyOf('skull', ppu, seed), () => {
    const d = new Draw(ppu, -9, 9, 16);
    skull(d, 0, 8, 6, ((seed % 3) - 1) * 0.7, seed % 2);
    return d.sprite();
  });
}

/** A toe-pincher coffin stood against the wall, lid cracked, iron-banded (0.42 wide, 0.98 tall). */
export function coffinUpright(ppu: number, seed = 1): FpSprite {
  return cache.get(keyOf('coffin_upright', ppu, seed), () => {
    const d = new Draw(ppu, -24, 24, 100);
    const shape = [[-13, 0], [13, 0], [21, 70], [12, 97], [-12, 97], [-21, 70]] as const;
    const x0 = d.X(-21);
    const w = d.X(21) - x0;
    d.poly(shape, (x, y) => {
      const t = (x - x0) / Math.max(1, w);
      const plank = Math.floor(t * 4);
      const seam = Math.abs(t * 4 - Math.round(t * 4)) < 0.6 / Math.max(4, w / 4);
      const grain = (hash3(plank, y >> 2, seed + 3) & 7) === 0 ? -1 : 0;
      return seam ? RU[1]! : rc('rust', 3 + (t < 0.2 ? 1 : t > 0.8 ? -1 : 0) + grain);
    });
    // lid rim
    d.line(-12, 97, 12, 97, RU[5]!).line(-21, 70, -12, 97, RU[5]!).line(-13, 0, -21, 70, RU[4]!);
    d.line(13, 0, 21, 70, RU[1]!).line(21, 70, 12, 97, RU[2]!);
    // iron bands with rivets
    for (const z of [18, 52, 84]) {
      const half = z < 70 ? 13 + (8 * z) / 70 : 21 - (9 * (z - 70)) / 27;
      d.rect(-half + 1, z, half - 1, z + 3.5, (x) => (x < d.X(-half * 0.3) ? ST[4]! : ST[3]!));
      d.line(-half + 1, z, half - 1, z, ST[1]!);
      for (const x of [-half + 3, 0, half - 3]) d.dot(x, z + 2, ST[6]!);
    }
    // a cross carved on the lid
    d.rect(-1.5, 58, 1.5, 80, RU[1]!).rect(-6, 70, 6, 73, RU[1]!);
    d.line(-1.5, 80, -1.5, 58, RU[5]!);
    // the crack: darkness and finger bones
    d.poly([[4, 8], [7, 8], [9, 46], [6, 47]], S[0]!);
    d.line(7, 30, 12, 27, BN[5]!).line(7, 33, 13, 31, BN[4]!).line(7, 36, 11, 35, BN[4]!);
    return d.sprite();
  });
}

/** A coffin lying along the wall, lid slid ajar, a bony arm hanging out (1.05 long, 0.3 tall). */
export function coffinLying(ppu: number, seed = 1): FpSprite {
  return cache.get(keyOf('coffin_lying', ppu, seed), () => {
    const d = new Draw(ppu, -56, 56, 36);
    d.box(-50, 0, 50, 22, 'rust', 3, seed);
    for (let x = -50; x < 50; x += 1 / d.u) {
      if ((hash3(Math.round(x * d.u), 3, seed) & 15) === 0) d.line(x, 3, x + 6, 3 + (hash3(Math.round(x), 5, seed) % 14), RU[2]!);
    }
    d.line(-50, 11, 50, 11, RU[2]!);
    for (const x of [-38, 0, 38]) {
      d.rect(x - 2, 0, x + 2, 22, (px) => (px < d.X(x) ? ST[4]! : ST[2]!));
      d.dot(x, 17, ST[6]!).dot(x, 5, ST[6]!);
    }
    // handles
    for (const x of [-20, 20]) {
      d.line(x - 5, 13, x + 5, 13, ST[5]!).line(x - 5, 13, x - 5, 9, ST[4]!).line(x + 5, 13, x + 5, 9, ST[2]!).line(x - 5, 9, x + 5, 9, ST[3]!);
    }
    // the dark gap and the lid, slid back and tilted
    d.rect(-50, 22, 50, 25, S[0]!);
    d.poly([[-40, 25], [54, 29], [54, 34], [-40, 30]], (x, y) => rc('rust', y <= d.Y(31) + 1 ? 5 : 4));
    d.line(-40, 25, 54, 29, RU[2]!);
    // arm over the side
    d.bar(-44, 24, -47, 12, 2, 'bone', 4);
    d.line(-47, 12, -49, 7, BN[5]!).line(-47, 12, -46, 6, BN[4]!).line(-47, 12, -44, 8, BN[3]!);
    return d.sprite();
  });
}

/** Chains from the vault with a flagellant's hook (origin = the TOP link: place it at the ceiling). */
export function hookChain(ppu: number, length = 90, seed = 1, hook = true): FpSprite {
  return cache.get(keyOf(`hook${length}:${hook}`, ppu, seed), () => {
    const d = new Draw(ppu, -9, 9, 2, -(length + 14));
    const step = Math.max(2.4, 2.2 / d.u);
    for (let z = 0, i = 0; z < length; z += step, i++) {
      if (i & 1) d.rect(-0.6, -z - step, 0.6, -z, ST[3]!);
      else d.rect(-1.6, -z - step, 1.6, -z, (x) => (x <= d.X(-0.4) ? ST[5]! : ST[2]!));
    }
    if (!hook) return d.sprite();
    // the hook
    const z0 = -length;
    d.bar(0, z0, 0, z0 - 7, 1.6, 'steel', 4);
    d.bar(0, z0 - 7, 3, z0 - 11, 1.6, 'steel', 4);
    d.bar(3, z0 - 11, 6.5, z0 - 8, 1.5, 'steel', 3);
    d.bar(6.5, z0 - 8, 7, z0 - 3.5, 1.2, 'steel', 5, 0.5);
    if (seed % 2) {
      d.dot(7, z0 - 4, BL[5]!).dot(6.5, z0 - 8, BL[4]!);
      d.line(3, z0 - 12, 3, z0 - 14, BL[4]!);
    }
    return d.sprite();
  });
}

// ---- treasure / shrine / rest ---------------------------------------------------------------------------------

/** An iron-bound chest, lid thrown back, heaped with gold that glints (0.6 wide, 0.56 tall). */
export function chestOpen(ppu: number, tMs = 0): FpSprite {
  const tw = Math.floor(tMs / 180) % 6;
  return cache.get(keyOf('chest_open', ppu, tw), () => {
    const d = new Draw(ppu, -34, 34, 60);
    // the lid, seen from inside, leaning back
    d.poly([[-27, 27], [27, 27], [24, 55], [-24, 55]], (x, y) => rc('rust', y < d.Y(50) ? 3 : 1 + ((x + y) & 1 ? 0 : 0)));
    d.poly([[-24, 30], [24, 30], [21, 51], [-21, 51]], (x, y) => ((hash3(x >> 2, y >> 1, 4) & 7) === 0 ? BL[2]! : BL[1]!));
    d.line(-27, 27, -24, 55, ST[4]!).line(-24, 55, 24, 55, ST[5]!).line(27, 27, 24, 55, ST[2]!);
    for (const x of [-12, 12]) d.rect(x - 1.5, 27, x + 1.5, 55, (px) => (px < d.X(x) ? ST[4]! : ST[2]!));
    // the hoard
    d.glow(() => {
      d.ell(0, 27, 24, 8, (x, y) => {
        const n = hash3(x, y, 7) & 7;
        return n === 0 ? GO[6]! : n < 3 ? GO[5]! : n < 6 ? GO[4]! : GO[3]!;
      });
    });
    d.ell(-9, 31, 3, 2.4, BL[6]!).dot(-10, 32, BL[7]!);
    d.ell(11, 30, 2.6, 2.2, TE[5]!).dot(10.4, 31, TE[7]!);
    d.bar(2, 30, 14, 38, 1.4, 'steel', 6); // a silver sceptre
    d.glow(() => {
      for (let i = 0; i < 5; i++) {
        const k = (i + tw) % 6;
        if (k > 2) continue;
        const x = -18 + ((i * 37 + tw * 11) % 36);
        const z = 28 + ((i * 13) % 6);
        d.dot(x, z, GO[7]!);
        if (k === 0 && d.u > 1) d.dot(x - 1 / d.u, z, GO[7]!).dot(x + 1 / d.u, z, GO[7]!).dot(x, z + 1 / d.u, GO[7]!).dot(x, z - 1 / d.u, GO[7]!);
      }
    });
    // the body
    d.box(-28, 0, 28, 26, 'rust', 3, 9);
    d.line(-28, 9, 28, 9, RU[2]!).line(-28, 18, 28, 18, RU[2]!);
    for (const x of [-25, -9, 9, 25]) {
      d.rect(x - 2.2, 0, x + 2.2, 26, (px) => (px < d.X(x) ? ST[4]! : ST[2]!));
      d.dot(x, 22, ST[7]!).dot(x, 4, ST[6]!);
    }
    d.rect(-28, 24, 28, 27, (x, y) => (y <= d.Y(26) ? ST[6]! : ST[3]!));
    // lock plate
    d.rect(-4, 12, 4, 23, (x) => (x < d.X(0) ? GO[4]! : GO[2]!));
    d.rect(-1, 14, 1, 18, S[0]!);
    // spilled coins at the foot
    d.glow(() => {
      for (let i = 0; i < 9; i++) d.dot(-33 + ((i * 29) % 66), 0.5 + (i % 2), i % 3 ? GO[5]! : GO[6]!);
    });
    return d.sprite();
  });
}

/** Spilled coins on the flags (glinting; ~0.3 wide). */
export function coinPile(ppu: number, seed = 1, tMs = 0): FpSprite {
  const tw = Math.floor(tMs / 200) % 5;
  return cache.get(keyOf(`coins${tw}`, ppu, seed), () => {
    const d = new Draw(ppu, -18, 18, 9);
    d.glow(() => {
      d.ell(0, 2.4, 13, 2.6, (x, y) => {
        const n = hash3(x, y, seed) & 7;
        return n === 0 ? GO[6]! : n < 4 ? GO[4]! : GO[3]!;
      });
      d.ell(-2, 4, 6, 2, (x, y) => ((hash3(x, y, seed + 1) & 3) === 0 ? GO[6]! : GO[5]!));
      for (let i = 0; i < 7; i++) d.dot(-16 + ((hash3(i, seed, 2) % 320) / 10), 0.4 + (i % 2) * 0.8, GO[4 + (i % 2)]!);
      d.dot(-6 + ((tw * 5 + seed * 3) % 14), 4.5, GO[7]!);
    });
    return d.sprite({ outline: false });
  });
}

/** A goblet / chalice lying or standing among the loot (0.12 tall). */
export function chalice(ppu: number): FpSprite {
  return cache.get(keyOf('chalice', ppu), () => {
    const d = new Draw(ppu, -6, 6, 15);
    d.rect(-3.5, 0, 3.5, 1.5, GO[3]!).cyl(-1, 1.5, 1, 7, 'gold', 4);
    d.poly([[-4.5, 13], [4.5, 13], [2.5, 7], [-2.5, 7]], (x) => (x < d.X(-1) ? GO[6]! : x > d.X(2) ? GO[3]! : GO[5]!));
    d.line(-4.5, 13, 4.5, 13, GO[7]!);
    d.dot(0, 10, BL[5]!);
    return d.sprite();
  });
}

/** The weeping saint: a hooded marble figure on a plinth, tears of blood, a glowing reliquary at its feet. */
export function weepingSaint(ppu: number, tMs = 0): FpSprite {
  const tw = Math.floor(tMs / 400) % 4;
  return cache.get(keyOf('saint', ppu, tw), () => {
    const d = new Draw(ppu, -30, 30, 128);
    // plinth
    d.box(-24, 0, 24, 8, 'stone', 5, 1).box(-20, 8, 20, 26, 'stone', 6, 2).box(-23, 26, 23, 30, 'stone', 7, 3);
    // the robe: a tall bell of folds
    const x0 = d.X(-18);
    const w = d.X(18) - x0;
    d.poly([[-17, 30], [17, 30], [13, 78], [9, 96], [-9, 96], [-13, 78]], (x) => {
      const t = (x - x0) / Math.max(1, w);
      const fold = Math.sin(t * 19) > 0.55 ? -1 : 0;
      return rc('stone', 8 + (t < 0.28 ? 1 : t > 0.7 ? -2 : 0) + fold);
    });
    // sleeves and clasped hands
    d.bar(-12, 86, -3, 70, 7, 'stone', 8).bar(12, 86, 3, 70, 7, 'stone', 7);
    d.ell(0, 69, 4.5, 4, (x) => (x < d.X(0) ? S[10]! : S[8]!));
    // hood and bowed face
    d.ell(0, 104, 11, 12, (x, y) => rc('stone', x < d.X(-3) ? 9 : y > d.Y(100) ? 6 : 7));
    d.ell(0.5, 101, 6.2, 8, (x) => (x < d.X(0) ? S[9]! : S[7]!));
    d.ell(0.5, 107.5, 6.4, 3.4, S[3]!); // the hood's shadow over the brow
    d.rect(-3.4, 102, -1, 103.4, S[1]!).rect(1.8, 102, 4.2, 103.4, S[1]!);
    // tears of blood
    d.line(-2.2, 102, -2.6, 92, BL[5]!).line(3, 102, 3.4, 95, BL[5]!);
    d.line(-2.6, 92, -3.4, 84, BL[4]!).dot(-3.4, 82, BL[6]!);
    d.line(3.4, 95, 4, 76 - tw, BL[4]!).dot(4, 75 - tw, BL[6]!);
    d.dot(-2.2, 102, BL[7]!).dot(3, 102, BL[7]!);
    // tarnished halo
    for (let a = 0; a < 40; a++) {
      const th = (a / 40) * Math.PI * 2;
      const x = Math.cos(th) * 15;
      const z = 106 + Math.sin(th) * 15;
      if (z > 99 || Math.abs(x) > 11) d.dot(x, z, a % 5 === 0 ? GO[5]! : GO[3]!);
    }
    // the reliquary: a gilt casket with a ghost-lit crystal window
    d.box(-9, 30, 9, 44, 'gold', 3, 4);
    d.poly([[-10, 44], [10, 44], [6, 50], [-6, 50]], (x) => (x < d.X(-2) ? GO[5]! : GO[2]!));
    d.line(0, 50, 0, 54, GO[5]!).line(-2, 52, 2, 52, GO[5]!);
    d.glow(() => {
      d.rect(-5, 33, 5, 41, (x, y) => ((hash3(x, y, tw) & 3) === 0 ? TE[7]! : y < d.Y(38) ? TE[6]! : TE[5]!));
    });
    d.rect(-0.4, 33, 0.6, 41, GO[2]!);
    d.dot(-1.5, 36, BN[7]!); // the finger bone inside
    return d.sprite();
  });
}

/** An offering bowl of blood on a low pedestal (0.3 wide, 0.42 tall). */
export function bloodBowl(ppu: number, tMs = 0): FpSprite {
  const tw = Math.floor(tMs / 300) % 3;
  return cache.get(keyOf('blood_bowl', ppu, tw), () => {
    const d = new Draw(ppu, -18, 18, 46);
    d.box(-9, 0, 9, 4, 'stone', 5).cyl(-5, 4, 5, 28, 'stone', 6).box(-8, 26, 8, 30, 'stone', 7);
    d.poly([[-15, 40], [15, 40], [9, 30], [-9, 30]], (x, y) => rc('steel', (x < d.X(-5) ? 5 : x > d.X(7) ? 2 : 3) - (y > d.Y(33) ? 1 : 0)));
    d.ell(0, 40, 15, 3.2, ST[6]!);
    d.ell(0, 40, 13, 2.4, (x, y) => ((hash3(x >> 1, y, tw) & 7) === 0 ? BL[6]! : y <= d.Y(40.5) ? BL[5]! : BL[4]!));
    d.dot(-5 + tw * 2, 40.5, BL[7]!);
    // what has run over the lip
    d.line(-11, 38, -11.5, 31, BL[4]!).line(8, 38, 8, 26, BL[4]!).line(8, 26, 8, 18, BL[3]!);
    return d.sprite();
  });
}

/** A bedroll laid out with a rolled pillow end and a satchel (0.9 long, 0.16 tall). */
export function bedroll(ppu: number): FpSprite {
  return cache.get(keyOf('bedroll', ppu), () => {
    const d = new Draw(ppu, -48, 48, 22);
    // the blanket, lumpy
    d.poly([[-44, 0], [40, 0], [42, 5], [30, 8], [8, 7], [-12, 9], [-30, 8], [-44, 5]], (x, y) => {
      const stripe = ((x + (y >> 1)) >> 2) % 5 === 0;
      return stripe ? BL[2]! : rc('rust', y <= d.Y(6) ? 4 : 3);
    });
    d.line(-44, 5, -30, 8, RU[5]!).line(-30, 8, -12, 9, RU[5]!).line(8, 7, 30, 8, RU[5]!);
    // the roll at the head end
    d.ell(-38, 8, 8, 8, (x, y) => rc('rust', x < d.X(-40) && y < d.Y(9) ? 5 : 3));
    d.ell(-38, 8, 4.5, 4.5, RU[2]!).ell(-38, 8, 2, 2, RU[4]!);
    d.line(-34, 15, -33, 1, BN[3]!); // strap
    // satchel
    d.box(26, 0, 44, 13, 'rust', 2, 5);
    d.poly([[26, 13], [44, 13], [43, 8], [27, 8]], RU[4]!);
    d.dot(35, 8, GO[4]!);
    d.line(28, 13, 33, 19, RU[3]!).line(33, 19, 40, 13, RU[3]!);
    return d.sprite();
  });
}

/** Rations: a cloth with a loaf, a wedge of cheese, a bottle (0.3 wide). */
export function rationPack(ppu: number): FpSprite {
  return cache.get(keyOf('ration', ppu), () => {
    const d = new Draw(ppu, -17, 17, 22);
    d.ell(0, 1.4, 15, 2, (x, y) => (((x >> 1) + y) % 3 === 0 ? BN[3]! : BN[4]!));
    d.ell(-5, 5.5, 7.5, 4.2, (x, y) => rc('rust', y < d.Y(6.5) ? 6 : 4));
    d.line(-8, 8, -6, 6, RU[3]!).line(-4, 9, -2, 7, RU[3]!);
    d.poly([[3, 2], [11, 2], [10, 7]], (x) => (x < d.X(8) ? GO[5]! : GO[3]!));
    d.cyl(10, 2, 14, 12, 'sick', 3).cyl(11.2, 12, 12.8, 17, 'sick', 2);
    d.rect(11, 17, 13, 18.5, RU[5]!);
    d.dot(10.6, 9, TE[6]!);
    return d.sprite();
  });
}

// ---- cathedral -------------------------------------------------------------------------------------------------

/** A pew seen from behind: a tall panelled back between carved end posts (1.2 wide, 0.5 tall). */
export function pew(ppu: number, seed = 1): FpSprite {
  return cache.get(keyOf('pew', ppu, seed), () => {
    const d = new Draw(ppu, -64, 64, 58);
    // seat shadow and the back
    d.rect(-56, 0, 56, 10, S[1]!);
    d.box(-56, 8, 56, 44, 'rust', 2, seed);
    for (let i = 0; i < 5; i++) {
      const x = -50 + i * 21;
      d.rect(x, 14, x + 17, 39, (px, py) => (px === d.X(x) || py === d.Y(39) ? RU[1]! : (hash3(px >> 1, py >> 3, seed + i) & 7) === 0 ? RU[2]! : RU[3]!));
      // a little trefoil cut-out
      d.ell(x + 8.5, 31, 2.2, 2.2, S[1]!).ell(x + 6.3, 27.5, 1.8, 1.8, S[1]!).ell(x + 10.7, 27.5, 1.8, 1.8, S[1]!);
    }
    d.rect(-58, 43, 58, 47, (_x, y) => (y <= d.Y(46) ? RU[5]! : RU[3]!));
    // end posts with finials
    for (const s of [-1, 1]) {
      d.cyl(s * 60 - 4, 0, s * 60 + 4, 50, 'rust', 3);
      d.ell(s * 60, 53, 4.6, 4.6, (x, y) => rc('rust', x < d.X(s * 60) && y < d.Y(53) ? 5 : 3));
      d.rect(s * 60 - 5, 0, s * 60 + 5, 3, RU[1]!);
    }
    return d.sprite();
  });
}

/** A crimson banner with the eye sigil, hung from a rod (origin = TOP centre: place it high on the wall). */
export function banner(ppu: number, seed = 1, tMs = 0): FpSprite {
  const sway = Math.round(Math.sin(tMs / 900 + seed) * 1.2);
  return cache.get(keyOf(`banner${sway}`, ppu, seed), () => {
    const d = new Draw(ppu, -24, 24, 4, -124);
    d.rect(-22, -3, 22, 0, (_x, y) => (y <= d.Y(-1) ? ST[5]! : ST[2]!));
    d.ell(-22, -1.5, 2.4, 2.4, GO[4]!).ell(22, -1.5, 2.4, 2.4, GO[3]!);
    const x0 = d.X(-18);
    const w = d.X(18) - x0;
    d.poly([[-18, -3], [18, -3], [18 + sway * 0.4, -104], [9 + sway, -96], [sway, -116], [-9 + sway, -96], [-18 + sway * 0.4, -104]], (x, y) => {
      const t = (x - x0) / Math.max(1, w);
      const fold = Math.sin(t * 9.5 + (y - d.Y(0)) * 0.012 * sway) ;
      return rc('blood', 4 + (fold > 0.5 ? 1 : fold < -0.55 ? -2 : fold < -0.1 ? -1 : 0) - (t > 0.85 ? 1 : 0));
    });
    // gold trim
    d.line(-18, -8, 18, -8, GO[4]!).line(-18, -10, 18, -10, GO[2]!);
    d.line(-17 + sway * 0.4, -88, 17 + sway * 0.4, -88, GO[3]!);
    // the eye sigil
    const cz = -46;
    d.poly([[-12, cz], [0, cz + 8], [12, cz], [0, cz - 8]], GO[4]!);
    d.poly([[-9, cz], [0, cz + 5.5], [9, cz], [0, cz - 5.5]], BN[6]!);
    d.ell(0, cz, 3.6, 4.6, BL[2]!).ell(0, cz, 1.6, 2.6, S[0]!);
    for (const [dx, dz] of [[0, 14], [-8, 12], [8, 12], [0, -14], [-8, -12], [8, -12]] as const) d.line(dx * 0.8, cz + dz * 0.75, dx, cz + dz, GO[5]!);
    // old blood at the hem
    for (let i = 0; i < 6; i++) d.line(-14 + i * 5.5, -92 - (i % 3) * 3, -14 + i * 5.5, -99, BL[2]!);
    return d.sprite();
  });
}

/** The high altar: a stone table under a crimson frontal, chalice, open missal, a skull (1.5 wide, 0.62 tall). */
export function altar(ppu: number): FpSprite {
  return cache.get(keyOf('altar', ppu), () => {
    const d = new Draw(ppu, -80, 80, 66);
    d.box(-74, 0, 74, 6, 'stone', 4, 1).box(-66, 6, 66, 40, 'stone', 5, 2);
    // blind arcade on the front
    for (let i = 0; i < 6; i++) {
      const x = -60 + i * 21;
      d.rect(x, 9, x + 15, 31, S[3]!);
      d.ell(x + 7.5, 31, 7.5, 6, S[3]!);
      d.line(x, 9, x, 31, S[2]!);
    }
    // the frontal cloth
    d.poly([[-24, 46], [24, 46], [24, 12], [0, 6], [-24, 12]], (x, y) => rc('blood', (x < d.X(-12) ? 5 : x > d.X(14) ? 3 : 4) - (y > d.Y(16) ? 1 : 0)));
    d.line(-24, 12, 0, 6, GO[4]!).line(0, 6, 24, 12, GO[3]!);
    d.poly([[-6, 30], [0, 36], [6, 30], [0, 24]], GO[4]!);
    d.ell(0, 30, 2, 3, S[0]!);
    d.box(-78, 40, 78, 47, 'stone', 7, 3);
    // on the table
    d.poly([[-40, 47], [-18, 47], [-20, 52], [-38, 52]], (x) => (x < d.X(-29) ? BN[6]! : BN[4]!));
    d.line(-29, 47, -29, 52, RU[2]!);
    d.rect(34, 47, 41, 48.5, GO[3]!).cyl(36.5, 48.5, 38.5, 54, 'gold', 4);
    d.poly([[33, 61], [42, 61], [40, 54], [35, 54]], (x) => (x < d.X(36.5) ? GO[6]! : GO[3]!));
    skull(d, 56, 53, 5);
    return d.sprite();
  });
}

// ---- atmosphere ------------------------------------------------------------------------------------------------

/**
 * A shaft of cold light falling from a grate: a stippled wedge of pale motes, denser along its axis and near the
 * grate, to be drawn as an EMISSIVE billboard (it is light, not a lit thing). Origin at the floor under it; `h` =
 * height of the grate above the floor in world units.
 */
export function lightShaft(ppu: number, h = 1.25, lean = 0.18, tint: 'moon' | 'blood' = 'moon'): FpSprite {
  return cache.get(keyOf(`shaft${h}:${lean}:${tint}`, ppu), () => {
    const top = h * 100;
    const d = new Draw(ppu, -34, 34, top);
    // teal, not grey: fogged grey motes vanish against fogged grey stone
    const core = tint === 'moon' ? TE[5]! : BL[5]!;
    const mid = tint === 'moon' ? TE[4]! : BL[4]!;
    const edge = tint === 'moon' ? TE[3]! : BL[2]!;
    const lx = -lean * 100;
    const y0 = d.Y(top);
    const y1 = d.Y(0);
    for (let py = y0; py <= y1; py++) {
      const t = (py - y0) / Math.max(1, y1 - y0); // 0 at the grate … 1 on the floor
      const cx = d.ox + (lx * (1 - t)) * d.u;
      const half = (7 + 15 * t) * d.u;
      for (let px = Math.floor(cx - half); px <= cx + half; px++) {
        const a = Math.abs(px + 0.5 - cx) / half; // 0 on the axis … 1 at the rim
        const dens = (1 - a * a) * (0.36 - 0.16 * t);
        if (dens <= bayer4(px, py)) continue;
        d.buf.set(px, py, a < 0.22 ? core : a < 0.6 ? mid : edge);
      }
    }
    return d.sprite({ outline: false });
  });
}

/** Slain enemy stand-in / prop: nothing here on purpose (corpses come from the actors' `dead` state). */
export const DRESSING_IDS = ['bone_pile', 'skull_pile', 'skull', 'coffin_upright', 'coffin_lying', 'hook_chain', 'chest_open', 'coin_pile', 'chalice', 'weeping_saint', 'blood_bowl', 'bedroll', 'ration', 'pew', 'banner', 'altar'] as const;
export type DressingId = (typeof DRESSING_IDS)[number];

/** One door for the plain (wick-less) props: `dressing(id, pxPerUnit, tMs, seed)`. */
export function dressing(id: DressingId, ppu: number, tMs = 0, seed = 1): FpSprite {
  switch (id) {
    case 'bone_pile':
      return bonePile(ppu, seed);
    case 'skull_pile':
      return skullPile(ppu, seed);
    case 'skull':
      return looseSkull(ppu, seed);
    case 'coffin_upright':
      return coffinUpright(ppu, seed);
    case 'coffin_lying':
      return coffinLying(ppu, seed);
    case 'hook_chain':
      return hookChain(ppu, 90, seed);
    case 'chest_open':
      return chestOpen(ppu, tMs);
    case 'coin_pile':
      return coinPile(ppu, seed, tMs);
    case 'chalice':
      return chalice(ppu);
    case 'weeping_saint':
      return weepingSaint(ppu, tMs);
    case 'blood_bowl':
      return bloodBowl(ppu, tMs);
    case 'bedroll':
      return bedroll(ppu);
    case 'ration':
      return rationPack(ppu);
    case 'pew':
      return pew(ppu, seed);
    case 'banner':
      return banner(ppu, seed, tMs);
    case 'altar':
      return altar(ppu);
  }
}
