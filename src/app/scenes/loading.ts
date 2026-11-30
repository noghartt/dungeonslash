/**
 * The loading scene: what the stage shows while a loading job warms the procedural art (src/app/loading.ts).
 * A wall niche in the dark with one candle burning in it — the flame is the fx layer's cellular fire, the masonry
 * is relit by it every frame, so the niche breathes with the flicker — and under it an iron-bound bar that fills
 * with blood as the job goes. The words (where the hunter is going, a line of flavour, the step) are the UI's
 * (app/loading-view.tsx), set in the theme's fonts over this picture.
 *
 * Everything is drawn in code on the master palette. It repaints at LOADING_FPS and costs about a millisecond, so
 * the warm-up keeps nearly all of every frame.
 */
import { PixelBuffer } from '../../render/pixel/buffer';
import { putBuffer } from '../../render/pixel/canvas';
import { bayer4 } from '../../render/pixel/dither';
import { AMBIENT, LIGHT, LightMap } from '../../render/pixel/light';
import { INK, PAL } from '../../render/pixel/palette';
import { hash3 } from '../../render/pixel/prng';
import { loadingArtV2 } from '../../render/env/v2/scenes';
import { drawSkull } from '../../render/fp/env/skull';
import { fireSprite } from '../../render/fp/fx';
import type { Scene, SceneContext } from '../../render/stage';
import { loading, loadingProgress } from '../loading';

export const LOADING_FPS = 10;

/** The niche panel on the 640 × 360 frame. */
const NICHE = { x: 200, y: 14, w: 240, h: 204 } as const;
/** The bar's trough (the frame is drawn around it). */
export const LOADING_BAR = { x: 170, y: 264, w: 300, h: 8 } as const;

const ST = PAL.stone;
const BN = PAL.bone;
const BL = PAL.blood;
const FE = PAL.steel;

/** Where the wick is, in panel pixels (the procedural niche; a painted one of the v2 pack brings its own). */
const PAINTED_WICK = { x: 120, y: 112 } as const;
const WICK = PAINTED_WICK;

/** The niche, fully lit (the light map darkens it): masonry, the pointed recess, the ledge, skulls, the candle. */
function paintNiche(): PixelBuffer {
  const { w, h } = NICHE;
  const g = new PixelBuffer(w, h);
  // the wall: running bond, a little wear
  const COURSE = 12;
  const BRICK = 26;
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / COURSE);
    const off = row % 2 ? BRICK / 2 : 0;
    for (let x = 0; x < w; x++) {
      const bx = Math.floor((x + off) / BRICK);
      const mortar = y % COURSE === 0 || (x + off) % BRICK === 0;
      const tone = 3 + (hash3(bx, row, 7) % 3);
      const worn = hash3(x >> 1, y >> 1, 31) % 23 === 0;
      const top = y % COURSE === 1;
      g.set(x, y, mortar ? ST[1]! : ST[Math.max(2, tone + (top ? 1 : 0) - (worn ? 1 : 0))]!);
    }
  }
  // the recess: a pointed arch, two centres
  const cx = 120;
  const spring = 104;
  const half = 58;
  const ledge = 156;
  const inArch = (x: number, y: number, grow: number): boolean => {
    if (y >= spring) return Math.abs(x - cx) <= half + grow && y < ledge;
    // each side is an arc centred on the opposite springing point
    const r = half * 2 + grow;
    const dl = Math.hypot(x - (cx - half), y - spring);
    const dr = Math.hypot(x - (cx + half), y - spring);
    return dl <= r && dr <= r;
  };
  for (let y = 0; y < ledge; y++) {
    for (let x = 0; x < w; x++) {
      if (inArch(x, y, 0)) {
        // the back of the niche: darker stone in narrow courses, a tongue of soot above the flame
        const course = y % 8 === 2 || (x + (Math.floor((y + 6) / 8) % 2 ? 9 : 0)) % 18 === 0;
        const soot = Math.abs(x - cx) < 9 - (WICK.y - y) * 0.09 && y < WICK.y - 30 && y > WICK.y - 96;
        g.set(x, y, soot ? ST[1]! : course ? ST[1]! : ST[2]!);
      } else if (inArch(x, y, 5)) {
        // the moulding: lit on the left flank, dark on the right
        const inner = inArch(x, y, 2);
        g.set(x, y, x < cx ? (inner ? ST[6]! : ST[5]!) : inner ? ST[4]! : ST[3]!);
      }
    }
  }
  // the ledge slab
  g.fillRect(cx - half - 12, ledge, half * 2 + 24, 9, ST[5]!);
  g.hline(cx - half - 12, cx + half + 11, ledge, ST[7]!);
  g.hline(cx - half - 12, cx + half + 11, ledge + 8, ST[2]!);
  g.fillRect(cx - half - 8, ledge + 9, half * 2 + 16, 3, ST[1]!);
  // a keystone with a cut cross over the arch
  g.fillRect(cx - 7, 4, 14, 18, ST[5]!);
  g.vline(cx - 7, 4, 21, ST[6]!);
  g.vline(cx + 6, 4, 21, ST[3]!);
  g.vline(cx, 8, 18, ST[1]!);
  g.hline(cx - 3, cx + 3, 11, ST[1]!);
  // those who waited here before
  drawSkull(g, cx - 50, ledge - 21, 22, { seed: 3 });
  drawSkull(g, cx + 28, ledge - 17, 18, { seed: 8, shift: -1 });
  drawSkull(g, cx + 44, ledge - 12, 12, { seed: 5, shift: -2 });
  // the candle: a fat tallow stub, guttered down one side
  const top = WICK.y + 2;
  for (let y = top; y < ledge; y++) {
    for (let x = cx - 9; x <= cx + 8; x++) {
      const k = (x - (cx - 9)) / 17;
      g.set(x, y, k < 0.22 ? BN[6]! : k < 0.62 ? BN[5]! : k < 0.86 ? BN[4]! : BN[3]!);
    }
  }
  g.hline(cx - 8, cx + 7, top, BN[7]!);
  g.hline(cx - 5, cx + 4, top + 1, BN[4]!); // the melted well
  // runs of wax
  for (const [dx, len] of [[-9, 22], [-6, 13], [3, 9], [7, 30], [8, 18]] as const) {
    g.vline(cx + dx, top + 1, top + len, BN[6]!);
    g.set(cx + dx, top + len + 1, BN[7]!);
  }
  // the pool on the slab
  g.fillEllipse(cx - 17, ledge - 3, 34, 6, BN[4]!);
  g.hline(cx - 12, cx + 9, ledge - 3, BN[6]!);
  // wick
  g.vline(cx, WICK.y - 1, top, INK);
  return g;
}

export class LoadingScene implements Scene {
  private t = 0;
  private step = -1;
  private readonly frame = new PixelBuffer(640, 360);
  private niche: PixelBuffer | null = null;
  private lit: PixelBuffer | null = null;
  private emissive: Uint8Array | null = null;
  private light: LightMap | null = null;
  /** the bar never runs backwards while one screen is up (two jobs in a row share it) */
  private shown = 0;
  /** repaints so far (tests, profiling) */
  paints = 0;

  enter(_ctx: SceneContext): void {
    this.step = -1;
    this.shown = 0;
  }

  update(dtMs: number): void {
    this.t += dtMs;
  }

  render(g: CanvasRenderingContext2D): void {
    const step = Math.floor(this.t / (1000 / LOADING_FPS));
    if (step !== this.step) {
      this.step = step;
      this.paint(step * (1000 / LOADING_FPS));
    }
    putBuffer(g, this.frame);
  }

  exit(): void {
    // keep the painted niche: the next loading screen is up at once
  }

  /** Paint the frame for time `tMs` at the job's progress (also used by tests). */
  paint(tMs: number, progress: number = loadingProgress(loading.peek())): PixelBuffer {
    const f = this.frame;
    f.clear(ST[0]!);
    this.paints += 1;

    // ---- the niche, lit by its candle --------------------------------------------------------------------------
    // assets v2 (ADR 0036): the pack's painted niche when it is there (same panel, its own wick); while it is
    // still on its way at the first boot the wall stays dark, so the niche is never painted twice
    const v2 = loadingArtV2(NICHE.w, NICHE.h);
    if (v2 === 'pending') return this.bar(tMs, progress);
    const niche = v2 ? v2.niche : (this.niche ??= paintNiche());
    const WICK = v2 ? v2.wick : PAINTED_WICK;
    const lit = (this.lit ??= new PixelBuffer(NICHE.w, NICHE.h));
    const em = (this.emissive ??= new Uint8Array(NICHE.w * NICHE.h));
    const lm = (this.light ??= new LightMap(NICHE.w, NICHE.h, { ambient: AMBIENT.pitch, steps: 7, edge: 0.4, vignette: 0.5 }));
    lit.data.set(niche.data);
    em.fill(0);
    const flame = fireSprite('candle', tMs, 520, { seed: 4, fixture: false });
    const fx = WICK.x - flame.ox;
    const fy = WICK.y - flame.oy;
    for (let y = 0; y < flame.buf.h; y++) {
      for (let x = 0; x < flame.buf.w; x++) {
        const c = flame.buf.data[y * flame.buf.w + x]!;
        const X = fx + x;
        const Y = fy + y;
        if (c >>> 24 === 0 || X < 0 || Y < 0 || X >= NICHE.w || Y >= NICHE.h) continue;
        lit.data[Y * NICHE.w + X] = c;
        em[Y * NICHE.w + X] = 1;
      }
    }
    lm.render(
      [
        { x: WICK.x, y: WICK.y - 10, radius: 150, color: LIGHT.candle, intensity: 1.5, flicker: 0.22, seed: 5, falloff: 1.5 },
        { x: WICK.x, y: WICK.y - 4, radius: 74, color: LIGHT.candle, intensity: 1.5, flicker: 0.3, seed: 9, falloff: 1.1 },
      ],
      tMs,
    );
    lm.apply(lit, em);
    // the wall falls away into the dark at the panel's edges
    const { x: nx, y: ny, w: nw, h: nh } = NICHE;
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const d = Math.max(Math.abs(x - nw / 2) / (nw / 2), Math.abs(y - nh * 0.52) / (nh * 0.52));
        if (d > 0.72 && (d - 0.72) / 0.28 > bayer4(x, y)) continue;
        f.data[(ny + y) * f.w + nx + x] = lit.data[y * nw + x]!;
      }
    }

    return this.bar(tMs, progress);
  }

  /** The iron-bound bar filling with blood, into the frame. */
  private bar(tMs: number, progress: number): PixelBuffer {
    const f = this.frame;
    // ---- the bar -----------------------------------------------------------------------------------------------
    this.shown = Math.max(this.shown, Math.max(0, Math.min(1, progress)));
    const { x, y, w, h } = LOADING_BAR;
    // iron frame with end caps and rivets
    f.fillRect(x - 4, y - 4, w + 8, h + 8, INK);
    f.fillRect(x - 3, y - 3, w + 6, h + 6, FE[2]!);
    f.hline(x - 3, x + w + 2, y - 3, FE[4]!);
    f.hline(x - 3, x + w + 2, y + h + 2, FE[1]!);
    f.fillRect(x - 1, y - 1, w + 2, h + 2, INK);
    f.fillRect(x, y, w, h, ST[1]!);
    for (const cap of [x - 9, x + w + 3]) {
      f.fillRect(cap, y - 5, 6, h + 10, INK);
      f.fillRect(cap + 1, y - 4, 4, h + 8, FE[3]!);
      f.vline(cap + 1, y - 4, y + h + 3, FE[5]!);
      f.set(cap + 3, y - 2, FE[6]!);
      f.set(cap + 3, y + h + 1, FE[6]!);
    }
    for (let i = 1; i < 10; i++) f.vline(x + Math.round((w * i) / 10), y, y + 1, ST[3]!);
    // blood: body, a wet top line, a dark foot, the meniscus and a drip under it
    const fill = Math.round(w * this.shown);
    if (fill > 0) {
      f.fillRect(x, y, fill, h, BL[3]!);
      f.hline(x, x + fill - 1, y, BL[5]!);
      f.hline(x, x + fill - 1, y + 1, BL[4]!);
      f.hline(x, x + fill - 1, y + h - 1, BL[2]!);
      for (let i = 0; i < fill; i += 7) if (hash3(i, 3, 11) % 3 === 0) f.set(x + i, y + 2 + (hash3(i, 5, 2) % 3), BL[2]!);
      f.vline(x + fill - 1, y, y + h - 1, BL[6]!);
      if (fill < w) {
        const drip = Math.floor(tMs / 100) % 8;
        f.set(x + fill - 1, y + h + 3 + drip, BL[4]!);
        if (drip > 2) f.set(x + fill - 1, y + h + 2 + drip, BL[2]!);
      }
    }
    return f;
  }
}
