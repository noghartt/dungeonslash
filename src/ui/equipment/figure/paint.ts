/**
 * A tiny volumetric painter for the equipment doll (DOM-free, master palette only): shapes (capsules, ellipses,
 * polygons) carry a surface normal, each pixel is lit by the warm candle key from below-right-front and quantised
 * onto a material's colour list (dark → light, hue-shifted: shadows lean violet/indigo, lights lean warm), with a
 * sharp terminator. A tag map remembers which piece painted each pixel (trims, wounds, rim light).
 */
import { PixelBuffer } from '../../../render/pixel/buffer';
import { PAL } from '../../../render/pixel/palette';
import { noise3 } from '../../../render/pixel/prng';

export const S = PAL.stone;
export const BN = PAL.bone;
export const BL = PAL.blood;
export const RU = PAL.rust;
export const FL = PAL.flesh;
export const GO = PAL.gold;
export const VI = PAL.violet;
export const TE = PAL.teal;
export const ST = PAL.steel;
export const SI = PAL.sick;
export const NI = PAL.night;

const c = (ramp: readonly number[], ...i: number[]): number[] => i.map((k) => ramp[k]!);

/** Colour lists, darkest first. Darkest steps cross into violet / stone (STYLE v2 rule 10). */
const N = PAL.night;
export const MAT = {
  flesh: [N[1]!, N[2]!, ...c(FL, 0, 1, 2, 3, 4, 5)],
  fleshPale: [N[1]!, N[2]!, VI[2]!, ...c(FL, 1, 2, 3, 4, 5)],
  fleshDirty: [N[1]!, N[2]!, ...c(FL, 0, 1, 2, 3), RU[6]!],
  linen: [N[0]!, N[1]!, N[2]!, ...c(S, 3, 4), BN[2]!, BN[3]!],
  leather: [N[0]!, N[1]!, N[2]!, ...c(RU, 2, 3, 4, 5)],
  darkLeather: [N[0]!, N[1]!, N[2]!, ...c(RU, 1, 2, 3, 4)],
  robe: [N[1]!, N[2]!, ...c(BN, 0, 1, 2, 3, 4)],
  occult: [N[0]!, N[1]!, ...c(VI, 1, 2, 3, 4, 5)],
  coat: [N[0]!, N[1]!, N[2]!, ...c(RU, 1, 2, 3, 4), RU[5]!],
  steel: [N[1]!, N[2]!, ...c(ST, 2, 3, 4, 5, 6, 7)],
  iron: [N[0]!, N[1]!, ...c(ST, 2, 3, 4, 5)],
  gold: [RU[1]!, ...c(GO, 2, 3, 4, 5, 6)],
  bone: [N[1]!, N[2]!, ...c(BN, 1, 2, 3, 4, 5, 6)],
  wood: [N[0]!, N[1]!, ...c(RU, 1, 2, 3, 4, 5)],
  bandage: [S[2]!, ...c(BN, 2, 3, 4, 5)],
  hairGrey: [S[1]!, ...c(S, 3, 5, 7, 8)],
  hairBrown: [S[0]!, ...c(RU, 1, 2, 3, 4)],
  hairBlack: [S[0]!, S[1]!, VI[1]!, S[3]!, VI[3]!],
  blood: [BL[1]!, BL[2]!, BL[3]!, BL[4]!, BL[5]!],
} as const satisfies Record<string, readonly number[]>;
export type MatId = keyof typeof MAT;

/** Key light: candles below, right and in front of the figure (x right, y down, z toward the viewer). */
const KEY = (() => {
  const v = [0.66, 0.32, 0.66];
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return v.map((k) => k / l) as [number, number, number];
})();
const AMBIENT = 0.04;

/** Candle-lit value of a surface: a dark ambient, a steep key with a sharp terminator (no pillow shading). */
export function lit(mat: readonly number[], nx: number, ny: number, nz: number, bias = 0): number {
  const d = nx * KEY[0] + ny * KEY[1] + nz * KEY[2];
  const k = d <= 0.12 ? 0 : Math.pow(d, 1.6);
  const s = Math.max(0, Math.min(0.999, AMBIENT + (1 - AMBIENT) * k + bias));
  return mat[Math.floor(s * mat.length)]!;
}

export class Painter {
  readonly buf: PixelBuffer;
  /** Who painted each pixel (0 = nobody). */
  readonly tags: Uint8Array;

  constructor(w: number, h: number) {
    this.buf = new PixelBuffer(w, h);
    this.tags = new Uint8Array(w * h);
  }

  /** Surface relief added to the light of every lit pixel (cloth folds, creases, a specular streak on steel). */
  relief: (x: number, y: number, tag: number, nx: number, nz: number) => number = () => 0;

  put(x: number, y: number, col: number, tag: number): void {
    if (x < 0 || y < 0 || x >= this.buf.w || y >= this.buf.h) return;
    this.buf.data[y * this.buf.w + x] = col >>> 0;
    this.tags[y * this.buf.w + x] = tag;
  }

  tag(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.buf.w || y >= this.buf.h ? 0 : this.tags[y * this.buf.w + x]!;
  }

  /** A tapered capsule a→b (radii ra → rb), lit as a cylinder with round ends. `t0..t1` keeps only a part of it. */
  capsule(ax: number, ay: number, bx: number, by: number, ra: number, rb: number, mat: readonly number[], tag: number, o: { t0?: number; t1?: number; bias?: number; flat?: number; round?: boolean } = {}): void {
    const t0 = o.t0 ?? 0;
    const t1 = o.t1 ?? 1;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const r = Math.max(ra, rb);
    const x0 = Math.floor(Math.min(ax, bx) - r - 1);
    const x1 = Math.ceil(Math.max(ax, bx) + r + 1);
    const y0 = Math.floor(Math.min(ay, by) - r - 1);
    const y1 = Math.ceil(Math.max(ay, by) + r + 1);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const traw = ((px - ax) * dx + (py - ay) * dy) / len2;
        const t = Math.max(t0, Math.min(t1, traw));
        const cx = ax + dx * t;
        const cy = ay + dy * t;
        const rr = ra + (rb - ra) * t;
        const ex = px - cx;
        const ey = py - cy;
        const d2 = ex * ex + ey * ey;
        if (d2 > rr * rr) continue;
        let nx: number;
        let ny: number;
        if (o.round) {
          nx = ex / rr;
          ny = ey / rr;
        } else {
          // a cylinder: the normal only turns across the axis, so joined segments shade as one limb (no ball joints)
          const len = Math.sqrt(len2);
          const ux = dx / len;
          const uy = dy / len;
          const sp = Math.max(-1, Math.min(1, (-ex * uy + ey * ux) / rr));
          nx = -uy * sp;
          ny = ux * sp;
        }
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const f = o.flat ?? 0;
        this.put(x, y, lit(mat, nx * (1 - f), ny * (1 - f), nz + f, (o.bias ?? 0) + this.relief(x, y, tag, nx, nz)), tag);
      }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, mat: readonly number[], tag: number, bias = 0): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        const d = nx * nx + ny * ny;
        if (d > 1) continue;
        const nz = Math.sqrt(1 - d);
        this.put(x, y, lit(mat, nx, ny, nz, bias + this.relief(x, y, tag, nx, nz)), tag);
      }
  }

  /**
   * A polygon lit as a vertical cylinder (a torso, a skirt): the normal turns with the distance from `axisX`
   * over `halfW(y)`; `lean` tilts it down (positive faces the floor).
   */
  body(points: readonly (readonly [number, number])[], mat: readonly number[], tag: number, axisX: number, halfW: (y: number) => number, lean = 0, bias = 0): void {
    this.buf.fillPolygon(points, (x, y) => {
      const hw = Math.max(1, halfW(y));
      const nx = Math.max(-1, Math.min(1, (x + 0.5 - axisX) / hw));
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx));
      this.tags[y * this.buf.w + x] = tag;
      return lit(mat, nx * 0.9, lean, nz, bias + this.relief(x, y, tag, nx, nz));
    });
  }

  /** Recolour the pixels of `tag` touching a pixel of another tag below / beside (hems, cuffs, trims). */
  trim(tag: number, col: number | ((x: number, y: number) => number), sides: 'below' | 'all' = 'below'): void {
    const { w, h } = this.buf;
    const hits: number[] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (this.tags[y * w + x] !== tag) continue;
        const nb = sides === 'below' ? [this.tag(x, y + 1)] : [this.tag(x, y + 1), this.tag(x - 1, y), this.tag(x + 1, y), this.tag(x, y - 1)];
        if (nb.some((t) => t !== tag)) hits.push(x, y);
      }
    for (let i = 0; i < hits.length; i += 2) {
      const x = hits[i]!;
      const y = hits[i + 1]!;
      this.buf.data[y * w + x] = (typeof col === 'number' ? col : col(x, y)) >>> 0;
    }
  }

  /** Cold rim light: opaque pixels whose upper-left neighbour is empty (STYLE v2 rule 12), 1 px. */
  rim(colFor: (col: number, tag: number) => number | null): void {
    const { w, h, data } = this.buf;
    const src = data.slice();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (src[i]! >>> 24 === 0) continue;
        const left = x > 0 ? src[i - 1]! >>> 24 : 0;
        const up = y > 0 ? src[i - w]! >>> 24 : 0;
        // the moon is up and to the left: left edges, and top edges on the left half only
        if (left !== 0 && (up !== 0 || x > w / 2)) continue;
        // the lower body faces the candles: no cold rim below the hips
        if (y > h * 0.6) continue;
        // broken, not a wire: only the upper body catches the moon, in irregular runs
        if (y > h * 0.45 || noise3(x >> 1, y >> 2, 91) < 0.4) continue;
        const col = colFor(src[i]!, this.tags[i]!);
        if (col !== null) data[i] = col >>> 0;
      }
  }
}
