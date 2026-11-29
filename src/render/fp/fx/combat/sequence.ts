// Cast preview and optional game-facing sampler. No timers or mutation of combat state. The carrier
// follows world coordinates (including eye height) and keeps emitting light as it crosses the hall.
import type { SpellId } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL, red, green, blue } from '../../../pixel/palette';
import { hashString } from '../../../pixel/prng';
import type { FpSprite } from '../../types';
import { fxFrame, type EffectOptions } from './index';
import { fxAreaFrame } from './field';
import { areaEffects, EFFECTS } from './registry';
import { crystal, drop, flameRibbon } from './ornaments';
import { drawSkull } from '../../env/skull';

export const SPELL_ATTACK = { releaseMs: 450, impactMs: 975, durationMs: 2175 } as const;
type World = { x: number; y: number; z: number };
export interface SpellPath extends EffectOptions {
  from: World;
  target: World;
  targets?: readonly World[];
}
const cache = new Map<string, FpSprite>();
function carrier(id: SpellId, frame: number, seal: boolean) {
  const mat = EFFECTS[id][1],
    key = `${id}:${frame}:${seal}`;
  let value = cache.get(key);
  if (value) return value;
  const r = PAL[mat],
    b = new PixelBuffer(46, 52),
    x = 23,
    y = 26,
    a = (frame * Math.PI) / 8;
  if (seal) {
    const radius = 11 + frame * 0.43;
    for (let i = 0; i < 16; i++) {
      const phi = (i * Math.PI) / 8 + a * 0.28,
        xx = x + Math.cos(phi) * radius,
        yy = y + Math.sin(phi) * radius * 0.52;
      b.line(xx, yy, x + Math.cos(phi + 0.27) * radius, y + Math.sin(phi + 0.27) * radius * 0.52, r[i % 4 === 0 ? 6 : 4]!);
      if (i % 2 === 0) b.line(xx, yy, xx, yy - (i % 4 === 0 ? 5 : 2), r[5]!);
    }
  }
  switch (mat) {
    case 'gold':
      if (id === 'ember_volley' || id === 'pyre')
        for (let i = 0; i < 3; i++) flameRibbon(b, x - 6 + i * 6, y + 6 - (i % 2) * 4, 12 + i * 2, 3.5, a + i);
      else {
        b.fillCircle(x, y, 7, r[4]!)
          .fillCircle(x - 1, y - 1, 5, r[6]!)
          .fillCircle(x - 1, y - 2, 3, r[7]!);
        for (let i = 0; i < 8; i++) {
          const t = (i * Math.PI) / 4 + a * 0.14;
          b.line(x + Math.cos(t) * 8, y + Math.sin(t) * 8, x + Math.cos(t) * 12, y + Math.sin(t) * 12, r[5]!);
        }
      }
      break;
    case 'teal':
      for (let i = 0; i < 4; i++) crystal(b, x - 6 + i * 3, y + 5 - i * 2, 10 - i, -13 + i * 2, 2.6);
      break;
    case 'blood':
      b.capsule(x - 9, y + 7, x + 2, y - 2, 3.5, 5.3, (s) => (s > 0.58 ? r[7]! : s > 0.1 ? r[5]! : r[2]!)).capsule(
        x + 2,
        y - 2,
        x + 14,
        y - 16,
        5.2,
        0.6,
        (s) => (s > 0.55 ? r[7]! : s > 0 ? r[5]! : r[3]!),
      );
      for (let i = 0; i < 6; i++) drop(b, x - 8 - i * 2 + Math.sin(a + i) * 2.4, y + 5 + i * 2, 4, 1.7);
      break;
    case 'bone':
      drawSkull(b, x - 6, y - 8, 13, { seed: 17, jaw: true });
      break;
    default:
      b.fillEllipse(x - 11, y - 5, 22, 10, r[4]!)
        .strokeEllipse(x - 11, y - 5, 22, 10, r[6]!)
        .fillEllipse(x - 3, y - 5, 6, 10, PAL.night[0]!)
        .fillCircle(x - 3, y - 2, 1, PAL.bone[7]!);
      break;
  }
  value = { buf: b, ox: x, oy: y, pxPerUnit: 180, emissive: Uint8Array.from(b.data, (c) => +(c !== 0)) };
  if (cache.size >= 96) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}
export function spellAttackFrame(id: SpellId, tMs: number, path: SpellPath) {
  if (tMs < 0 || tMs >= SPELL_ATTACK.durationMs) return null;
  const { releaseMs, impactMs } = SPELL_ATTACK;
  if (tMs >= impactMs) {
    const impact = tMs - impactMs;
    // `from` is deliberately omitted here. The impact MUST stay on the target rather than
    // replaying the travel time for projectiles that fxFrame can animate separately.
    const { from: _, target, targets, ...options } = path;
    return areaEffects.includes(id) && targets && targets.length > 1
      ? fxAreaFrame(id, impact, targets, options)
      : fxFrame(id, impact, target, options);
  }
  const cast = tMs < releaseMs,
    t = Math.floor(tMs / 75) * 75,
    frame = Math.floor(t / 75) % 16,
    u = cast ? 0 : Math.min(1, (t - releaseMs) / (impactMs - releaseMs)),
    seed = hashString(id) % 17;
  const at = (v: number) => ({
    x: path.from.x + (path.target.x - path.from.x) * v,
    y: path.from.y + (path.target.y - path.from.y) * v,
    z: path.from.z + (path.target.z - path.from.z) * v + 0.15 * Math.sin(v * Math.PI),
  });
  const pos = at(u),
    r = PAL[EFFECTS[id][1]],
    base = r[5]!;
  const f: NonNullable<ReturnType<typeof fxFrame>> = {
    billboards: [
      { ...pos, sprite: carrier(id, frame, cast), scale: (cast ? 0.4 + (0.52 * t) / releaseMs : 0.94) * (path.scale ?? 1) },
    ],
    points: [],
    lights: [
      {
        ...pos,
        radius: cast ? 1.3 + t / releaseMs : 2.35,
        intensity: cast ? 0.28 + t / releaseMs : 1.6,
        color: [red(base) / 190, green(base) / 190, blue(base) / 190],
      },
    ],
  };
  for (let i = 0; i < (cast ? 19 : 24); i++) {
    const phase = (i / (cast ? 19 : 24) + t * 0.0009) % 1,
      a = phase * 4.3 * Math.PI + seed,
      base = at(Math.max(0, u - phase * 0.34));
    const amp = cast ? 0.025 + phase * 0.045 : 0.037 * phase;
    f.points.push({
      ...base,
      y: base.y + Math.cos(a) * amp,
      z: base.z + Math.sin(a) * amp + (cast ? phase * 0.045 : 0),
      size: 2 + (1 - phase) * 3,
      color: r[6 - Math.floor(phase * 3)]!,
      emissive: true,
    });
  }
  if (!cast && id === 'sanguine_lance') f.lights.push({ ...f.lights[0]!, z: 0.24, radius: 1.45, intensity: 0.95 });
  return f;
}
