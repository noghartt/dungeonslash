// What state does to a rendered frame, after the rig: wounds on hurt / mangled parts, a body bloodied by the fight,
// and the statuses an actor wears on its own pixels (frost rime, burning edges, blight bloom, shock flicker). The
// FX system adds the particles; these passes only recolour pixels inside the silhouette (the ink outline stays).

import type { CreaturePartId, StatusId } from '../../../../data/ids';
import type { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { INK, PAL, rampOf, shiftColor } from '../../../pixel/palette';
import { hash3, valueNoise2 } from '../../../pixel/prng';
import { solve } from '../../../pixel/rig';
import { poseOf, rootIn, type CreatureModel, type FrameState } from './model';

export interface LookState {
  parts: Readonly<Partial<Record<CreaturePartId, 'ok' | 'hurt' | 'mangled' | 'severed'>>>;
  statuses: readonly StatusId[];
  /** 0..1 */
  bloodied: number;
  elite: boolean;
  /** real clock: ONLY the flickering looks (burn, shocked, elite) may read it; frames of every other look are cached */
  clock: number;
  seed: number;
  gore: 'off' | 'reduced' | 'full';
}

const BL = PAL.blood;
const TONES: Record<CreatureModel['blood'], readonly number[]> = {
  fresh: [BL[3]!, BL[4]!, BL[5]!, BL[6]!],
  undead: [BL[1]!, BL[2]!, BL[3]!, BL[4]!],
  sick: [PAL.sick[1]!, PAL.sick[2]!, PAL.sick[3]!, PAL.sick[4]!],
  violet: [PAL.violet[1]!, PAL.violet[2]!, PAL.violet[3]!, PAL.violet[4]!],
};

function distToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((px - x0) * dx + (py - y0) * dy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (x0 + dx * t), py - (y0 + dy * t));
}

/** Apply wounds, blood and status looks to a frame in place. Returns the frame's emissive colours. */
export function applyLook(buf: PixelBuffer, m: CreatureModel, s: FrameState, look: LookState): readonly number[] {
  const emissive = [...m.emissive];
  const glow = new Set(emissive);
  const keep = (c: number): boolean => c >>> 24 === 0 || c === INK || glow.has(c);
  const tones = TONES[m.blood];
  const { w, h, data } = buf;
  const [rx, ry] = rootIn(m, s.facing);
  const flip = s.facing === 'left';

  // ---- wounds: ichor and cracks along the bones of hurt / mangled parts
  const wounded = (Object.entries(look.parts) as [CreaturePartId, string][]).filter(([p, v]) => (v === 'hurt' || v === 'mangled') && m.partBone[p] && !s.lost.has(p));
  if (wounded.length) {
    const { pose } = poseOf(m, s);
    const xf = solve(m.rig.skeleton, pose, 0, 0);
    wounded.forEach(([part, v], pi) => {
      const b = xf[m.partBone[part]!];
      if (!b) return;
      const X = (x: number) => (flip ? rx - x : rx + x);
      const x0 = X(b.x0);
      const x1 = X(b.x1);
      const y0 = ry + b.y0;
      const y1 = ry + b.y1;
      const mangled = v === 'mangled';
      const r = (mangled ? 5 : 3) + Math.min(4, b.len / 12);
      const share = mangled ? 36 : 15;
      for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - r)); y <= Math.min(h - 1, Math.ceil(Math.max(y0, y1) + r)); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - r)); x <= Math.min(w - 1, Math.ceil(Math.max(x0, x1) + r)); x++) {
          const i = y * w + x;
          const c = data[i]!;
          if (keep(c)) continue;
          if (distToSegment(x, y, x0, y0, x1, y1) > r) continue;
          // clustered, not salt-and-pepper: a smooth field picks the wet patches, a hash breaks their edges
          const field = valueNoise2((flip ? w - x : x) / 2.5, y / 2.5, look.seed * 7 + pi * 13 + 1);
          const n = hash3(flip ? w - x : x, y, look.seed + pi) % 100;
          // gore off: the damage still shows (it is game information), as bruised, cracked dark instead of wet
          if (field * 100 + n * 0.25 < share + 28) data[i] = look.gore === 'off' ? shiftColor(c, -2) : tones[n % 3 === 0 ? 2 : n % 3 === 1 ? 1 : 0]!;
          else if (mangled && bayer4(x, y) < 0.5) data[i] = shiftColor(c, -1);
        }
      }
    });
  }

  // ---- bloodied: it runs down. Soaked from the hem and the hands upward, streaked under whatever is wounded;
  // never an even spatter
  const soak = look.gore === 'off' ? 0 : look.gore === 'reduced' ? look.bloodied * 0.5 : look.bloodied;
  if (soak > 0.02) {
    const b = buf.bounds();
    if (b) {
      for (let y = b.y; y < b.y + b.h; y++) {
        const low = (y - b.y) / b.h;
        for (let x = b.x; x < b.x + b.w; x++) {
          const i = y * w + x;
          const c = data[i]!;
          if (keep(c)) continue;
          const sx = flip ? w - x : x;
          // the side that faces the enemy takes more of it
          const front = flip ? 1 - (x - b.x) / b.w : (x - b.x) / b.w;
          // tall narrow cells: runs, not blots
          const run = valueNoise2(sx / 2.2, y / 9, look.seed * 5 + 3);
          const pool = valueNoise2(sx / 5, y / 4, look.seed * 5 + 4);
          const wet = soak * (0.12 + low * low * 0.75 + front * 0.18);
          if (run > 1 - wet * 0.9 || (low > 0.72 && pool > 1 - soak * 0.55)) data[i] = tones[1 + (hash3(sx, y >> 2, 5) % 3)]!;
        }
      }
    }
  }

  const has = (st: StatusId): boolean => look.statuses.includes(st);
  const topFacing = (x: number, y: number): boolean => {
    if (y === 0) return true;
    const u = data[(y - 1) * w + x]!;
    return u >>> 24 === 0 || u === INK;
  };

  // ---- blight: rot creeping in from the extremities: thick at the edges of the body and low down, with
  // threads of it running inward
  if (has('blight')) {
    const SK = PAL.sick;
    const src = data.slice();
    const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0 && src[y * w + x]! !== INK;
    const b = buf.bounds();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (keep(c)) continue;
        const sx = flip ? w - x : x;
        // how deep inside the silhouette this pixel is (0..4)
        let depth = 4;
        for (let d = 1; d <= 3 && depth === 4; d++) if (!solid(x - d, y) || !solid(x + d, y) || !solid(x, y - d) || !solid(x, y + d)) depth = d;
        const low = b ? (y - b.y) / b.h : 0.5;
        const field = valueNoise2(sx / 3, y / 3, look.seed + 31);
        const vein = valueNoise2(sx / 1.6, y / 7, look.seed + 33);
        if (field > 0.86 - (4 - depth) * 0.1 - low * 0.14 || (vein > 0.8 && depth < 4)) data[i] = SK[(depth <= 1 ? 5 : 3) + (hash3(sx, y, 9) % 2)]!;
      }
    }
  }

  // ---- frostbite: rime on everything that faces up, ice creeping over the rest in sheets (no stipple)
  if (has('frostbite')) {
    const T = PAL.teal;
    const src = data.slice();
    const up = (x: number, y: number, n: number): boolean => {
      for (let k = 1; k <= n; k++) {
        if (y - k < 0) return true;
        const u = src[(y - k) * w + x]!;
        if (u >>> 24 === 0 || u === INK) return true;
      }
      return false;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (keep(c)) continue;
        const sx = flip ? w - x : x;
        const rime = up(x, y, 1);
        const crust = up(x, y, 3);
        const sheet = valueNoise2(sx / 5, y / 4, look.seed + 61) > 0.52;
        if (!rime && !crust && !sheet) continue;
        const ref = rampOf(c);
        const k = ref ? ref.index / (PAL[ref.ramp].length - 1) : 0.5;
        data[i] = rime ? T[7]! : crust ? T[6]! : T[Math.max(2, Math.min(5, Math.round(1 + k * 4)))]!;
      }
    }
    // icicles under the arms and the jaw: short teeth of ice hanging from undersides
    for (let y = 1; y < h - 3; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (src[i]! !== INK || src[i + w]! >>> 24 !== 0 || src[i - w]! >>> 24 === 0) continue;
        if (hash3(flip ? w - x : x, y >> 2, look.seed + 67) % 7 !== 0) continue;
        data[i + w] = T[6]!;
        if (hash3(x, y, 3) % 2) data[i + 2 * w] = T[7]!;
      }
    }
    if (!glow.has(T[7]!)) emissive.push(T[7]!);
  }

  // ---- burn: the top edges are alight (the flames themselves are FX), the rest is charring
  if (has('burn')) {
    const G = PAL.gold;
    const f = Math.floor(look.clock / 100);
    const src = data.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (keep(c)) continue;
        const above = y > 0 ? src[i - w]! : 0;
        const top = above >>> 24 === 0 || above === INK;
        if (top) {
          const n = hash3(x, f + (y >> 2), 41) % 5;
          data[i] = n === 0 ? G[7]! : n < 3 ? G[6]! : G[4]!;
          continue;
        }
        const above2 = y > 1 ? src[i - 2 * w]! : 0;
        if ((above2 >>> 24 === 0 || above2 === INK) && hash3(x, f, 43) % 3) {
          data[i] = G[4]!;
          continue;
        }
        // char: scorched patches a step or two down their own ramp
        if (valueNoise2(x / 4, y / 4, look.seed + 71) > 0.5) data[i] = shiftColor(c, -2);
      }
    }
    emissive.push(G[7]!, G[6]!, G[4]!);
  }

  // ---- shocked: the body flickers white for two frames out of six
  if (has('shocked') && Math.floor(look.clock / 83) % 6 < 2) {
    const W = PAL.steel[8]!;
    const f = Math.floor(look.clock / 83);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (keep(data[i]!)) continue;
        if (hash3(x >> 1, y, f) % 9 === 0) data[i] = W;
      }
    }
    emissive.push(W);
  }

  // ---- elite: a ghost-fire rim on the lit edge
  if (look.elite) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = data[i]!;
        if (keep(c)) continue;
        if (topFacing(x, y) && bayer4(x + Math.floor(look.clock / 166), y) < 0.4) data[i] = PAL.teal[6]!;
      }
    }
    emissive.push(PAL.teal[6]!);
  }
  return emissive;
}
