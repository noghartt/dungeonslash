// Room-scale choreography: one continuous field measured in world cells, not N identical sprites at N ranks.
import { PAL } from '../../../pixel/palette';
import { prng } from '../../../pixel/prng';
import { EFFECTS, fxFrame, type EffectOptions, type FxId } from './index';
type W = { x: number; y: number; z: number };
/** Pass the affected targets front to back. A ring/curtain stays aligned with the hall when the camera turns. */
export function fxAreaFrame(id: FxId, t: number, targets: readonly W[], opts: EffectOptions = {}) {
  if (!targets.length) return null;
  const first = targets[0]!,
    last = targets[targets.length - 1]!,
    dx = last.x - first.x,
    dy = last.y - first.y;
  const ux = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) || 1 : 0,
    uy = ux === 0 ? Math.sign(dy) || 1 : 0;
  const d = Math.max(0.8, Math.abs(dx * ux + dy * uy)),
    p = Math.min(1, t / 1200),
    r = PAL[EFFECTS[id][1]],
    rng = prng(opts.seed ?? id);
  const center = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2, z: 0.35 };
  const pos = (l: number, s: number, z: number) => ({ x: center.x + ux * l - uy * s, y: center.y + uy * l + ux * s, z });
  const lead = (p - 0.5) * d;
  const focal = pos(lead, 0, id === 'miasma' ? 0.15 : id === 'grave_chill' ? 0.16 : 0.42);
  const f = fxFrame(id, t, focal, opts);
  if (!f) return null;
  const trail = (a: W, b: W, color: number, size: number, emissive = true) =>
    f.points.push({ ...a, color, size, emissive, streak: [a.x - b.x, a.y - b.y, a.z - b.z] });
  if (id === 'blood_rain' || id === 'hemoplague') {
    f.billboards = [];
    for (let i = 0; i < 73; i++) {
      const l = rng.range(-0.59, 0.59) * d,
        s = rng.jitter(1.26),
        q = (p * 1.65 + rng.next()) % 1,
        z = (1 - q * q) * 1.22;
      const a = pos(l, s + q * 0.09, z),
        size = rng.int(4, 8);
      trail(a, pos(l, s + q * 0.09 - 0.012, z + 0.035 + 0.045 * q), PAL.blood[3 + (i % 3)]!, size);
      if (i % 3 === 0) f.points.push({ ...a, z: z + 0.005, color: PAL.blood[7]!, size: 2, emissive: true });
      if (q > 0.79) {
        const hit = pos(l, s + 0.09, 0.012);
        trail(hit, pos(l + 0.038, s + 0.11, 0.012), PAL.blood[4]!, 6);
      }
    }
    if (id === 'hemoplague')
      for (let j = 0; j < targets.length; j++) {
        const t0 = targets[j]!,
          loc = fxFrame('miasma', t, { ...t0, z: 0.12 }, { scale: 0.63 });
        if (loc) f.billboards.push(...loc.billboards);
      }
  } else if (id === 'consecrate' || id === 'holy_nova' || id === 'lux_benedicta') {
    const nova = id === 'holy_nova',
      seal = id === 'consecrate',
      size = nova ? 0.35 + p * 1.85 : 1.08;
    const point = (a: number, k: number) => pos(Math.cos(a) * (d * 0.52 + 0.32) * size * k, Math.sin(a) * size * k, 0.016);
    for (let i = 0; i < 96; i++)
      for (const k of [1.025, 1, 0.982, 0.91]) {
        const a = (i * Math.PI) / 48,
          v = point(a, k);
        trail(v, point(a - 0.057, k), r[k === 1 ? 6 : k === 0.982 ? 5 : k > 1 ? 2 : 4]!, k === 1 ? 5 : 3);
        if (i % 8 === 0 && k === 1) {
          trail({ ...v, z: 0.13 + (seal ? 0 : 0.21 * Math.sin(p * Math.PI)) }, v, r[7]!, 2);
          if (seal) trail(point(a, 1), point(a + (Math.PI * 2) / 3, 1), r[4]!, 1);
        }
      }
    if (nova) f.billboards = [];
    f.lights[0]!.radius = 2.65;
    f.lights[0]!.intensity = 1.85;
    f.lights.push({ ...f.lights[0]!, ...pos(-d * 0.43, -0.2, 0.38), radius: 1.7, intensity: 1.35 });
  } else if (id === 'miasma') {
    f.billboards = [];
    for (let i = 0; i < 8; i++) {
      const a = pos(
          (i / 7 - 0.53) * d,
          0.39 * Math.sin(i * 2 + p * 5),
          0.17 + (i % 3) * 0.085 + 0.045 * Math.cos(p * 6 + i),
        ),
        v = fxFrame(id, (t + i * 75) % 1200, a, { scale: i % 2 ? 1.45 : 1.15 });
      if (v) f.billboards.push(...v.billboards.map((b) => ({ ...b, alpha: i % 2 ? 0.49 : 0.32 })));
    }
  } else if (id === 'grave_chill') {
    for (let j = 0; j < 26; j++) {
      const l = rng.range(-0.6, 0.55) * d,
        s = rng.jitter(1.12),
        v = pos(l, s, 0.015);
      const ahead = l > lead + 0.2;
      trail(v, pos(l - 0.12, s - 0.05, 0.015), r[ahead ? 2 : 4]!, 2);
      if (!ahead)
        for (let i = 0; i < 4; i++) {
          const h = rng.range(0.035, 0.16),
            tip = pos(l + 0.025, s + (0.06 * i) / 4, h);
          trail(tip, v, r[5 + (i % 3)]!, 3);
        }
    }
  } else {
    for (let j = 0; j < 76; j++) {
      const a = rng.range(0, Math.PI * 2),
        v = (rng.next() + p) % 1,
        l = (v - 0.5) * d,
        s = Math.sin(a + v * 7) * v,
        h = 0.26 + v * 0.45 * Math.cos(a);
      const tip = pos(l, s, Math.max(0.018, h));
      trail(
        tip,
        pos(l - 0.06, s - 0.016, tip.z + 0.022),
        id === 'corpse_explosion' && j % 3 ? PAL.blood[4 + (j % 3)]! : r[3 + (j % 4)]!,
        rng.int(1, 5),
      );
    }
  }
  return f;
}
