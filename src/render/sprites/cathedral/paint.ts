import { bayer4 } from '../../pixel/dither';
import { PixelBuffer } from '../../pixel/buffer';
import { ramp, type RampName } from '../../pixel/palette';
import type { CreaturePartId } from '../../../data/ids';

export type Point = [number, number];
export type Kind =
  | 'blood_cultist'
  | 'flagellant_zealot'
  | 'beast_hound'
  | 'crimson_priest'
  | 'vampire_thrall'
  | 'executioner'
  | 'vicar_sanguis'
  | 'bleeding_saint'
  | 'red_bride';
export interface State {
  kind: Kind;
  anchor: Point;
  anim: import('../types').ActorAnim;
  progress: number;
  elite?: boolean;
  phase: number;
  seed: number;
  wave: number;
  stride: number;
  thrust: number;
  lift: number;
  flinch: number;
  death: number;
  self: boolean;
  cast: boolean;
  missing: ReadonlySet<CreaturePartId>;
  gore: boolean;
  rot: boolean;
  mirrored: boolean;
  rupture: number;
  damaged: ReadonlySet<CreaturePartId>;
  only?: CreaturePartId;
  joints: Partial<Record<string, Point>>;
  cuts?: Array<() => void>;
  trace?: boolean;
  sockets?: Partial<Record<CreaturePartId, Point>>;
  omit?: ReadonlySet<CreaturePartId>;
}
/** Affine pen. Parent transforms articulate ornament, fingers and weapons with their owner; strokes stay at native resolution. */
export class Pen {
  constructor(
    readonly g: PixelBuffer,
    readonly s: State,
    readonly x: number,
    readonly y: number,
    readonly scale: number,
    readonly angle = 0,
    readonly shade = 0,
  ) {}
  at(x: number, y: number): Point {
    const c = Math.cos(this.angle),
      d = Math.sin(this.angle);
    return [this.x + this.scale * (x * c - y * d), this.y + this.scale * (x * d + y * c)];
  }
  branch(x: number, y: number, a = 0, shade = this.shade) {
    return new Pen(this.g, this.s, ...this.at(x, y), this.scale, this.angle + a, shade);
  }
  poly(m: RampName, v: number, ...xy: number[]) {
    const pts: Point[] = [];
    for (let i = 0; i < xy.length; i += 2) pts.push(this.at(xy[i]!, xy[i + 1]!));
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs),
      y0 = Math.min(...ys),
      w = Math.max(...xs) - x0,
      h = Math.max(...ys) - y0;
    // Broad cloth carries a soft lit shoulder and a single dark fold band; faces and hardware stay crisp.
    if (w * h > 130 && (m === 'blood' || m === 'stone' || m === 'bone' || m === 'rust')) {
      this.g.fillPolygon(pts, (x, y) => {
        const u = (x - x0) / w;
        const across = (this.s.mirrored ? 1 - u : u) * 0.75 + ((y - y0) / h) * 0.25;
        const d = (bayer4(x, y) - 0.5) * 0.07;
        return ramp(m, v + this.shade + (across + d < 0.24 ? 1 : across + d > 0.77 ? -1 : 0));
      });
    } else this.g.fillPolygon(pts, ramp(m, v + this.shade));
  }
  line(m: RampName, v: number, ...xy: number[]) {
    for (let i = 2; i < xy.length; i += 2)
      this.g.line(...this.at(xy[i - 2]!, xy[i - 1]!), ...this.at(xy[i]!, xy[i + 1]!), ramp(m, v + this.shade));
  }
  rod(m: RampName, v: number, x: number, y: number, xx: number, yy: number, r: number, rr = r) {
    this.g.capsule(
      ...this.at(x, y),
      ...this.at(xx, yy),
      r * this.scale,
      rr * this.scale,
      (l) => ramp(m, v + this.shade + (l > 0.45 ? 2 : l > -0.15 ? 1 : l < -0.58 ? -1 : 0)),
      this.s.mirrored ? [0.707, -0.707] : [-0.707, -0.707],
    );
  }
  dot(m: RampName, v: number, x: number, y: number, r = 1) {
    this.g.fillCircle(...this.at(x, y), Math.max(0.5, r * this.scale), ramp(m, v + this.shade));
  }
  part(id: CreaturePartId, x: number, y: number, a: number, fn: (p: Pen) => void, dark = 0) {
    const hurt = this.s.damaged.has(id);
    if (this.s.omit?.has(id)) return;
    let p = this.branch(x, y, a + (hurt ? 0.14 : 0), dark);
    const socket = this.s.sockets?.[id];
    if (socket) p = new Pen(p.g, p.s, ...socket, p.scale, p.angle, dark);
    this.s.joints[id] = [p.x, p.y];
    if (this.s.trace) return;
    if (this.s.only ? this.s.only === id : !this.s.missing.has(id)) {
      fn(p);
      if (hurt && this.s.gore) {
        p.line('blood', this.s.rot ? 3 : 5, -2, 1, 2, 3, 0, 5);
      }
    } else if (!this.s.only) {
      (this.s.cuts ??= []).push(() => {
        p.rod(this.s.gore ? 'blood' : 'stone', 2, -3, 0, 2, 0, 2);
        if (this.s.gore) {
          p.rod('flesh', 2, -3, -1, 3, 0, 2.3, 1.9);
          p.rod('blood', this.s.rot ? 3 : 5, -2, 0, 1, 1, 1.5, 1.5);
          p.line('blood', this.s.rot ? 4 : 6, 2, 1, 3, 3, 2, 5 + this.s.wave * 2);
          p.dot('blood', this.s.rot ? 5 : 7, 2, 5 + this.s.wave * 2, 0.8);
          if (id === 'head') {
            p.rod('flesh', 2, 0, 0, 0, -3, 2, 1.7);
            p.dot('bone', 5, 0, -3, 1);
          } else p.dot('blood', this.s.rot ? 4 : 6, -1, 1, 1.1);
          p.dot('bone', 6, -1, -1, 1.25);
        }
      });
    }
  }
}
export const kindList: Kind[] = [
  'blood_cultist',
  'flagellant_zealot',
  'beast_hound',
  'crimson_priest',
  'vampire_thrall',
  'executioner',
  'vicar_sanguis',
  'bleeding_saint',
  'red_bride',
];
