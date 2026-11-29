// A tiny software rasteriser for the hero's view models.
//
// The hands and weapons are real little solids (lathes, tubes, bevelled sheets, boxes) posed in front of the
// camera and projected with the frame's own focal length, so foreshortening, overlap and proportion are correct in
// every pose of every animation instead of being redrawn by hand per frame. What keeps it pixel art:
//   * no anti-aliasing, no blending: one palette colour per pixel, picked from a hue-shifted material ramp by a
//     banded light term (hard terminators, no dither: STYLE RULES v2 §13);
//   * surface detail (engravings, stitches, rust, runes, blood) is painted per pixel in the object's own
//     centimetres and never resampled, with a floor of one pixel for line work and a fade for detail that got too
//     small with distance (§6);
//   * inner lines come from depth / part edges in the ramp's darks, the ink outline only wraps the silhouette (§11);
//   * a cold rim on the edge facing the scene, a warm key from the hero's own light (§12, §18).
//
// Units: centimetres in view space (x right, y up, z into the screen). DOM-free and deterministic.

import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { FP_FOCAL, FP_H, FP_W, HORIZON_Y } from '../types';

export type V3 = readonly [number, number, number];

// ---- transforms ---------------------------------------------------------------------------------------------------

/** Rigid transform: rotation (row-major 3×3) then translation. */
export interface Mat {
  r: readonly number[];
  t: V3;
}

export const IDENT: Mat = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

export function mul(a: Mat, b: Mat): Mat {
  const A = a.r;
  const B = b.r;
  const r = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3]! * B[j]! + A[i * 3 + 1]! * B[3 + j]! + A[i * 3 + 2]! * B[6 + j]!;
  return { r, t: xf(a, b.t) };
}
export function xf(m: Mat, p: V3): V3 {
  const r = m.r;
  return [r[0]! * p[0] + r[1]! * p[1] + r[2]! * p[2] + m.t[0], r[3]! * p[0] + r[4]! * p[1] + r[5]! * p[2] + m.t[1], r[6]! * p[0] + r[7]! * p[1] + r[8]! * p[2] + m.t[2]];
}
export function xfDir(m: Mat, p: V3): V3 {
  const r = m.r;
  return [r[0]! * p[0] + r[1]! * p[1] + r[2]! * p[2], r[3]! * p[0] + r[4]! * p[1] + r[5]! * p[2], r[6]! * p[0] + r[7]! * p[1] + r[8]! * p[2]];
}
export const translate = (x: number, y: number, z: number): Mat => ({ r: IDENT.r, t: [x, y, z] });
export function rotX(a: number): Mat {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { r: [1, 0, 0, 0, c, -s, 0, s, c], t: [0, 0, 0] };
}
export function rotY(a: number): Mat {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { r: [c, 0, s, 0, 1, 0, -s, 0, c], t: [0, 0, 0] };
}
export function rotZ(a: number): Mat {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { r: [c, -s, 0, s, c, 0, 0, 0, 1], t: [0, 0, 0] };
}
/** Compose left to right in the order things are attached: `chain(parent, translate(..), rotZ(..))`. */
export function chain(...ms: Mat[]): Mat {
  let m = ms[0] ?? IDENT;
  for (let i = 1; i < ms.length; i++) m = mul(m, ms[i]!);
  return m;
}
/** Degrees → rotation about x, then y, then z (applied to a point in that order). */
export function euler(xDeg: number, yDeg: number, zDeg: number): Mat {
  const k = Math.PI / 180;
  return mul(rotZ(zDeg * k), mul(rotY(yDeg * k), rotX(xDeg * k)));
}
/** A frame at `p` whose +y axis points along `dir` (x, z chosen stable; `roll` radians about y). */
export function aim(p: V3, dir: V3, roll = 0): Mat {
  const y = norm(dir);
  const ref: V3 = Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const x = norm(cross(y, ref));
  const z = cross(x, y);
  const m: Mat = { r: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t: p };
  return roll ? mul(m, rotY(roll)) : m;
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export function norm(a: V3): V3 {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---- materials ----------------------------------------------------------------------------------------------------

/** What a paint function sees and may change for one visible pixel. */
export interface Paint {
  /** object coordinates in centimetres (meaning per primitive: see each one) */
  u: number;
  v: number;
  w: number;
  /** pixels per centimetre here (≈ 6 at the hand, ≈ 3 at a sword's tip): fade detail that is under a pixel */
  px: number;
  /** light 0..1 before banding (change it for grooves and bevels: −0.15 is about one step) */
  l: number;
  /** view-space normal */
  nx: number;
  ny: number;
  nz: number;
  /** ramp to shade with (swap it for inlays, stains, rust) */
  ramp: readonly number[];
  /** explicit colour (wins over ramp shading) */
  color: number;
  emissive: boolean;
  /** screen pixel, for stable ordered patterns */
  sx: number;
  sy: number;
}

export interface Material {
  /** palette colours dark → light; light 0 picks the first, 1 the last */
  ramp: readonly number[];
  /** 0 = matte; > 0 = a specular sliver (exponent), which may step one past the diffuse peak */
  spec?: number;
  /** per-pixel detail */
  paint?: (p: Paint) => void;
  /** alpha test in object centimetres: false = hole (notches, cages, torn cloth, chain links) */
  mask?: (u: number, v: number, w: number) => boolean;
  /** unlit and flagged in the emissive mask */
  emissive?: boolean;
  /** no cold rim on this material (flames, glass) */
  noRim?: boolean;
  /** scales the light before banding (dark leather 0.8, polished steel 1.1) */
  gain?: number;
  /** free marker copied into `Resolved.tag` for post passes (enchant aura, flame seats) */
  tag?: number;
}

export interface SolidLight {
  /** unit vector from the surface toward the warm key (the hero's own light) */
  key: V3;
  ambient: number;
  /** strength of the key */
  diffuse: number;
  /** weak opposite fill so the shadow side keeps its form */
  fill: number;
}

/** Default: warm key from below-right and near the camera (the hero's light), STYLE RULES v2 §18. */
export const KEY_LIGHT: SolidLight = { key: norm([0.66, -0.3, -0.69]), ambient: 0.1, diffuse: 0.92, fill: 0.14 };

// ---- the rasteriser -----------------------------------------------------------------------------------------------

const NEAR = 6;
const NIGHT_RAMP: readonly number[] = (PAL as unknown as Record<string, readonly number[]>).night ?? PAL.steel;
const COLD_RIM = NIGHT_RAMP[5]!;
const COLD_RIM_METAL = NIGHT_RAMP[7]!;

export interface Resolved {
  buf: PixelBuffer;
  emissive: Uint8Array;
  /** view-space depth per pixel (cm), 0 = empty. Live: valid until the solid's next `begin()`. */
  depth: Float32Array;
  /** part id per pixel, 0 = empty. Live: valid until the solid's next `begin()`. */
  part: Uint16Array;
  /** `Material.tag` per pixel */
  tag: Uint8Array;
}

export class Solid {
  readonly w: number;
  readonly h: number;
  readonly cx: number;
  readonly cy: number;
  readonly f: number;
  private readonly z: Float32Array;
  private readonly mat: Uint16Array;
  private readonly partBuf: Uint16Array;
  private readonly nrm: Float32Array;
  private readonly uvw: Float32Array;
  private readonly mats: Material[] = [];
  private readonly matIndex = new Map<Material, number>();
  // resolve scratch (cleared over the dirty box only)
  private readonly rampId: Uint16Array;
  private readonly idxOf: Int8Array;
  private readonly mark: Uint8Array;
  private curPart = 1;
  /** Mirror everything drawn in view x (the off hand is the main hand's mirror image; the light is not mirrored). */
  mirror = false;
  private x0 = 0;
  private y0 = 0;
  private x1 = -2;
  private y1 = -2;

  constructor(w = FP_W, h = FP_H, cx = FP_W / 2, cy = HORIZON_Y, f = FP_FOCAL) {
    this.w = w;
    this.h = h;
    this.cx = cx;
    this.cy = cy;
    this.f = f;
    this.z = new Float32Array(w * h);
    this.mat = new Uint16Array(w * h);
    this.partBuf = new Uint16Array(w * h);
    this.nrm = new Float32Array(w * h * 3);
    this.uvw = new Float32Array(w * h * 3);
    this.rampId = new Uint16Array(w * h);
    this.idxOf = new Int8Array(w * h);
    this.mark = new Uint8Array(w * h);
    this.begin();
  }

  begin(): this {
    if (this.x1 >= this.x0 && this.y1 >= this.y0) {
      // clear only what the last frame touched
      const { w } = this;
      for (let y = this.y0; y <= this.y1; y++) {
        const a = y * w + this.x0;
        const b = y * w + this.x1 + 1;
        this.z.fill(0, a, b);
        this.mat.fill(0, a, b);
        this.partBuf.fill(0, a, b);
      }
    } else if (this.x1 === -2) {
      this.z.fill(0);
      this.mat.fill(0);
      this.partBuf.fill(0);
    }
    this.mats.length = 0;
    this.matIndex.clear();
    this.curPart = 1;
    this.mirror = false;
    this.x0 = this.w;
    this.y0 = this.h;
    this.x1 = -1;
    this.y1 = -1;
    return this;
  }

  /** The pixel box touched since `begin()`: [x0, y0, x1, y1] (x1 < x0 when nothing was drawn). */
  dirtyBox(): [number, number, number, number] {
    return [this.x0, this.y0, this.x1, this.y1];
  }

  /** Start a new part: inner lines are drawn where parts meet. Returns its id. */
  part(): number {
    return ++this.curPart;
  }

  /** Screen position of a view-space point. */
  project(p: V3): [number, number] {
    const z = Math.max(NEAR, p[2]);
    return [this.cx + (this.f * (this.mirror ? -p[0] : p[0])) / z, this.cy - (this.f * p[1]) / z];
  }

  private matId(m: Material): number {
    let i = this.matIndex.get(m);
    if (i === undefined) {
      this.mats.push(m);
      i = this.mats.length;
      this.matIndex.set(m, i);
    }
    return i;
  }

  /**
   * One triangle: view-space positions, view-space normals (or one flat normal for all three) and paint
   * coordinates per vertex.
   */
  tri(m: Material, p0: V3, p1: V3, p2: V3, n0: V3, n1: V3, n2: V3, c0: V3, c1: V3, c2: V3): void {
    if (this.mirror) {
      p0 = [-p0[0], p0[1], p0[2]];
      p1 = [-p1[0], p1[1], p1[2]];
      p2 = [-p2[0], p2[1], p2[2]];
      const m0: V3 = [-n0[0], n0[1], n0[2]];
      n1 = n1 === n0 ? m0 : [-n1[0], n1[1], n1[2]];
      n2 = n2 === n0 ? m0 : [-n2[0], n2[1], n2[2]];
      n0 = m0;
    }
    const b0 = p0[2] < NEAR;
    const b1 = p1[2] < NEAR;
    const b2 = p2[2] < NEAR;
    if (b0 && b1 && b2) return;
    if (b0 || b1 || b2) {
      // clip against the near plane (Sutherland–Hodgman on one plane)
      const P = [p0, p1, p2];
      const N = [n0, n1, n2];
      const C = [c0, c1, c2];
      const oP: V3[] = [];
      const oN: V3[] = [];
      const oC: V3[] = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        const a = P[i]!;
        const b = P[j]!;
        const ain = a[2] >= NEAR;
        const bin = b[2] >= NEAR;
        if (ain) {
          oP.push(a);
          oN.push(N[i]!);
          oC.push(C[i]!);
        }
        if (ain !== bin) {
          const t = (NEAR - a[2]) / (b[2] - a[2]);
          oP.push(lerp3(a, b, t));
          oN.push(lerp3(N[i]!, N[j]!, t));
          oC.push(lerp3(C[i]!, C[j]!, t));
        }
      }
      for (let i = 1; i + 1 < oP.length; i++) this.raster(m, oP[0]!, oP[i]!, oP[i + 1]!, oN[0]!, oN[i]!, oN[i + 1]!, oC[0]!, oC[i]!, oC[i + 1]!);
      return;
    }
    this.raster(m, p0, p1, p2, n0, n1, n2, c0, c1, c2);
  }

  private raster(m: Material, p0: V3, p1: V3, p2: V3, n0: V3, n1: V3, n2: V3, c0: V3, c1: V3, c2: V3): void {
    const { f, cx, cy, w, h } = this;
    const i0 = 1 / p0[2];
    const i1 = 1 / p1[2];
    const i2 = 1 / p2[2];
    const ax = cx + f * p0[0] * i0;
    const ay = cy - f * p0[1] * i0;
    const bx = cx + f * p1[0] * i1;
    const by = cy - f * p1[1] * i1;
    const gx = cx + f * p2[0] * i2;
    const gy = cy - f * p2[1] * i2;
    const area = (bx - ax) * (gy - ay) - (by - ay) * (gx - ax);
    if (area === 0) return;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, gx)));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx, gx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, gy)));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by, gy)));
    if (minX > maxX || minY > maxY) return;
    const inv = 1 / area;
    const id = this.matId(m);
    const mask = m.mask;
    const part = this.curPart;
    const { z, mat, nrm, uvw, partBuf } = this;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        let w0 = ((bx - px) * (gy - py) - (by - py) * (gx - px)) * inv;
        let w1 = ((gx - px) * (ay - py) - (gy - py) * (ax - px)) * inv;
        let w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        // perspective-correct weights
        w0 *= i0;
        w1 *= i1;
        w2 *= i2;
        const iz = w0 + w1 + w2;
        const zz = 1 / iz;
        const k = y * w + x;
        const old = z[k]!;
        if (old !== 0 && old <= zz) continue;
        w0 *= zz;
        w1 *= zz;
        w2 *= zz;
        const u = c0[0] * w0 + c1[0] * w1 + c2[0] * w2;
        const v = c0[1] * w0 + c1[1] * w1 + c2[1] * w2;
        const ww = c0[2] * w0 + c1[2] * w1 + c2[2] * w2;
        if (mask && !mask(u, v, ww)) continue;
        z[k] = zz;
        mat[k] = id;
        partBuf[k] = part;
        const k3 = k * 3;
        nrm[k3] = n0[0] * w0 + n1[0] * w1 + n2[0] * w2;
        nrm[k3 + 1] = n0[1] * w0 + n1[1] * w1 + n2[1] * w2;
        nrm[k3 + 2] = n0[2] * w0 + n1[2] * w1 + n2[2] * w2;
        uvw[k3] = u;
        uvw[k3 + 1] = v;
        uvw[k3 + 2] = ww;
      }
    }
    if (minX < this.x0) this.x0 = minX;
    if (minY < this.y0) this.y0 = minY;
    if (maxX > this.x1) this.x1 = maxX;
    if (maxY > this.y1) this.y1 = maxY;
  }

  // ---- primitives (object space in cm, `m` takes it to view space) ------------------------------------------------

  /** Flat convex polygon (fan), two-sided. Paint coords = the object-space points. */
  poly(m: Mat, mat: Material, pts: readonly V3[], uvw?: readonly V3[]): void {
    const P = pts.map((p) => xf(m, p));
    const n = norm(cross(sub(P[1]!, P[0]!), sub(P[2]!, P[0]!)));
    const c = uvw ?? pts;
    for (let i = 1; i + 1 < P.length; i++) this.tri(mat, P[0]!, P[i]!, P[i + 1]!, n, n, n, c[0]!, c[i]!, c[i + 1]!);
  }

  /** Quad with its own corner normals (smooth) or one flat normal. */
  quad(mat: Material, p: readonly [V3, V3, V3, V3], n: readonly [V3, V3, V3, V3] | V3, c: readonly [V3, V3, V3, V3]): void {
    const flat = typeof n[0] === 'number';
    const N = (flat ? [n, n, n, n] : n) as readonly [V3, V3, V3, V3];
    this.tri(mat, p[0], p[1], p[2], N[0], N[1], N[2], c[0], c[1], c[2]);
    this.tri(mat, p[0], p[2], p[3], N[0], N[2], N[3], c[0], c[2], c[3]);
  }

  /**
   * Surface of revolution about the object's y axis. `profile` = [y, radius] pairs bottom → top.
   * Paint coords: u = distance around at the widest radius (cm, 0 at +x toward +z), v = y, w = radius.
   * `sx`/`sz` squash it into an ellipse; `from`/`to` (radians) cut an arc; `flat` gives faceted bands.
   */
  lathe(m: Mat, mat: Material, profile: readonly (readonly [number, number])[], o: { seg?: number; sx?: number; sz?: number; from?: number; to?: number; flat?: boolean; uScale?: number } = {}): void {
    const seg = o.seg ?? 12;
    const sx = o.sx ?? 1;
    const sz = o.sz ?? 1;
    const a0 = o.from ?? 0;
    const a1 = o.to ?? Math.PI * 2;
    let rmax = 0;
    for (const p of profile) rmax = Math.max(rmax, p[1]);
    const uS = o.uScale ?? rmax;
    const n = profile.length;
    // profile normals in the (r, y) plane
    const nr: number[] = [];
    const ny: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = profile[Math.max(0, i - 1)]!;
      const b = profile[Math.min(n - 1, i + 1)]!;
      const dy = b[0] - a[0];
      const dr = b[1] - a[1];
      const l = Math.hypot(dy, dr) || 1;
      nr.push(dy / l);
      ny.push(-dr / l);
    }
    let prevP: V3[] = [];
    let prevN: V3[] = [];
    let prevC: V3[] = [];
    for (let s = 0; s <= seg; s++) {
      const ang = a0 + ((a1 - a0) * s) / seg;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const P: V3[] = [];
      const N: V3[] = [];
      const C: V3[] = [];
      for (let i = 0; i < n; i++) {
        const [y, r] = profile[i]!;
        P.push(xf(m, [r * ca * sx, y, r * sa * sz]));
        N.push(norm(xfDir(m, [(nr[i]! * ca) / sx, ny[i]!, (nr[i]! * sa) / sz])));
        C.push([ang * uS, y, r]);
      }
      if (s > 0) {
        for (let i = 0; i + 1 < n; i++) {
          const q: [V3, V3, V3, V3] = [prevP[i]!, P[i]!, P[i + 1]!, prevP[i + 1]!];
          if (o.flat) {
            let fn = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])));
            const mid = N[i]!;
            if (dot(fn, mid) < 0) fn = scale(fn, -1);
            this.quad(mat, q, fn, [prevC[i]!, C[i]!, C[i + 1]!, prevC[i + 1]!]);
          } else this.quad(mat, q, [prevN[i]!, N[i]!, N[i + 1]!, prevN[i + 1]!], [prevC[i]!, C[i]!, C[i + 1]!, prevC[i + 1]!]);
        }
      }
      prevP = P;
      prevN = N;
      prevC = C;
    }
  }

  /**
   * A round tube through `pts` (object space) with a radius per point and rounded ends.
   * Paint coords: u = distance around (cm), v = distance along (cm from the first point), w = radius.
   * `squash` flattens the section (1 = round) along the tube's local side axis; `up` fixes the twist.
   */
  tube(m: Mat, mat: Material, pts: readonly V3[], radii: readonly number[] | number, o: { seg?: number; capA?: boolean; capB?: boolean; squash?: number; up?: V3; v0?: number; flat?: boolean; twist?: number } = {}): void {
    const seg = o.seg ?? 10;
    const n = pts.length;
    if (n < 2) return;
    const rad = (i: number): number => (typeof radii === 'number' ? radii : radii[Math.min(i, radii.length - 1)]!);
    const squash = o.squash ?? 1;
    let rmax = 0;
    for (let i = 0; i < n; i++) rmax = Math.max(rmax, rad(i));
    // frames along the path (parallel transport from a reference up)
    const T: V3[] = [];
    for (let i = 0; i < n; i++) T.push(norm(sub(pts[Math.min(n - 1, i + 1)]!, pts[Math.max(0, i - 1)]!)));
    let ref: V3 = o.up ?? (Math.abs(T[0]![1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    const rings: { P: V3[]; N: V3[]; C: V3[] }[] = [];
    let dist = o.v0 ?? 0;
    const ring = (c: V3, t: V3, r: number, v: number, capN?: (ca: number, sa: number, bx: V3, bz: V3) => V3): void => {
      const bx = norm(cross(ref, t));
      const bz = cross(t, bx);
      ref = bz;
      const P: V3[] = [];
      const N: V3[] = [];
      const C: V3[] = [];
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2 + (o.twist ?? 0);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const off: V3 = [bx[0] * ca * r + bz[0] * sa * r * squash, bx[1] * ca * r + bz[1] * sa * r * squash, bx[2] * ca * r + bz[2] * sa * r * squash];
        P.push(xf(m, add(c, off)));
        const nn: V3 = capN ? capN(ca, sa, bx, bz) : [bx[0] * ca + (bz[0] * sa) / squash, bx[1] * ca + (bz[1] * sa) / squash, bx[2] * ca + (bz[2] * sa) / squash];
        N.push(norm(xfDir(m, nn)));
        C.push([a * rmax, v, r]);
      }
      rings.push({ P, N, C });
    };
    const cap = (i: number, sign: number): void => {
      // two extra rings of a hemisphere beyond the end (60° and 30° from the pole)
      const r = rad(i);
      const t = T[i]!;
      for (const deg of sign < 0 ? [62, 32] : [32, 62]) {
        const phi = (deg * Math.PI) / 180;
        const sp = Math.sin(phi);
        const cp = Math.cos(phi);
        ring(add(pts[i]!, scale(t, r * sp * sign)), t, r * cp, dist + r * sp * sign, (ca, sa, bx, bz) => [
          (bx[0] * ca + bz[0] * sa) * cp + t[0] * sp * sign,
          (bx[1] * ca + bz[1] * sa) * cp + t[1] * sp * sign,
          (bx[2] * ca + bz[2] * sa) * cp + t[2] * sp * sign,
        ]);
      }
    };
    if (o.capA !== false) cap(0, -1);
    for (let i = 0; i < n; i++) {
      if (i > 0) dist += len(sub(pts[i]!, pts[i - 1]!));
      ring(pts[i]!, T[i]!, rad(i), dist);
    }
    if (o.capB !== false) cap(n - 1, 1);
    for (let i = 0; i + 1 < rings.length; i++) {
      const a = rings[i]!;
      const b = rings[i + 1]!;
      for (let s = 0; s < seg; s++) {
        const q: [V3, V3, V3, V3] = [a.P[s]!, a.P[s + 1]!, b.P[s + 1]!, b.P[s]!];
        if (o.flat) {
          // faceted bar: one normal per face (forged guards, octagonal barrels)
          let fn = cross(sub(q[1], q[0]), sub(q[3], q[0]));
          if (len(fn) < 1e-9) fn = cross(sub(q[2], q[1]), sub(q[3], q[1]));
          fn = norm(fn);
          const mid = norm(add(a.N[s]!, a.N[s + 1]!));
          if (dot(fn, mid) < 0) fn = scale(fn, -1);
          this.quad(mat, q, fn, [a.C[s]!, a.C[s + 1]!, b.C[s + 1]!, b.C[s]!]);
        } else this.quad(mat, q, [a.N[s]!, a.N[s + 1]!, b.N[s + 1]!, b.N[s]!], [a.C[s]!, a.C[s + 1]!, b.C[s + 1]!, b.C[s]!]);
      }
    }
    // close the pole fans
    const fan = (r: { P: V3[]; N: V3[]; C: V3[] }, c: V3, nrm: V3): void => {
      const pc = xf(m, c);
      const nc = norm(xfDir(m, nrm));
      for (let s = 0; s < seg; s++) this.tri(mat, pc, r.P[s]!, r.P[s + 1]!, nc, r.N[s]!, r.N[s + 1]!, r.C[s]!, r.C[s]!, r.C[s + 1]!);
    };
    if (o.capA !== false) fan(rings[0]!, add(pts[0]!, scale(T[0]!, -rad(0))), scale(T[0]!, -1));
    if (o.capB !== false) fan(rings[rings.length - 1]!, add(pts[n - 1]!, scale(T[n - 1]!, rad(n - 1))), T[n - 1]!);
  }

  /**
   * A bevelled sheet: blades, axe heads, shovel pans, shields. Rows run along the object's y; each row gives the
   * left and right edge x, the ridge x (default centre), the half thickness at the ridge and an optional bow in z.
   * Faces are flat-shaded facets (edge → ridge → edge on both sides).
   * Paint coords: u = x, v = y, w = +1 front (−z, toward the viewer when unrotated) / −1 back.
   */
  sheet(m: Mat, mat: Material, rows: readonly SheetRow[], o: { flatBack?: boolean } = {}): void {
    const row = (r: SheetRow): { l: V3; r: V3; f: V3; b: V3; fl?: V3; fr?: V3 } => {
      const xc = r.xc ?? (r.xl + r.xr) / 2;
      const z = r.z ?? 0;
      const zl = r.zl ?? z;
      const zr = r.zr ?? z;
      return { l: [r.xl, r.y, zl], r: [r.xr, r.y, zr], f: [xc, r.y, z - r.t], b: [xc, r.y, z + (o.flatBack ? 0.001 : r.t)] };
    };
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = row(rows[i]!);
      const b = row(rows[i + 1]!);
      const face = (p0: V3, p1: V3, p2: V3, p3: V3, w: number, outward: V3): void => {
        const P: [V3, V3, V3, V3] = [xf(m, p0), xf(m, p1), xf(m, p2), xf(m, p3)];
        let n = cross(sub(P[1], P[0]), sub(P[3], P[0]));
        if (len(n) < 1e-9) n = cross(sub(P[2], P[1]), sub(P[3], P[1]));
        n = norm(n);
        if (dot(n, xfDir(m, outward)) < 0) n = scale(n, -1);
        this.quad(mat, P, n, [
          [p0[0], p0[1], w],
          [p1[0], p1[1], w],
          [p2[0], p2[1], w],
          [p3[0], p3[1], w],
        ]);
      };
      face(a.l, a.f, b.f, b.l, 1, [-0.3, 0, -1]);
      face(a.f, a.r, b.r, b.f, 1, [0.3, 0, -1]);
      face(a.l, a.b, b.b, b.l, -1, [-0.3, 0, 1]);
      face(a.b, a.r, b.r, b.b, -1, [0.3, 0, 1]);
    }
  }

  /**
   * A box centred on the origin with half extents (hx, hy, hz); `bevel` chamfers the four long edges about y.
   * Paint coords: the object-space point (u = x, v = y, w = z).
   */
  box(m: Mat, mat: Material, hx: number, hy: number, hz: number, bevel = 0): void {
    const b = Math.min(bevel, hx * 0.95, hz * 0.95);
    const ring: (readonly [number, number])[] = b > 0
      ? [[-hx + b, -hz], [hx - b, -hz], [hx, -hz + b], [hx, hz - b], [hx - b, hz], [-hx + b, hz], [-hx, hz - b], [-hx, -hz + b]]
      : [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
    const k = ring.length;
    for (let i = 0; i < k; i++) {
      const [x0, z0] = ring[i]!;
      const [x1, z1] = ring[(i + 1) % k]!;
      this.poly(m, mat, [[x0, -hy, z0], [x1, -hy, z1], [x1, hy, z1], [x0, hy, z0]]);
    }
    this.poly(m, mat, ring.map(([x, z]): V3 => [x, hy, z]));
    this.poly(m, mat, ring.map(([x, z]): V3 => [x, -hy, z]));
  }

  /**
   * A strip that always faces the camera (chains, straps, cords, wicks): `pts` in object space, `width` in cm.
   * Paint coords: u = across (−width/2..width/2), v = distance along, w = 0.
   */
  ribbon(m: Mat, mat: Material, pts: readonly V3[], width: number | readonly number[], v0 = 0): void {
    const P = pts.map((p) => xf(m, p));
    let dist = v0;
    let prevL: V3 | undefined;
    let prevR: V3 | undefined;
    let prevV = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)]!;
      const b = P[Math.min(P.length - 1, i + 1)]!;
      const t = norm(sub(b, a));
      const side = norm(cross(t, norm(P[i]!)));
      const hw = (typeof width === 'number' ? width : width[Math.min(i, width.length - 1)]!) / 2;
      if (i > 0) dist += len(sub(pts[i]!, pts[i - 1]!));
      const L = add(P[i]!, scale(side, -hw));
      const R = add(P[i]!, scale(side, hw));
      if (prevL && prevR) {
        const n: V3 = norm(scale(P[i]!, -1));
        this.quad(mat, [prevL, prevR, R, L], n, [
          [-hw, prevV, 0],
          [hw, prevV, 0],
          [hw, dist, 0],
          [-hw, dist, 0],
        ]);
      }
      prevL = L;
      prevR = R;
      prevV = dist;
    }
  }

  /** A ball (a lathe with a circle profile). */
  ball(m: Mat, mat: Material, r: number, o: { seg?: number; sx?: number; sy?: number; sz?: number } = {}): void {
    const prof: [number, number][] = [];
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / steps;
      prof.push([Math.sin(a) * r * (o.sy ?? 1), Math.max(0.001, Math.cos(a) * r)]);
    }
    this.lathe(m, mat, prof, { seg: o.seg ?? 10, sx: o.sx, sz: o.sz });
  }

  // ---- resolve ----------------------------------------------------------------------------------------------------

  /**
   * Shade the G-buffer into palette colours. `light` scales everything (the light meter); the result is the full
   * frame (crop it with `PixelBuffer.bounds`).
   */
  resolve(light: SolidLight = KEY_LIGHT, o: { rim?: number; innerLines?: boolean } = {}): Resolved {
    const { w, h, z, mat, nrm, uvw, partBuf, f } = this;
    const buf = new PixelBuffer(w, h);
    const emissive = new Uint8Array(w * h);
    const tag = new Uint8Array(w * h);
    const out = buf.data;
    const L = light.key;
    // half vector for the specular sliver (viewer looks along +z)
    const H = norm([L[0], L[1], L[2] - 1]);
    const p: Paint = { u: 0, v: 0, w: 0, px: 1, l: 0, nx: 0, ny: 0, nz: 0, ramp: [], color: 0, emissive: false, sx: 0, sy: 0 };
    const x0 = Math.max(0, this.x0);
    const y0 = Math.max(0, this.y0);
    const x1 = Math.min(w - 1, this.x1);
    const y1 = Math.min(h - 1, this.y1);
    // shade index and ramp per pixel so inner lines can step the same ramp (0 = an explicit colour)
    const ramps: (readonly number[])[] = [];
    const rampIds = new Map<readonly number[], number>();
    const rampOfPx = this.rampId;
    const idxOfPx = this.idxOf;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = y * w + x;
        const id = mat[k]!;
        if (!id) continue;
        const m = this.mats[id - 1]!;
        const k3 = k * 3;
        let nx = nrm[k3]!;
        let ny = nrm[k3 + 1]!;
        let nz = nrm[k3 + 2]!;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        if (nz > 0) {
          // facing away (thin two-sided things): light the side we see
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const d = nx * L[0] + ny * L[1] + nz * L[2];
        let l = light.ambient + light.diffuse * Math.max(0, d) + light.fill * Math.max(0, -d * 0.6 - nx * 0.5 + ny * 0.3);
        l *= m.gain ?? 1;
        p.u = uvw[k3]!;
        p.v = uvw[k3 + 1]!;
        p.w = uvw[k3 + 2]!;
        p.px = f / z[k]!;
        p.l = l;
        p.nx = nx;
        p.ny = ny;
        p.nz = nz;
        p.ramp = m.ramp;
        p.color = 0;
        p.emissive = !!m.emissive;
        p.sx = x;
        p.sy = y;
        if (m.paint) m.paint(p);
        if (p.color) {
          out[k] = p.color >>> 0;
          rampOfPx[k] = 0;
        } else {
          const ramp = p.ramp;
          const top = ramp.length - 1;
          let idx = Math.round(Math.max(0, Math.min(1, p.l)) * top);
          if (m.spec) {
            const s = nx * H[0] + ny * H[1] + nz * H[2];
            if (s > 0 && Math.pow(s, m.spec) > 0.55) idx = Math.min(top, idx + (Math.pow(s, m.spec) > 0.86 ? 2 : 1));
          }
          if (idx > top) idx = top;
          out[k] = ramp[idx]!;
          let rid = rampIds.get(ramp);
          if (rid === undefined) {
            ramps.push(ramp);
            rid = ramps.length;
            rampIds.set(ramp, rid);
          }
          rampOfPx[k] = rid;
          idxOfPx[k] = idx;
        }
        if (p.emissive) emissive[k] = 255;
        if (m.tag) tag[k] = m.tag;
      }
    }
    if (o.innerLines !== false) {
      // inner lines: where a nearer part overlaps a farther one, the farther pixel drops two steps (never ink)
      const darken = (k: number, steps: number): void => {
        const rid = rampOfPx[k]!;
        if (!rid || emissive[k]) return;
        const ramp = ramps[rid - 1]!;
        const idx = steps >= 2 ? Math.min(1, idxOfPx[k]!) : Math.max(0, idxOfPx[k]! - 1);
        out[k] = ramp[idx]!;
      };
      const mark = this.mark;
      for (let y = y0; y <= y1; y++) mark.fill(0, y * w + x0, y * w + x1 + 1);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const k = y * w + x;
          const zk = z[k]!;
          if (!zk) continue;
          for (let dir = 0; dir < 2; dir++) {
            const k2 = dir === 0 ? k + 1 : k + w;
            if (dir === 0 ? x + 1 > x1 : y + 1 > y1) continue;
            const z2 = z[k2]!;
            if (!z2) continue;
            const dz = z2 - zk;
            const same = partBuf[k] === partBuf[k2];
            const thr = same ? 1.4 : 0.35;
            if (dz > thr) mark[k2] = Math.max(mark[k2]!, same ? 1 : 2);
            else if (dz < -thr) mark[k] = Math.max(mark[k]!, same ? 1 : 2);
          }
        }
      }
      // contact shadow: a pixel is shaded when something nearer of another part lies 2 px toward the key light
      const ox = L[0] > 0.2 ? 2 : L[0] < -0.2 ? -2 : 0;
      const oy = L[1] > 0.2 ? -2 : L[1] < -0.2 ? 2 : 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const k = y * w + x;
          if (!z[k]) continue;
          let steps = mark[k]!;
          if (steps < 2 && (ox || oy)) {
            const xx = x + ox;
            const yy = y + oy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h) {
              const k2 = yy * w + xx;
              const z2 = z[k2]!;
              if (z2 && partBuf[k2] !== partBuf[k] && z[k]! - z2 > 0.5 && z[k]! - z2 < 9) steps = Math.max(steps, 1);
            }
          }
          if (steps) darken(k, steps);
        }
      }
    }
    const rim = o.rim ?? 1;
    if (rim > 0) {
      // cold rim from the scene on the silhouette edge that faces up-left (§12); broken where the surface
      // faces the viewer, and never on glass or flame
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const k = y * w + x;
          const id = mat[k]!;
          if (!id || emissive[k]) continue;
          const m = this.mats[id - 1]!;
          if (m.noRim) continue;
          // the top edge only: a pixel with nothing above it, on a surface that turns upward
          if (y > 0 && z[k - w]!) continue;
          const k3 = k * 3;
          const nl = Math.hypot(nrm[k3]!, nrm[k3 + 1]!, nrm[k3 + 2]!) || 1;
          if (Math.abs(nrm[k3 + 2]!) / nl > 0.86) continue;
          if ((-nrm[k3]! * 0.35 + nrm[k3 + 1]! * 0.94) / nl < 0.42) continue;
          if (!rampOfPx[k]) continue;
          out[k] = (m.spec ?? 0) >= 10 ? COLD_RIM_METAL : COLD_RIM;
        }
      }
    }
    return { buf, emissive, depth: z, part: partBuf, tag };
  }
}

export interface SheetRow {
  y: number;
  xl: number;
  xr: number;
  /** ridge x (default: centre) */
  xc?: number;
  /** half thickness at the ridge */
  t: number;
  /** bow of the whole row in z (scoops, curved shields) */
  z?: number;
  zl?: number;
  zr?: number;
}
