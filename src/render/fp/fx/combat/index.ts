import type { CreatureTag, DamageType, Rank, SpellId, StatusId } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL, blue, green, red } from '../../../pixel/palette';
import { hash3, hashString, prng } from '../../../pixel/prng';
import { FP_H, FP_W, RANK_DIST, RANK_LANE, type FpLight, type FpPoint, type FpSprite } from '../../types';
import type { FpBillboard } from '../../core/sprites';
import { goreBurst, type GoreSetting } from '../gore';
import type { ParticleSpawn } from '../particles';
import { paintEffect } from './paint';
import { vestment } from './ornaments';
import { drawPeriphery } from './periphery';
import { EFFECTS, FX_DURATION, areaEffects, type EffectId } from './registry';
export { EFFECTS, areaEffects, type EffectId };
export type FxId = EffectId;
type World = { x: number; y: number; z: number };
export type EffectAt = World | { rank: Rank } | 'screen' | { screen: { w: number; h: number } };
export interface EffectOptions {
  /** Actual battle rank (1..4), used for native-resolution status detail. */
  rank?: Rank;
  seed?: number;
  from?: World;
  scale?: number;
  gore?: GoreSetting;
  blood?: 'fresh' | 'undead';
  subject?: FpSprite;
  enchantLight?: Pick<FpLight, 'color' | 'radius' | 'flicker'>;
}
const flying: readonly EffectId[] = ['ember_volley', 'rime_shard', 'sanguine_lance'];
export const fxClip = (id: EffectId) => ({
  ms: FX_DURATION,
  impactMs: flying.includes(id) ? 600 : 0,
  loop: EFFECTS[id][0] === 'orbit',
});
export function fxForSpell(id: SpellId): { cast?: FxId; projectile?: FxId; impact: FxId; area?: FxId } {
  if (areaEffects.includes(id)) return { area: id, impact: id };
  if (flying.includes(id))
    return { projectile: id, impact: id === 'ember_volley' ? 'pyre' : id === 'rime_shard' ? 'grave_chill' : 'pierce' };
  return { impact: id };
}
const hit: Record<DamageType, FxId> = {
  slash: 'slash',
  pierce: 'pierce',
  blunt: 'blunt',
  fire: 'pyre',
  frost: 'rime_shard',
  blight: 'miasma',
  shock: 'storm_litany',
  holy: 'lux_benedicta',
  occult: 'eldritch_gaze',
  stress: 'whispers_of_the_void',
};
export const fxForHit = (type: DamageType, o: { crit: boolean; blocked?: boolean }): FxId =>
  o.blocked ? 'block' : hit[type];
export const fxForStatus = (id: StatusId) => ({ aura: id, screen: id });
export const fxForHeal = (): FxId => 'heal';
export const fxForBlock = (): FxId => 'block';
export const fxForDodge = (): FxId => 'dodge';
export const fxForDeath = (_tags: readonly CreatureTag[]): FxId => 'death';
const dryHit: Partial<Record<FxId, FxId>> = {
  slash: 'blunt',
  pierce: 'blunt',
  stump_bash: 'blunt',
  bite: 'blunt',
  bleed: 'guard',
};
/**
 * assets v2 (ADR 0036, additive): the effect that plays for `id` with the gore setting off (a wet blow's dry
 * self; `id` itself when it shows no blood). `fxFrame` applies it on its own; the scenes' adapter asks so a v2
 * sheet is looked up for the effect that will really play, and to know which blows are wet.
 */
export const fxDry = (id: FxId): FxId => dryHit[id] ?? id;
// A cached actor sprite may be very large at rank 1. Retain at most one transformed
// pose per live source sprite, never all sixteen dissolve steps per enemy per seed.
const ghosts = new WeakMap<FpSprite, { key: string; sprite: FpSprite }>();
const cache = new Map<string, FpSprite>();
function sprite(id: FxId, frame: number) {
  const key = id + frame;
  let value = cache.get(key);
  if (!value) {
    value = paintEffect(id, frame);
    if (cache.size >= 192) cache.delete(cache.keys().next().value!);
    cache.set(key, value);
  }
  return value;
}
/** Place in actual world coordinates (no implicit camera). Supply `from` for a travelling bolt.
 * For a continuous effect across several ranks use `fxAreaFrame` from `./field` instead. */
export function fxFrame(
  id: FxId,
  tMs: number,
  at: World,
  o: EffectOptions = {},
): { billboards: FpBillboard[]; points: FpPoint[]; lights: FpLight[] } | null {
  if (o.gore === 'off') id = dryHit[id] ?? id;
  const clip = fxClip(id);
  if (tMs < 0 || (!clip.loop && tMs >= clip.ms)) return null;
  const ms = tMs % clip.ms,
    frame = Math.floor((ms * 16) / clip.ms),
    p = frame / 15;
  const [gesture, material] = EFFECTS[id],
    u = flying.includes(id) && o.from ? Math.min(1, ms / clip.impactMs) : 1;
  const origin = o.from ?? at,
    x = origin.x + (at.x - origin.x) * u,
    y = origin.y + (at.y - origin.y) * u,
    z = origin.z + (at.z - origin.z) * u;
  const base = PAL[material][5]!,
    fade = clip.loop ? 1 : Math.min(1, (1 - p) * 4 + 0.12),
    scale = o.scale ?? 1;
  const radiant = ['pyre', 'comets', 'sun', 'ward', 'seal', 'bolt', 'crystal', 'lance'].includes(gesture);
  const light: FpLight = {
    x,
    y,
    z,
    radius: radiant ? 2.65 : gesture === 'orbit' ? 1.2 : 2.25,
    color: [red(base) / 190, green(base) / 190, blue(base) / 190],
    intensity: (radiant ? 1.85 : 1) * (0.65 + 0.35 * Math.sin(Math.PI * p)) * fade,
  };
  // Cold status light grazes the silhouette rather than reclassifying every bone/skin
  // pixel to the violet/teal material ramp. The links/crystal facets carry the saturation.
  if (id === 'sanguine_lance') {
    light.color = [1.02, 0.61, 0.54];
    light.intensity = Math.min(light.intensity ?? 1, 1.22);
  }
  if (id === 'rime_shard') {
    light.color = [0.69, 0.87, 0.91];
    light.intensity = Math.min(light.intensity ?? 1, 1.32);
  }
  if (id === 'cursed' || id === 'frostbite') {
    light.color = id === 'cursed' ? [0.77, 0.72, 0.86] : [0.72, 0.88, 0.84];
    light.intensity = 0.32;
    light.radius = 0.85;
  }
  if (id.startsWith('enchant_') && o.enchantLight) Object.assign(light, o.enchantLight);
  const ground = gesture === 'seal' || gesture === 'ward';
  const billboards: FpBillboard[] = [
    { x, y, z: ground ? 0.12 : z, sprite: vestment(id, frame, o.rank ?? 2) ?? sprite(id, frame), scale, dither: fade },
  ];
  if (gesture === 'cloud') billboards[0]!.alpha = 0.56;
  if (o.subject && (id === 'death' || gesture === 'echo')) {
    const subject = o.subject;
    // Preserve armour, missing limbs and original silhouette. Caller supplies the actual
    // target sprite and anchors `at` at the feet when sampling a dissolve/afterimage.
    const key = id === 'death' ? `death:${frame}:${o.seed ?? 7}` : 'echo';
    const cached = ghosts.get(subject);
    let ghost = cached?.key === key ? cached.sprite : undefined;
    if (!ghost) {
      const after = subject.buf.clone().map((c, xx, yy) => {
        if (!c) return 0;
        if (id === 'death') {
          const noise = hash3(xx >> 1, yy >> 1, o.seed ?? 7) % 23;
          const boundary = (subject.buf.h + 24) * (1 - p) - 12 + Math.sin(xx * 0.31 + p * 6) * 9 + (noise - 11) * 0.84;
          return yy > boundary
            ? 0
            : yy > boundary - 2
              ? noise % 4
                ? PAL.blood[3]!
                : PAL.gold[5]!
              : yy > boundary - 5
                ? PAL.stone[3]!
                : c;
        }
        return PAL.night[Math.min(6, 2 + Math.floor((red(c) + blue(c)) / 85))]!;
      });
      ghost = { ...subject, buf: after };
      ghosts.set(subject, { key, sprite: ghost });
    }
    if (id === 'death') billboards.unshift({ x, y, z, sprite: ghost, scale, actor: true });
    else
      for (let i = 0; i < 3; i++)
        billboards.unshift({
          x,
          y: y - (p + 0.16) * i * 0.15,
          z,
          sprite: ghost,
          scale,
          actor: true,
          dither: fade * (0.85 - i * 0.22),
        });
    // Foot-anchored outline dust rises to mid-body.
    billboards[billboards.length - 1]!.z = z + (subject.oy / subject.pxPerUnit) * 0.5;
  }
  const points: FpPoint[] = [];
  // The inscription itself lies in the floor plane. The vertical billboard supplies rising rays.
  if (ground)
    for (let i = 0; i < 64; i++) {
      const a = (i * Math.PI) / 32,
        r = (0.29 + 0.08 * Math.sin(p * Math.PI)) * scale;
      points.push({
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        z: 0.014,
        color: PAL[material][i % 4 === 0 ? 6 : 4]!,
        size: 3,
        emissive: true,
        streak: [(Math.cos(a) - Math.cos(a - 0.08)) * r, (Math.sin(a) - Math.sin(a - 0.08)) * r, 0],
      });
    }
  if (u < 1 && o.from)
    for (let i = 1; i <= 5; i++) {
      const v = Math.max(0, u - i * 0.037);
      points.push({
        x: origin.x + (at.x - origin.x) * v,
        y: origin.y + (at.y - origin.y) * v,
        z: origin.z + (at.z - origin.z) * v,
        color: PAL[material][6 - i]!,
        emissive: true,
        size: (7 - i) * scale,
      });
    }
  return { billboards, points, lights: [light] };
}
/** Emit once into the room's ParticleSystem. Physical blood then collides, clots and pools in GoreWorld. */
export function fxParticles(id: FxId, at: World, o: EffectOptions = {}): ParticleSpawn[] {
  const rng = prng(o.seed ?? hashString(id));
  if (id === 'bleed' && o.gore !== 'off') {
    return Array.from({ length: o.gore === 'reduced' ? 3 : 7 }, (_, i) => ({
      ...at,
      kind: 'droplet',
      blood: o.blood,
      vx: rng.jitter(0.14),
      vy: rng.jitter(0.11),
      vz: -0.16,
      delayMs: i * 100,
      amount: 4,
    }));
  }
  if (
    [
      'kick',
      'punch',
      'headbutt',
      'stump_bash',
      'bite',
      'shoulder_charge',
      'slash',
      'pierce',
      'blunt',
      'corpse_explosion',
      'sanguine_lance',
      'hemoplague',
      'blood_rain',
    ].includes(id)
  ) {
    return goreBurst({
      origin: [at.x, at.y, at.z],
      seed: o.seed ?? hashString(id),
      kind: o.blood ?? 'fresh',
      setting: o.gore,
      dir: [id === 'slash' ? 1 : 0.1, 0.6, 0.52],
      spread: id === 'pierce' ? 0.19 : id === 'blunt' ? 1.5 : 0.72,
      severed: id === 'corpse_explosion' ? 'arm' : undefined,
      chips: id === 'blunt' ? 7 : id === 'corpse_explosion' ? 17 : 0,
      amount: id === 'corpse_explosion' ? 55 : 22,
    }).particles;
  }
  if (fxClip(id).loop) return [];
  const [motif, ramp] = EFFECTS[id];
  return Array.from({ length: 12 }, () => ({
    ...at,
    kind: ramp === 'gold' ? (motif === 'sparks' ? 'spark' : 'ember') : ramp === 'bone' ? 'chip' : 'dust',
    vx: rng.jitter(0.55),
    vy: rng.jitter(0.65),
    vz: rng.range(0.22, 1.4),
    size: rng.int(1, 4),
  }));
}
/** Peripheral tracery for the hero; never paint over centre or depend on the internal resolution. */
export function drawScreenFx(b: PixelBuffer, id: FxId, tMs: number, strength: number) {
  if (strength <= 0 || tMs < 0 || (!fxClip(id).loop && tMs >= FX_DURATION)) return;
  const frame = Math.floor(tMs / 75) % 16,
    rng = prng(id),
    ramp = PAL[EFFECTS[id][1]],
    level = Math.min(1, strength);
  if (drawPeriphery(b, id, frame, level)) return;
  if (!fxClip(id).loop) {
    // Hero-targeted heal, drink, block and counterstrike happen near the hands. Keep the
    // enemy's face clear instead of pasting a status effect over the crosshair.
    const spr = sprite(id, frame),
      x = Math.round(b.w * (id === 'block' || id === 'parry' ? 0.28 : 0.64)),
      y = Math.round(b.h * 0.68);
    b.blitDithered(spr.buf, x - spr.ox, y - spr.oy, level * Math.min(1, (1 - frame / 16) * 4));
    return;
  }
  if (id !== 'cursed') {
    const spr = sprite(id, frame),
      src = spr.buf,
      bounds = src.bounds();
    if (!bounds) return;
    const y0 = bounds.y,
      x0 = bounds.x;
    for (let side = 0; side < 2; side++)
      for (let j = 0; j < Math.max(2, Math.floor(b.h / 70)); j++) {
        const x = side ? b.w - 1 - bounds.w * 0.57 : -bounds.w * 0.43,
          y = ((j + 0.5) * b.h) / Math.max(2, Math.floor(b.h / 70)) + rng.jitter(9);
        b.blitDithered(src, Math.round(x - x0), Math.round(y - y0 - bounds.h * 0.5), 0.5 + 0.45 * level);
      }
    return;
  }
  for (const side of [-1, 1])
    for (let j = 0; j < 4; j++) {
      const cy = (b.h * (j + 0.4)) / 4,
        len = b.h * 0.12,
        wide = (8 + rng.next() * 13) * level;
      let lx = 0,
        ly = 0;
      for (let i = 0; i <= 24; i++) {
        const u = i / 24,
          w = wide * Math.sin(Math.PI * u) ** 1.4 * (1 + 0.2 * Math.sin(u * 9 + frame * 0.38 + j)),
          x = side === 1 ? b.w - 1 - w : w,
          y = cy + len * (u * 2 - 1);
        if (i > 0) b.line(lx, ly, x, y, ramp[i > 9 && i < 15 ? 4 : 2]!);
        if (i % 5 === 2)
          b.polyline(
            [
              [x, y],
              [x - side * w * 0.4, y - 4],
              [x - side * w * 0.6, y - 9],
            ],
            ramp[i === 12 ? 6 : 3]!,
          );
        lx = x;
        ly = y;
      }
    }
}
/** Combined convenience API: sample exact time zero once per event to emit its particle
 * burst. Other times are side-effect-free visual frames. For a playback clock that can
 * skip zero, schedule `fxParticles` once in its event handler and sample `fxFrame`. */
export function playEffect(id: FxId, at: EffectAt, t: number, o: EffectOptions = {}) {
  if (at === 'screen' || 'screen' in at) {
    const { w, h } = at === 'screen' ? { w: FP_W, h: FP_H } : at.screen;
    const buf = new PixelBuffer(w, h);
    drawScreenFx(buf, id, t, 1);
    return { overlay: { buf, ox: 0, oy: 0, pxPerUnit: 1 }, particles: [], lights: [], billboards: [], points: [] };
  }
  const pos = 'rank' in at ? { x: RANK_LANE[at.rank - 1]!, y: RANK_DIST[at.rank - 1]!, z: 0.46 } : at;
  return {
    ...(fxFrame(id, t, pos, 'rank' in at ? { ...o, rank: at.rank } : o) ?? { lights: [], billboards: [], points: [] }),
    particles: t === 0 ? fxParticles(id, pos, o) : [],
  };
}
