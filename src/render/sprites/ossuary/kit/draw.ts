// Drawing helpers shared by the Ossuary rigs: bones, claws, stumps, small skulls, cloth, glows.

import type { PixelBuffer } from '../../../pixel/buffer';
import { tone, type Material } from '../../../pixel/materials';
import { INK, PAL } from '../../../pixel/palette';
import { hash3 } from '../../../pixel/prng';
import { stepTime, type BoneXf, type Part, type RigContext, type StumpFn } from '../../../pixel/rig';
import { along, limb, pt } from '../../../pixel/styleframe/parts';

export const B = PAL.bone;
export const BL = PAL.blood;
export const R = PAL.rust;
export const ST = PAL.steel;
export const T = PAL.teal;
export const S = PAL.stone;
export const F = PAL.flesh;
export const V = PAL.violet;
export const G = PAL.gold;
export const SK = PAL.sick;

export const BONE: Material = { ramp: 'bone', base: 4, shadow: 2, light: 1, specular: true };
export const OLD_BONE: Material = { ramp: 'bone', base: 3, shadow: 2, light: 1, specular: true };

export type Draw = NonNullable<Part['draw']>;

/** A pixel in a bone's REST space (the inverse of `pt`): x forward, y down, relative to the joint. */
export function local(b: BoneXf, px: number, py: number): [number, number] {
  const c = Math.cos(b.delta);
  const s = Math.sin(b.delta);
  const x = px + 0.5 - b.x0;
  const y = py + 0.5 - b.y0;
  return [x * c - y * s, x * s + y * c];
}

export const rd = (p: readonly [number, number]): [number, number] => [Math.round(p[0]), Math.round(p[1])];

/** Free-form numeric state of a rig frame (`ctx.state`), with a default. */
export function num(ctx: RigContext, key: string, dflt = 0): number {
  const v = ctx.state[key];
  return typeof v === 'number' ? v : dflt;
}
export function str(ctx: RigContext, key: string, dflt = ''): string {
  const v = ctx.state[key];
  return typeof v === 'string' ? v : dflt;
}
export function lostPart(ctx: RigContext, part: string): boolean {
  const v = ctx.state.lost;
  return v instanceof Set && v.has(part);
}

/** Long bone: shaft with knobbly epiphyses; `twin` draws two thin bones (forearm, shin). */
export function bonyLimb(m: Material, shift: number, r0: number, r1: number, twin = false): Draw {
  return (g, b, c) => {
    if (twin) {
      limb(g, b, r0 * 0.6, r1 * 0.6, m, c.light, shift, 1, b.len - 1, 1);
      limb(g, b, r0 * 0.5, r1 * 0.5, m, c.light, shift - 1, 1, b.len - 1, -1.3);
    } else {
      limb(g, b, r0, r1, m, c.light, shift, 1, b.len - 1);
    }
    const hi = PAL[m.ramp][m.base + 1 + shift]!;
    const hi2 = PAL[m.ramp][m.base + 2 + shift] ?? hi;
    const knob = (d: number) => {
      const [x, y] = along(b, d);
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3, hi);
      g.plot(Math.round(x) - (c.light[0] < 0 ? 1 : -1), Math.round(y) - 1, hi2);
    };
    knob(b.len);
    knob(0.5);
  };
}

/** Three-fingered bone claw at the end of a hand bone. */
export function boneClaw(shift: number, len = 5): Draw {
  return (g, b) => {
    const c = shift < 0 ? B[3]! : B[5]!;
    const d = shift < 0 ? B[2]! : B[4]!;
    const [x0, y0] = along(b, 0);
    for (const [k, side] of [[1, 2], [1.1, 0.5], [1, -1]] as const) {
      const [mx, my] = along(b, len * k * 0.55, side * 0.6);
      const [x1, y1] = along(b, len * k, side);
      g.line(Math.round(x0), Math.round(y0), Math.round(mx), Math.round(my), c);
      g.line(Math.round(mx), Math.round(my), Math.round(x1), Math.round(y1), d);
    }
  };
}

/** Dark red sinew strand across a joint. */
export function sinew(d: number, side: number, len: number, color = BL[2]!): Draw {
  return (g, b) => {
    const [x, y] = along(b, d, side);
    g.line(Math.round(x), Math.round(y), Math.round(x + side), Math.round(y + len), color);
  };
}

/** The player's gore setting as the rig sees it (`ctx.state.gore`): 'off' = dry dark stumps, 'reduced' = no drips. */
export function goreOf(ctx: RigContext): 'off' | 'reduced' | 'full' {
  const v = ctx.state.gore;
  return v === 'off' || v === 'reduced' ? v : 'full';
}

/** A stump with the gore setting off: the limb is gone (that is game information) under a dark, dry cap. */
function dryStump(g: PixelBuffer, x: number, y: number, s: number, bone: boolean): void {
  g.fillRect(x - 2 * s, y - s, 4 * s, 3 * s, S[2]!);
  g.fillRect(x - s, y - s, 2 * s, 2 * s, S[4]!);
  if (bone) {
    g.plot(x, y - 2 * s, B[5]!);
    g.plot(x + s, y - 2 * s - 1, B[4]!);
  } else {
    g.hline(x - 2 * s, x + 2 * s - 1, y - s, S[5]!);
  }
}

/** Splintered bone + clotted grave-ichor: undead stumps ooze, they do not spurt. */
export function boneStumpOf(size = 1, ichor: readonly number[] = BL): StumpFn {
  return (g, b, ctx) => {
    const x = Math.round(b.x0);
    const y = Math.round(b.y0);
    const s = size;
    const gore = goreOf(ctx);
    if (gore === 'off') return dryStump(g, x, y, s, true);
    g.fillRect(x - 2 * s, y - s, 4 * s, 3 * s, ichor[2]!);
    g.fillRect(x - s, y - s, 2 * s, 2 * s, ichor[4]!);
    g.plot(x, y - 2 * s, B[6]!);
    g.plot(x + s, y - 3 * s, B[5]!);
    g.plot(x - s, y - 3 * s, B[4]!);
    if (s > 1) {
      g.plot(x + 1, y - 2 * s - 1, B[7]!);
      g.plot(x - 2, y - s - 1, B[5]!);
      g.plot(x + 2 * s - 1, y - s - 1, B[4]!);
    }
    if (gore === 'reduced') return;
    // a slow clotted drip
    const drip = 2 + (Math.floor(stepTime(ctx.t, 8) / 250) % 3);
    for (let i = 0; i < drip; i++) g.plot(x, y + 2 * s + i, i < 1 ? ichor[3]! : ichor[2]!);
    g.plot(x - 1, y + 2 * s + 1, ichor[1]!);
  };
}

/** Decapitation stump: a vertebra nub with a white splintered tip, a ring of ichor that wells up and falls back. */
export function neckStumpOf(size = 1, ichor: readonly number[] = BL): StumpFn {
  return (g, b, ctx) => {
    const x = Math.round(b.x0);
    const y = Math.round(b.y0);
    const s = size;
    const gore = goreOf(ctx);
    if (gore === 'off') return dryStump(g, x, y + s, s, true);
    g.fillRect(x - 2 * s, y, 4 * s + 1, 2 * s, ichor[2]!);
    g.fillRect(x - s, y, 2 * s + 1, s, ichor[4]!);
    g.plot(x, y - 1, B[7]!);
    g.plot(x + 1, y - 1, B[5]!);
    g.plot(x - 1, y - 1, B[4]!);
    if (s > 1) {
      g.plot(x, y - 2, B[7]!);
      g.plot(x + 2, y - 1, B[4]!);
      g.plot(x - 2, y - 1, B[5]!);
    }
    g.plot(x - 2 * s, y + 2 * s, ichor[3]!);
    g.plot(x + 2 * s, y + 2 * s, ichor[1]!);
    if (gore === 'reduced') return;
    const pulse = [0, 2, 3, 1][Math.floor(stepTime(ctx.t, 10) / 100) % 4]!;
    for (let i = 0; i < pulse; i++) g.plot(x + (i === 2 ? 1 : 0), y - 2 - i - (s > 1 ? 1 : 0), i % 2 ? ichor[3]! : ichor[5]!);
  };
}

/** Torn living/rotting flesh stump: wet ring, bone end, blood running off it (pulsing). */
export function fleshStumpOf(size = 1, blood: readonly number[] = BL, top = 5): StumpFn {
  return (g, b, ctx) => {
    const x = Math.round(b.x0);
    const y = Math.round(b.y0);
    const w = 3 + size * 2;
    const gore = goreOf(ctx);
    if (gore === 'off') return dryStump(g, x, y, Math.max(1, Math.round(w / 4)), false);
    g.fillEllipse(x - Math.floor(w / 2), y - Math.floor(w / 2) + 1, w, w - 1, blood[top - 1]!);
    g.hline(x - Math.floor(w / 2) + 1, x + Math.floor(w / 2) - 1, y + Math.floor(w / 2) - 1, blood[2]!);
    g.plot(x - 1, y - 1, blood[top + 1] ?? blood[top]!);
    g.plot(x, y, B[7]!);
    g.plot(x + 1, y, B[5]!);
    if (gore === 'reduced') return;
    const drip = 2 + (Math.floor(stepTime(ctx.t, 8) / 125) % 4);
    for (let i = 2; i < 2 + drip; i++) g.plot(x, y + i + size, i < 3 ? blood[top]! : blood[3]!);
    g.plot(x + 1, y + 2 + size, blood[3]!);
  };
}

// ---- small skulls (bone masses, piles, crowns) -----------------------------------------------------------------

/**
 * A small front-facing skull, `s` px wide (5..13), top-left at (x, y): cranium, two sockets, nasal notch, teeth.
 * `shift` moves it along the bone ramp (-2 = in shadow); `eye` puts a glow in the sockets.
 */
export function miniSkull(g: PixelBuffer, x: number, y: number, s: number, shift = 0, eye = 0, lightX = -1): void {
  const c = (i: number) => B[Math.max(0, Math.min(7, i + shift))]!;
  const h = Math.round(s * 1.1);
  x = Math.round(x);
  y = Math.round(y);
  const cr = Math.round(h * 0.68);
  g.fillEllipse(x, y, s, cr + 1, (px, py) => {
    const lit = (lightX < 0 ? px - x : x + s - 1 - px) < s * 0.35 && py - y < cr * 0.45;
    const dark = (lightX < 0 ? px - x : x + s - 1 - px) > s * 0.72 || py - y > cr * 0.8;
    return lit ? c(6) : dark ? c(3) : c(5);
  });
  // jaw block
  const jw = Math.max(3, Math.round(s * 0.62));
  const jx = x + Math.floor((s - jw) / 2);
  g.fillRect(jx, y + cr - 1, jw, h - cr + 1, c(4));
  // teeth: alternating light / dark
  for (let i = 0; i < jw; i++) g.plot(jx + i, y + h - 1, i % 2 ? c(1) : c(6));
  // sockets
  const sw = Math.max(1, Math.round(s * 0.24));
  const sh = Math.max(1, Math.round(s * 0.26));
  const sy = y + Math.round(cr * 0.5);
  const lx = x + Math.max(1, Math.round(s * 0.16));
  const rx = x + s - Math.max(1, Math.round(s * 0.16)) - sw;
  g.fillRect(lx, sy, sw, sh, INK);
  g.fillRect(rx, sy, sw, sh, INK);
  if (eye) {
    g.plot(lx + (sw > 1 ? 1 : 0), sy + (sh > 1 ? 1 : 0), eye);
    g.plot(rx, sy + (sh > 1 ? 1 : 0), eye);
  }
  if (s >= 7) g.plot(x + Math.floor(s / 2), sy + sh, c(1));
}

/**
 * Fill colour for a mass of packed bone (the ossuary wall come alive): staggered courses of femur heads with dark
 * mortar between them. `s` is the light-facing value (-1..1) of the surface the texture sits on.
 */
export function boneMass(x: number, y: number, s: number, seed = 0, pitch = 5): number {
  const row = Math.floor(y / pitch);
  const ox = (row & 1) * Math.floor(pitch / 2) + (hash3(row, seed, 3) % 2);
  const cx = (((x + ox) % pitch) + pitch) % pitch;
  const cy = ((y % pitch) + pitch) % pitch;
  const dx = cx - (pitch - 1) / 2;
  const dy = cy - (pitch - 1) / 2;
  const d = dx * dx + dy * dy;
  const r = ((pitch - 1) / 2) * ((pitch - 1) / 2);
  const base = s > 0.45 ? 5 : s > 0 ? 4 : s > -0.45 ? 3 : 2;
  if (d > r + 0.3) return B[Math.max(0, base - 2)]!;
  const k = hash3(Math.floor((x + ox) / pitch), row, seed + 7) % 9;
  const lit = dx + dy < -0.9 ? 1 : dx + dy > 1.2 ? -1 : 0;
  return B[Math.max(0, Math.min(7, base + lit - (k === 0 ? 1 : 0)))]!;
}

// ---- cloth -----------------------------------------------------------------------------------------------------

/** Cloth fill with vertical folds and a frayed hem: `top` is the y the folds hang from, `tones` dark..light (4). */
export function ragFill(ox: number, top: number, bottom: number, tones: readonly [number, number, number, number], seed = 0, fray = 4): (x: number, y: number) => number {
  return (x, y) => {
    const v = y - top;
    if (y > bottom - fray && hash3(x - ox, 1, seed + 5) % 3 === 0 && hash3(x - ox, y, seed + 6) % 2 === 0) return 0;
    if (v < 1) return tones[3];
    const fold = (((x - ox + 60) % 5) + 5) % 5;
    if (fold === 0) return tones[0];
    if (fold === 1 && v < 9) return tones[2];
    if (fold === 3 && v > 3) return tones[2];
    return tones[1];
  };
}

/** A soft glow blob drawn as hard pixels (ghost-fire, marrow light): core colour and one or two halo steps. */
export function glowDot(g: PixelBuffer, x: number, y: number, r: number, core: number, mid: number, rim?: number): void {
  x = Math.round(x);
  y = Math.round(y);
  for (let j = -r; j <= r; j++) {
    for (let i = -r; i <= r; i++) {
      const d = Math.hypot(i, j);
      if (d > r + 0.3) continue;
      g.plot(x + i, y + j, d < r * 0.45 ? core : d < r * 0.8 || !rim ? mid : rim);
    }
  }
}

export function toneFill(m: Material, lightX: number, cx: number, scale = 0.1, bias = 0.15): (x: number, y: number) => number {
  return (x, y) => tone(m, (lightX < 0 ? cx - x : x - cx) * scale + bias, x, y);
}

export { along, limb, pt };
export type { BoneXf };
