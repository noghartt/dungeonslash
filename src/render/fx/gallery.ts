import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import type { GalleryEntry } from '../pixel/gallery-types';
import { LIGHT, LightMap, type Light } from '../pixel/light';
import { quantize } from '../pixel/post';
import { roomStatic } from '../pixel/styleframe/ossuary';
import { renderHero } from '../pixel/styleframe/hero';
import { renderSkeleton, renderSkeletonGib } from '../pixel/styleframe/skeleton-soldier';
import { FxSystem } from './system';
import { signatureCards } from './signature-gallery';
import { bloodbathPlate } from './bloodbath';
import type { StatusId } from '../../data/ids';
import { type Delivery, type Element } from './spells';

// Cropped 1:1, never rescaled. Back wall, foot and rank spacing are the battle layout.
const W = 336,
  H = 178,
  F = 150,
  X = 186;
let base: PixelBuffer | undefined, lm: LightMap | undefined;
const skull = () => renderSkeletonGib('head');
let hero: PixelBuffer | undefined,
  idle: PixelBuffer | undefined,
  enemy: PixelBuffer | undefined,
  headless: PixelBuffer | undefined;
type Setup = (fx: FxSystem) => void;
function card(id: string, label: string, offset: number, setup: Setup, cycle = 1500): GalleryEntry {
  let last = -1,
    lastTime = -1,
    fx: FxSystem,
    cache: PixelBuffer;
  return {
    id,
    label,
    group: 'fx',
    w: W,
    h: H,
    scale: 2,
    animated: true,
    draw(ctx, t) {
      let time = (Math.floor(t / 80) * 80 + offset) % cycle;
      if (!cache || time !== last) {
        if (!fx || time < last || t - lastTime >= cycle) {
          fx = new FxSystem({ floorY: F, seed: 436, width: W, height: H });
          setup(fx);
          fx.update(time);
        } else fx.update(time - last);
        last = time;
        lastTime = t;
        base ??= roomStatic().albedo.crop(140, 120, W, H);
        lm ??= new LightMap(W, H, { ambient: [0.2, 0.19, 0.25], steps: 7, edge: 0.32 }).setStatic([
          { x: 86, y: 88, radius: 160, color: LIGHT.lantern, intensity: 0.9 },
          { x: 206, y: 140, radius: 130, color: LIGHT.moon, squash: 0.36, intensity: 0.7 },
          { x: 220, y: 80, radius: 150, color: LIGHT.candle, intensity: 0.57 },
        ]);
        cache = id === 'atmosphere' ? roomStatic().albedo.crop(20, 120, W, H) : base.clone();
        fx.drawBack(cache);
        idle ??= renderHero('idle', 250);
        hero ??= renderHero('attack', 420);
        enemy ??= renderSkeleton('idle', 350);
        headless ??= renderSkeleton('decapitated', 400);
        cache.blit(
          id.startsWith('rite_') || id === 'arterial' || id === 'atmosphere' || id === 'statuses' ? idle : hero,
          89 - 62,
          F - 122,
        );
        cache.blit(id === 'fountain' ? headless : enemy, X - 64, F - 114);
        fx.drawFront(cache);
        let lights: Light[] = [];
        fx.appendLights(lights);
        lm.render(lights, time).apply(cache);
        if (id === 'statuses') {
          const [a, b, c] = diagnoses[Math.floor(time / 1250) % diagnoses.length]!;
          fx.status('a', a, X, F, 82);
          fx.status('b', b, X, F, 82);
          fx.status('c', c, 89, F);
        }
        fx.drawGlow(cache);
        quantize(cache);
      }
      putBuffer(ctx, cache);
    },
  };
}
const diagnoses: readonly (readonly [StatusId, StatusId | null, StatusId])[] = [
  ['marked', 'frostbite', 'regen'],
  ['burn', null, 'guard'],
  ['shocked', null, 'riposte'],
  ['bleed', 'stun', 'hallowed'],
  ['blight', 'blind', 'frenzy'],
];
const entries: GalleryEntry[] = [
  card('arterial', 'Arterial cut · fan, satellites & wet shoe prints', 175, (f) => {
    f.spray(91, 93, -2.65, 'fresh', 2);
    f.mark('splat', 71, F + 1);
    f.mark('streak', 62, F + 6);
    f.mark('footprint', 104, F + 4);
    f.mark('footprint', 116, F + 6);
    f.mark('wall', 45, 60);
    f.caption('CRIT 38', 89, 43, 'gold', true);
  }),
  card(
    'fountain',
    'Vertebral fountain · skull tumbles to rest',
    260,
    (f) => {
      f.fountain(X, 83, 'undead');
      f.gib(skull(), X, 81, 1, 'undead');
      f.mark('pool', X, F, 'undead');
      f.boneShatter(X, 83, -0.85);
    },
    2400,
  ),
  card(
    'impact',
    'Steel meets steel · parry & hit-stop',
    70,
    (f) => {
      f.impact('parry', 146, 103, 1, true);
      f.caption('PARRY', 155, 40, 'steel');
    },
    750,
  ),
  card(
    'weapon',
    'Crescent and thrust · leading steel edge',
    60,
    (f) => {
      f.impact('slash', 127, 97);
      f.impact('pierce', 176, 96);
    },
    600,
  ),
  card(
    'afterimage',
    'Evasion · fading silhouette and whiff',
    120,
    (f) => {
      f.afterimage(renderSkeleton('hit', 0), X - 82, F - 114);
      f.impact('miss', 146, 96);
      f.caption('DODGE', X, 45, 'steel');
    },
    850,
  ),
  card('last_rites', "Death's Door · pulse & warning", 200, (f) => {
    f.hurtFlash();
    f.deathsDoor = true;
    f.caption("DEATH'S DOOR", 90, 46, 'blood', true);
  }),
  card('statuses', 'Diagnosis · thirteen conditions on two actors', 320, () => {}, diagnoses.length * 1250),
  card('summon', 'Bone thrall · churned earth and invocation', 590, (f) => f.summon(X, 132)),
  card('corpse', 'Corpse detonation · malison and bone splinters', 230, (f) => f.corpseExplosion(X, 106, 'undead')),
  card('atmosphere', 'Draught · guttering iron, ash and ground fog', 500, (f) => {
    f.atmosphere = {
      seed: 12,
      floorY: F,
      actorXs: [89, X],
      fixtures: [
        { kind: 'torch', x: 72, y: 24, seed: 12 },
        { kind: 'shaft', x: 162, y: 0, seed: 6 },
        { kind: 'drip', x: 53, y: 8, seed: 19 },
      ],
    };
  }),
  card(
    'bloodbath_detail',
    'Impact detail · pooled grains over baked stains',
    100,
    (f) => {
      for (let i = 0; i < 28; i++) f.spray(125 + (i % 5) * 11, 120, -1.1, 'fresh', 1.5);
      f.update(1900);
      for (let i = 0; i < 22; i++)
        f.spray(71 + (i % 5) * 42, 96 + (i % 3) * 10, -1.9 + (i % 3) * 0.9, i % 3 ? 'undead' : 'fresh', 1.5);
    },
    1850,
  ),
];
for (const [e, mode] of Object.entries({
  fire: 'projectile',
  frost: 'projectile',
  shock: 'beam',
  blight: 'area',
  holy: 'beam',
  occult: 'beam',
  bleed: 'projectile',
  stress: 'area',
}) as [Element, Delivery][]) {
  entries.push(
    card(`rite_${e}`, `${e} · ${mode} / cast, travel, rupture, linger`, e === 'blight' ? 620 : 404, (f) =>
      f.cast(e, mode, 108, 105, 179, 101),
    ),
  );
}
entries.push(
  card('boot_trail', 'Floor record · tracks in blood and a drag through grave-ichor', 920, (f) => {
    f.mark('pool', X, F, 'undead');
    f.mark('streak', X + 34, F + 3, 'undead');
    f.mark('splat', 68, F);
    for (let i = 0; i < 8; i++) f.mark('footprint', 68 + i * 11, F + 8 + (i % 2) * 3, 'fresh');
  }),
  card(
    'muzzle',
    'Flintlock · powder flash and incandescent spall',
    55,
    (f) => f.impact('muzzle', 121, 100, 1, true),
    850,
  ),
);
let full: ReturnType<typeof bloodbathPlate> | undefined,
  last = -1,
  plate: PixelBuffer | undefined;
entries.push({
  id: 'bloodbath',
  label: 'Four ranks · full albedo / dynamic FX / lighting / emissive composition',
  group: 'fx',
  w: 640,
  h: 360,
  scale: 1,
  animated: true,
  draw(ctx, t) {
    const v = (Math.floor(t / 80) * 80 + 130) % 2100;
    if (!full || v < last) {
      full = bloodbathPlate();
      last = 0;
      plate = undefined;
    }
    if (!plate || v !== last) {
      full.fx.update(v - last);
      plate = full.render(v);
      last = v;
    }
    putBuffer(ctx, plate);
  },
});
export const galleryEntries = [...entries, ...signatureCards()];
