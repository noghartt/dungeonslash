import type { SpellId, StatusId } from '../../data/ids';
import { PixelBuffer } from '../pixel/buffer';
import { ramp, type RampName } from '../pixel/palette';
import { noise3 } from '../pixel/prng';
import { LIGHT } from '../pixel/light';

export type Element = 'fire' | 'frost' | 'shock' | 'blight' | 'holy' | 'occult' | 'bleed' | 'stress';
export type Delivery = 'projectile' | 'beam' | 'area';
export const spells = {
  ember_volley: ['fire', 'projectile'],
  pyre: ['fire', 'area'],
  rime_shard: ['frost', 'projectile'],
  grave_chill: ['frost', 'area'],
  storm_litany: ['shock', 'beam'],
  lux_benedicta: ['holy', 'beam'],
  rite_of_mending: ['holy', 'area'],
  consecrate: ['holy', 'area'],
  sanguine_lance: ['bleed', 'projectile'],
  hemoplague: ['blight', 'area'],
  blood_pact: ['bleed', 'area'],
  whispers_of_the_void: ['stress', 'area'],
  eldritch_gaze: ['occult', 'beam'],
  corpse_explosion: ['blight', 'area'],
  bone_thrall: ['occult', 'area'],
  sanctuary: ['holy', 'area'],
  sight_beyond: ['stress', 'area'],
  umbral_step: ['occult', 'projectile'],
} as const satisfies Record<SpellId, readonly [Element, Delivery]>;
export const elements = {
  fire: ['gold', LIGHT.torch],
  frost: ['teal', LIGHT.ghost],
  shock: ['steel', LIGHT.moon],
  blight: ['sick', LIGHT.blight],
  holy: ['gold', LIGHT.candle],
  occult: ['violet', LIGHT.eldritch],
  bleed: ['blood', LIGHT.blood],
  stress: ['violet', LIGHT.eldritch],
} as const;
export interface Cast {
  element: Element;
  mode: Delivery;
  x: number;
  y: number;
  tx: number;
  ty: number;
  age: number;
  seed: number;
}
const TAU = Math.PI * 2;
const r = Math.round;
const line = (g: PixelBuffer, x: number, y: number, u: number, v: number, c: number) =>
  g.line(r(x), r(y), r(u), r(v), c);
/** The silhouette is the identifier, not the hue: licking flames, split crystals, broken lightning,
 * gas vesicles, monstrance rays, writhing roots, barbed lance and the unblinking eye. */
export function motif(g: PixelBuffer, e: Element, x: number, y: number, s: number, t: number, seed: number, dir = 1) {
  const name = elements[e][0],
    dark = ramp(name, 2),
    mid = ramp(name, 4),
    lit = ramp(name, 6),
    hot = ramp(name, 8);
  const p = (u: number, v: number): [number, number] => [r(x + dir * u * s), r(y + v * s)];
  const poly = (a: [number, number][], c: number) =>
    g.fillPolygon(
      a.map(([u, v]) => p(u, v)),
      c,
    );
  const rod = (a: number, b: number, c: number, d: number, k: number) => g.line(...p(a, b), ...p(c, d), k);
  const w = Math.sin(t * 0.013 + seed);
  switch (e) {
    case 'fire':
      for (let j = -1; j <= 1; j++) {
        const h = 10 + 6 * Math.cos(j * 2 + t * 0.012);
        poly(
          [
            [j * 5 - 4, 2],
            [j * 5 - 3, -4],
            [j * 5 + w * 3, -h],
            [j * 5 + 2, -6],
            [j * 5 + 5, -9],
            [j * 5 + 4, 1],
            [j * 5, 4],
          ],
          mid,
        );
        poly(
          [
            [j * 5 - 2, 2],
            [j * 5 + 1, -h * 0.6],
            [j * 5 + 2, 0],
            [j * 5, 3],
          ],
          lit,
        );
      }
      rod(-2, 1, 1, -5, hot);
      break;
    case 'frost':
    case 'bleed': {
      const blood = e === 'bleed';
      poly(
        [
          [-17, 4],
          [-8, -2],
          [-13, -4],
          [0, -2],
          [blood ? 19 : 15, -5],
          [4, 2],
          [-6, 6],
          [-4, 2],
        ],
        dark,
      );
      poly(
        [
          [-14, 3],
          [-2, -1],
          [16, -5],
          [2, 1],
        ],
        lit,
      );
      rod(-12, 3, 12, -4, hot);
      if (!blood)
        poly(
          [
            [-6, -4],
            [-8, -10],
            [3, -5],
          ],
          mid,
        );
      break;
    }
    case 'shock':
      for (let j = 0; j < 4; j++) {
        let a = (j * Math.PI) / 2 + w * 0.3;
        let u = 0,
          v = 0;
        for (let k = 1; k < 5; k++) {
          let z = (noise3(j, k, seed + Math.floor(t / 80)) - 0.5) * 6;
          let nx = Math.cos(a) * k * 4 - z * Math.sin(a),
            ny = Math.sin(a) * k * 4 + z * Math.cos(a);
          rod(u, v, nx, ny, k < 3 ? hot : lit);
          if (k === 2) rod(nx, ny, nx + 5, ny - 4, mid);
          u = nx;
          v = ny;
        }
      }
      break;
    case 'holy':
      for (let j = 0; j < 12; j++) {
        const a = (j * TAU) / 12;
        rod(
          Math.cos(a) * 5,
          Math.sin(a) * 5,
          Math.cos(a) * (j % 3 ? 10 : 19),
          Math.sin(a) * (j % 3 ? 10 : 19),
          j % 3 ? lit : hot,
        );
      }
      g.strokeEllipse(x - 5 * s, y - 5 * s, 11 * s, 11 * s, mid);
      rod(0, -4, 0, 5, hot);
      rod(-3, -1, 3, -1, hot);
      break;
    case 'occult':
      for (let j = 0; j < 5; j++) {
        let u = 0,
          v = 0;
        for (let k = 1; k <= 12; k++) {
          let a = (j * TAU) / 5 + k * 0.09 + Math.sin(t * 0.006 + k * 0.3) * 0.35;
          let nx = k * 1.5 * Math.cos(a),
            ny = k * 1.5 * Math.sin(a);
          rod(u, v, nx, ny, k < 6 ? lit : mid);
          if (k < 6) rod(u, v + 1, nx, ny + 1, dark);
          u = nx;
          v = ny;
        }
      }
      g.fillCircle(x, y, 3 * s, dark);
      break;
    case 'blight':
      for (let j = 0; j < 7; j++) {
        let a = j * 2.4 + t * 0.001,
          rr = (2 + (j % 3)) * s;
        let cx = x + Math.cos(a) * j * s * 1.6,
          cy = y + Math.sin(a) * j * s;
        g.fillCircle(cx, cy, rr, dark);
        g.strokeEllipse(cx - rr, cy - rr, 2 * rr + 1, 2 * rr + 1, mid);
        g.set(cx - rr * 0.4, cy - rr * 0.6, lit);
      }
      break;
    case 'stress':
      poly(
        [
          [-14, 0],
          [-5, -6],
          [3, -6],
          [14, 0],
          [4, 6],
          [-4, 6],
        ],
        mid,
      );
      poly(
        [
          [-11, 0],
          [-3, -4],
          [4, -4],
          [11, 0],
          [3, 4],
          [-3, 4],
        ],
        dark,
      );
      rod(0, -4, 0, 4, hot);
      for (let j = -2; j <= 2; j++) rod(j * 4, -5, j * 5, -9 + Math.abs(j), lit);
      break;
  }
}
export function castPosition(c: Cast) {
  const u = Math.max(0, Math.min(1, (c.age - 200) / 340));
  return {
    x: c.x + (c.tx - c.x) * u,
    y: c.y + (c.ty - c.y) * u - (c.mode === 'projectile' ? Math.sin(u * Math.PI) * 13 : 0),
  };
}
export function drawCast(g: PixelBuffer, c: Cast) {
  const { x, y } = castPosition(c),
    { element: e, age: t, mode } = c,
    n = elements[e][0];
  const side = c.tx >= c.x ? 1 : -1;
  if (t < 200) {
    g.strokeEllipse(x - 9, y - 12, 19, 25, ramp(n, 4));
    motif(g, e, x, y, 0.35 + t / 450, t, c.seed, side);
    return;
  }
  if (t < 540) {
    if (mode === 'area') {
      const rad = 8 + (540 - t) / 14;
      g.strokeEllipse(c.tx - rad, c.ty - 4, rad * 2, 8, ramp(n, 5));
    }
    let px = mode === 'beam' ? c.x : x - side * 26,
      py = mode === 'beam' ? c.y : y + 5;
    const sx = px,
      sy = py;
    for (let j = 1; j <= 9; j++) {
      let a = j / 9;
      let nx = sx + (x - sx) * a,
        ny =
          sy +
          (y - sy) * a +
          Math.sin(Math.PI * a) *
            (e === 'shock' ? (noise3(j, Math.floor(t / 70), c.seed) - 0.5) * 16 : Math.sin(a * 8 + t * 0.009) * 3);
      line(g, px, py + 1, nx, ny + 1, ramp(n, 2));
      line(g, px, py, nx, ny, ramp(n, 3 + a * 4));
      px = nx;
      py = ny;
    }
    motif(g, e, x, y, 1, t, c.seed, side);
    return;
  }
  const k = (t - 540) / 960;
  for (let j = 0; j < 7; j++) {
    const a = j * 2.4;
    const rad = 8 + Math.min(0.55, k) * 36 + (j % 3) * 3;
    const nx = x + Math.cos(a) * rad,
      ny = y + Math.sin(a) * rad * 0.7 + (e === 'fire' ? -k * 15 : k * 5);
    motif(g, e, nx, ny, Math.max(0.15, (1 - k) * (0.35 + (j % 3) * 0.12)), t + j * 60, c.seed + j, side);
  }
  if (k < 0.35) motif(g, e, x, y, (1 - k * 2) * 1.45, t, c.seed, side);
}
export const statusColor: Record<StatusId, RampName> = {
  burn: 'gold',
  bleed: 'blood',
  shocked: 'steel',
  frostbite: 'teal',
  blight: 'sick',
  marked: 'blood',
  blind: 'stone',
  guard: 'steel',
  riposte: 'steel',
  regen: 'sick',
  hallowed: 'gold',
  frenzy: 'flesh',
  stun: 'bone',
};
/** Actor root between feet; height is measured in game pixels. */
export function drawStatus(g: PixelBuffer, id: StatusId, x: number, feet: number, h: number, t: number, seed = 1) {
  const y = feet - h * 0.55;
  const c = ramp(statusColor[id], 6),
    w = Math.floor(t / 90) * 0.35;
  switch (id) {
    case 'burn':
    case 'frostbite':
    case 'shocked':
    case 'blight':
    case 'hallowed': {
      const e = ({ burn: 'fire', frostbite: 'frost', shocked: 'shock', blight: 'blight', hallowed: 'holy' } as const)[
        id
      ];
      for (let i = 0; i < 3; i++) motif(g, e, x + Math.sin(i * 2 + w * 0.4) * 14, y + i * 12 - 6, 0.4, t, seed + i);
      break;
    }
    case 'marked':
      g.strokeEllipse(x - 6, y - 8, 13, 16, c);
      line(g, x - 9, y, x + 9, y, c);
      line(g, x, y - 11, x, y + 11, c);
      break;
    case 'guard':
    case 'riposte':
      for (let i = -10; i < 10; i++)
        g.set(x + 16 + Math.cos(i / 10) * 4, y + i + (id === 'riposte' ? Math.sin(w) * 4 : 0), c);
      break;
    case 'blind':
    case 'stun':
      for (let j = 0; j < 4; j++) {
        const a = j * 1.57 + w;
        const u = x + Math.cos(a) * 13,
          v = feet - h - 4 + Math.sin(a) * 3;
        line(g, u, v, u + 2, v - 2, c);
        g.set(u - 1, v, ramp(statusColor[id], 3));
      }
      break;
    case 'bleed':
      for (let j = 0; j < 3; j++)
        g.vline(x + 5 + j * 2, r(y + ((w * 8 + j * 16) % 36)), r(y + ((w * 8 + j * 16) % 36)) + 2, c);
      break;
    case 'regen':
    case 'frenzy':
      for (let j = 0; j < 6; j++) {
        let v = (w * 4 + j * 9) % 42,
          u = x + Math.sin(v / 6 + j) * 6 + (j % 2 ? 10 : -10);
        line(g, u, y + 22 - v, u + 1, y + 19 - v, c);
        if (id === 'regen') line(g, u - 1, y + 20 - v, u + 2, y + 20 - v, c);
      }
      break;
  }
}
