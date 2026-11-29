// The wall the frame hangs on: everything of the window outside the game (DOM-free, master palette).
//
// Night-stone ashlar in running bond, centred on the game so it does not crawl when the window is resized; lit
// top edges, chipped arrises, damp stains low on the blocks, the frame's contact shadow down-right of it (the key
// light is upper left), warm pools under its candles and a vignette that sinks into ink toward the window edges —
// so at least the outer letterbox is the darkest value plane and the game stays the brightest thing on screen.

import { PixelBuffer } from '../pixel/buffer';
import { bayer4 } from '../pixel/dither';
import { PAL } from '../pixel/palette';
import { hash3, valueNoise2 } from '../pixel/prng';
import { frameArt, lightLevel, type FrameArt, type FrameLight } from './art';
import { VIEW_H, VIEW_W, type BackdropGrid, type FrameSpec } from './layout';

const COURSE = 14;
/** Joints fall on a 12 px module: blocks are 1–3 modules long (irregular ashlar, never a brick grid). */
const MODULE = 12;
const INK = PAL.stone[0]!;

/**
 * Wall tones: [cold step] → colour, a hue-shifted dark ramp (indigo night into neutral stone). Under a candle the
 * wall warms one notch per band (→ stone → rust) and stays dark: the light belongs to the frame.
 */
const WALL_COLD = [PAL.stone[1]!, PAL.night[1]!, PAL.stone[3]!, PAL.night[3]!];
const WALL_WARM1 = [PAL.stone[2]!, PAL.stone[3]!, PAL.stone[4]!, PAL.stone[5]!];
const WALL_WARM2 = [PAL.rust[1]!, PAL.rust[2]!, PAL.rust[3]!, PAL.rust[4]!];
function wallColor(step: number, level: number): number {
  if (step < 0) return INK;
  const s = Math.min(3, step);
  if (level <= 0) return WALL_COLD[s]!;
  if (level === 1) return WALL_WARM1[s]!;
  return WALL_WARM2[Math.min(3, s + level - 2)]!;
}

/** Is there a joint at module boundary `k` of a course? (Forced every 3 modules.) */
const joint = (k: number, course: number, seed: number): boolean => ((k % 3) + 3) % 3 === 0 || hash3(k, course, seed + 17) % 3 === 0;

/** One block of a course: where it starts, how long it is, its hash. */
interface Block {
  x0: number;
  len: number;
  h: number;
}

function blockAt(unit: number, course: number, seed: number): Block {
  let start = unit;
  while (!joint(start, course, seed)) start--;
  let end = unit + 1;
  while (!joint(end, course, seed)) end++;
  return { x0: start * MODULE, len: (end - start) * MODULE, h: hash3(start, course, seed) };
}

/** Cold step of the masonry at (xx, yy) inside block `b` (−1 = ink mortar). `X`, `Y` = wall coordinates. */
function masonry(b: Block, xx: number, yy: number, X: number, Y: number, seed: number): number {
  const { len, h } = b;
  // mortar joints, and arrises chipped at some block corners
  if (yy === COURSE - 1 || xx === len - 1) return -1;
  if ((h & 3) === 0 && (xx <= 1 || xx >= len - 3) && (yy <= 0 || yy >= COURSE - 2)) return -1;
  let step = (h >>> 3) % 5 === 0 ? 0 : 1;
  // a lit top arris (the light is upper left), the lower course of each block in shade
  if (yy === 0 && xx > 0) step += 1;
  else if (yy >= COURSE - 3 || xx === len - 2) step -= 1;
  // a hairline crack in some blocks, stepping down along the stress
  if ((h >>> 8) % 5 === 0) {
    const cx = 3 + ((h >>> 12) % Math.max(1, len - 8));
    if (yy >= 2 && yy < COURSE - 3 && xx === cx + (yy >> 2)) step -= 1;
  }
  // pitting in slow patches (clusters, never single-pixel noise)
  if (step > 0 && valueNoise2(X / 7, Y / 5, seed) > 0.72) step -= 1;
  return step < 0 ? 0 : step > 2 ? 2 : step;
}

/**
 * The backdrop for a window: wall + vignette + candle light + the frame (if any), `grid.cols × grid.rows` view px
 * with the game's top-left at (`grid.gx`, `grid.gy`). The game rect itself is left ink (the game covers it).
 */
export function backdropArt(grid: BackdropGrid, spec: FrameSpec, seed = 7): PixelBuffer {
  return wallAround(grid.cols, grid.rows, { x: grid.gx, y: grid.gy, w: VIEW_W, h: VIEW_H }, frameArt(spec, seed), seed);
}

/**
 * The wall around any rect (`hole`, left ink: something covers it) with a frame hung round it (`frame.gx/gy` =
 * the hole's top-left in the frame's buffer): the game in its window, or a plaque of the shell (ADR 0027).
 */
export function wallAround(cols: number, rows: number, hole: { x: number; y: number; w: number; h: number }, frame: FrameArt | null, seed = 7): PixelBuffer {
  const gx = hole.x;
  const gy = hole.y;
  const out = new PixelBuffer(cols, rows);
  const fx = frame ? gx - frame.gx : 0;
  const fy = frame ? gy - frame.gy : 0;
  const lights: FrameLight[] = frame ? frame.lights.map((l) => ({ x: l.x + fx, y: l.y + fy, r: l.r * 0.9 })) : [];
  const cxW = gx + hole.w / 2;
  const cyW = gy + hole.h / 2;
  const gx1 = gx + hole.w;
  const gy1 = gy + hole.h;
  // the vignette: one step darker every `ring` px away from the game, the outer letterbox sinks into ink
  const ring = 40;
  const frameAlpha = (x: number, y: number): boolean => {
    if (!frame) return false;
    const bx = x - fx;
    const by = y - fy;
    return bx >= 0 && by >= 0 && bx < frame.buf.w && by < frame.buf.h && frame.buf.data[by * frame.buf.w + bx]! >>> 24 !== 0;
  };
  const data = out.data;
  for (let y = 0; y < rows; y++) {
    const Y = y - cyW;
    const course = Math.floor(Y / COURSE);
    const yy = Y - course * COURSE;
    const shift = hash3(course, 0, seed) % (MODULE * 3);
    const dy = y < gy ? gy - y : y >= gy1 ? y - gy1 + 1 : 0;
    let block: Block | null = null;
    let blockUnit = Number.NaN;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (dy === 0 && x >= gx && x < gx1) {
        // the game covers this: ink, and jump to its right edge
        data.fill(INK, i, y * cols + gx1);
        x = gx1 - 1;
        continue;
      }
      if (frameAlpha(x, y)) continue; // the frame is blitted over it
      const X = x - cxW;
      const xs = X + shift;
      const unit = Math.floor(xs / MODULE);
      if (unit !== blockUnit || !block) {
        if (!block || xs < block.x0 || xs >= block.x0 + block.len) block = blockAt(unit, course, seed);
        blockUnit = unit;
      }
      const m = masonry(block, xs - block.x0, yy, X, Y, seed);
      let step = m;
      const dx = x < gx ? gx - x : x >= gx1 ? x - gx1 + 1 : 0;
      const sink = Math.sqrt(dx * dx + dy * dy) / ring;
      let drop = Math.floor(sink);
      if (sink - drop > 0.6 && (sink - drop - 0.6) / 0.4 > bayer4(x, y)) drop += 1;
      // far away the blocks sink to the darkest step but keep their lit arris: texture, never flat black
      if (m >= 0) step = Math.max(m >= 2 ? 1 : 0, m - drop);
      // the frame's contact shadow, cast down and right
      if (frame) {
        if (frameAlpha(x - 1, y - 1)) step = -1;
        else if (step > 0 && (frameAlpha(x - 2, y - 3) || frameAlpha(x - 3, y - 2))) step = 0;
      }
      const level = step >= 0 && lights.length ? lightLevel(lights, x, y) : 0;
      data[i] = wallColor(step, level);
    }
  }
  if (frame) out.blit(frame.buf, fx, fy);
  return out;
}
