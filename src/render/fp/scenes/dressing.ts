// Scene dressing painted by the scenes area: the billboards the composed frames need that fp/env does not paint
// (a coffin stood upright, a loose skull, spilled coins and a chalice, the offering bowl of blood, bedroll and
// rations, chains of any length, the stippled light shaft). scenes/assets.ts decides which painter a role gets.
// Generated natively at the requested pxPerUnit (design units: 1 u = 1/100 world unit), cached per (prop, scale,
// seed).

import { ArtCache } from '../../pixel/cache';
import { PAL } from '../../pixel/palette';
import { bayer4 } from '../../pixel/dither';
import { hash3 } from '../../pixel/prng';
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

/** An offering bowl of blood on a low pedestal (0.3 wide, 0.42 tall). */
export function bloodBowl(ppu: number, tMs = 0): FpSprite {
  const tw = Math.floor(tMs / 300) % 3;
  return cache.get(keyOf('blood_bowl', ppu, tw), () => {
    const d = new Draw(ppu, -18, 18, 46);
    d.box(-9, 0, 9, 4, 'stone', 5).cyl(-5, 4, 5, 28, 'stone', 6).box(-8, 26, 8, 30, 'stone', 7);
    for (const x of [-3, 0, 2.8]) {
      d.line(x, 6, x, 24, S[3]!).line(x-0.6, 7, x-0.6, 23, S[7]!);
    }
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
    d.ell(-5, 5.5, 7.5, 4.2, (_x, y) => rc('rust', y < d.Y(6.5) ? 6 : 4));
    d.line(-8, 8, -6, 6, RU[3]!).line(-4, 9, -2, 7, RU[3]!);
    d.poly([[3, 2], [11, 2], [10, 7]], (x) => (x < d.X(8) ? GO[5]! : GO[3]!));
    d.cyl(10, 2, 14, 12, 'sick', 3).cyl(11.2, 12, 12.8, 17, 'sick', 2);
    d.rect(11, 17, 13, 18.5, RU[5]!);
    d.dot(10.6, 9, TE[6]!);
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
    const d = new Draw(ppu, -Math.max(34,lean*100+16), Math.max(34,-lean*100+16), top);
    // teal, not grey: fogged grey motes vanish against fogged grey stone
    const core = tint === 'moon' ? PAL.night[5]! : BL[4]!;
    const mid = tint === 'moon' ? PAL.night[4]! : BL[3]!;
    const edge = tint === 'moon' ? PAL.night[3]! : BL[2]!;
    const lx = -lean * 100;
    const y0 = d.Y(top);
    const y1 = d.Y(0);
    for (let py = y0; py <= y1; py++) {
      const t = (py - y0) / Math.max(1, y1 - y0); // 0 at the grate … 1 on the floor
      const cx = d.ox + (lx * (1 - t)) * d.u;
      const half = (7 + 15 * t) * d.u;
      for (let px = Math.floor(cx - half); px <= cx + half; px++) {
        const a = Math.abs(px + 0.5 - cx) / half; // 0 on the axis … 1 at the rim
        const louvre = (px - cx + half) / half;
        const stripe = louvre > .3 && louvre < .62 || louvre > .86 && louvre < 1.54;
        const dens = (stripe ? 1 : .26) * (1 - a * a) * (.29 - .17 * t);
        if (dens <= bayer4(px, py)) continue;
        d.buf.set(px, py, a < 0.22 ? core : a < 0.6 ? mid : edge);
      }
    }
    return d.sprite({ outline: false });
  });
}

export const DRESSING_IDS = ['skull', 'coffin_upright', 'hook_chain', 'coin_pile', 'chalice', 'blood_bowl', 'bedroll', 'ration'] as const;
export type DressingId = (typeof DRESSING_IDS)[number];

/** One door for the dressing props: `dressing(id, pxPerUnit, tMs, seed)`. */
export function dressing(id: DressingId, ppu: number, tMs = 0, seed = 1): FpSprite {
  switch (id) {
    case 'skull':
      return looseSkull(ppu, seed);
    case 'coffin_upright':
      return coffinUpright(ppu, seed);
    case 'hook_chain':
      return hookChain(ppu, 90, seed);
    case 'coin_pile':
      return coinPile(ppu, seed, tMs);
    case 'chalice':
      return chalice(ppu);
    case 'blood_bowl':
      return bloodBowl(ppu, tMs);
    case 'bedroll':
      return bedroll(ppu);
    case 'ration':
      return rationPack(ppu);
  }
}
