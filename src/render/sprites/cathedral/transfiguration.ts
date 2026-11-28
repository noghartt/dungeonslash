import type { CreaturePartId } from '../../../data/ids';
import { Pen, type Point } from './paint';
import { procession } from './procession';
import { kennel } from './kennel';

const mutations: readonly [CreaturePartId, number][] = [
  ['torso', 0.6],
  ['legL', 0.72],
  ['legR', 0.68],
  ['armL', 0.51],
  ['armR', 0.48],
  ['head', 0.57],
];
/** Two skeletons converge on the same six living sockets. The shoulders break first, then the snout,
 * then the load-bearing hips. Never replace an entire frame of human by an entire frame of beast. */
export function transfigure(root: Pen) {
  const s = root.s,
    u = s.progress,
    f = Math.max(0, Math.min(1, (u - 0.22) / 0.58)),
    mix = f * f * (3 - 2 * f),
    buck = Math.sin(Math.PI * mix);
  const man = new Pen(root.g, s, root.x, root.y, 1.65, root.angle),
    wolf = new Pen(root.g, s, root.x, root.y + 8 * buck, 2.05 - 0.16 * buck, root.angle - 0.25 * buck);
  s.trace = true;
  procession(man);
  const from = { ...s.joints };
  kennel(wolf);
  const to = { ...s.joints };
  s.trace = false;
  s.joints = {};
  s.sockets = {};
  const human = new Set<CreaturePartId>(),
    beast = new Set<CreaturePartId>();
  for (const [key, when] of mutations) {
    const a = from[key]!,
      b = to[key]!;
    s.sockets[key] = [a[0] + (b[0] - a[0]) * mix, a[1] + (b[1] - a[1]) * mix + 7 * buck] as Point;
    (u < when ? human : beast).add(key);
  }
  s.omit = beast;
  procession(man);
  s.omit = human;
  kennel(wolf);
  s.omit = undefined;
  s.sockets = undefined;
  if (u > 0.37 && !s.only && !s.missing.has('head')) {
    const t = Math.min(1, (u - 0.37) / 0.49),
      j = from.head!;
    const hat = new Pen(
      root.g,
      s,
      j[0] + t * 42,
      j[1] - 32 * (1 - t) - Math.sin(t * Math.PI) * 29 + (root.y - j[1] - 5) * t * t,
      1.65,
      t * 2.8,
    );
    hat.poly('blood', 3, -5, 0, -8, -11, -6, -18, 0, -14, 4, -6, 4, 0);
    hat.poly('bone', 4, -6, -1, -7, -10, -6, -16, -1, -10, 0, -2);
    hat.line('gold', 4, -7, -8, 1, -6);
  }
}
