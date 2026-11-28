// Full stage, optically identical to the combat composition (material passes in order).
// All cards share immutable albedo, actor poses, room fixture lights and one LightMap.
import { createEnemyActor, type ActorSprite } from '../sprites';
import { SPELLS } from '../../data/ids';
import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import { LightMap, LIGHT, blitEmissive, type Light } from '../pixel/light';
import { quantize } from '../pixel/post';
import { HERO_EMISSIVE, renderHero } from '../pixel/styleframe/hero';
import { renderSkeleton, SKELETON_EMISSIVE } from '../pixel/styleframe/skeleton-soldier';
import { roomStatic } from '../pixel/styleframe/ossuary';
import type { GalleryEntry } from '../pixel/gallery-types';
import { FxSystem } from './system';
import { fixtures, type Atmosphere } from './air';
import { isSpellSignature, signatureSkills, signatureDuration, type SignatureId, type Aim } from './sequence-types';
let shared: ReturnType<typeof stage> | undefined;
function stage() {
  const room = roomStatic(),
    lm = new LightMap(640, 360, { ambient: [0.13, 0.12, 0.2], steps: 7, edge: 0.32, vignette: 0.5 }),
    air: Atmosphere = {
      fixtures: [
        ...room.torches.map((v, i) => ({ ...v, kind: 'torch' as const, seed: i })),
        ...room.candles.map((v, i) => ({ ...v, kind: 'candle' as const, seed: i })),
      ],
      floorY: 270,
      seed: 21,
    };
  const stat: Light[] = [
    { x: 320, y: 45, color: LIGHT.moon, radius: 215, intensity: 0.46 },
    { x: 370, y: 257, color: LIGHT.moon, radius: 210, squash: 0.41, intensity: 0.6 },
    { x: 480, y: 235, color: [0.72, 0.65, 0.69], radius: 200, intensity: 0.56 },
  ];
  for (const a of air.fixtures)
    stat.push({
      ...a,
      color: LIGHT.torch,
      radius: a.kind === 'torch' ? 196 : 41,
      intensity: a.kind === 'torch' ? 0.73 : 0.4,
    });
  lm.setStatic(stat);
  return {
    room,
    lm,
    air,
    mask: new Uint8Array(640 * 360),
    floorMask: new Uint8Array(640 * 360),
    hero: renderHero('idle', 320),
    swing: renderHero('attack', 540),
    enemies: [0, 1, 2, 3].map((_, i) => renderSkeleton('idle', i * 290)),
    roomFrame: new PixelBuffer(640, 360),
  };
}
const bosses = ['phase_change', 'vicar_transform', 'boss_death'] as const;
const self = new Set<SignatureId>([
  'rite_of_mending',
  'blood_pact',
  'bone_thrall',
  'sanctuary',
  'sight_beyond',
  'umbral_step',
]);
const all = new Set<SignatureId>([
  'grave_chill',
  'hemoplague',
  'lux_benedicta',
  'consecrate',
  'whispers_of_the_void',
  'corpse_explosion',
  'reap',
]);
const best: Partial<Record<SignatureId, number>> = {
  pyre: 720,
  ember_volley: 490,
  rime_shard: 380,
  grave_chill: 750,
  storm_litany: 349,
  lux_benedicta: 650,
  consecrate: 730,
  sanguine_lance: 440,
  hemoplague: 690,
  whispers_of_the_void: 710,
  eldritch_gaze: 725,
  blood_pact: 690,
  rite_of_mending: 602,
  sight_beyond: 510,
  sanctuary: 720,
  bone_thrall: 1000,
  corpse_explosion: 460,
  umbral_step: 430,
  shoot: 223,
  point_blank: 201,
  burn: 262,
  ember_strike: 215,
  boss_death: 810,
  vicar_transform: 525,
};
export function signatureCards(): GalleryEntry[] {
  return [...SPELLS, ...signatureSkills, ...bosses].map((id) => {
    const spell = isSpellSignature(id),
      boss = bosses.some((v) => v === id),
      home = spell || id === 'shoot' ? 189 : id === 'point_blank' ? 265 : boss ? 211 : 263;
    let fx: FxSystem | undefined,
      bossActor: ActorSprite | undefined,
      last = -1,
      cache: PixelBuffer | undefined;
    return {
      id: `${spell ? 'spell' : boss ? 'boss' : 'skill'}_${id}`,
      group: 'fx',
      w: 640,
      h: 360,
      scale: 1,
      animated: true,
      label: `${id.replaceAll('_', ' ')} · ${spell ? 'liturgical sequence' : boss ? 'boss beat' : 'weapon signature'} · release → impact → afterglow`,
      draw(ctx, t) {
        const scene = (shared ??= stage());
        const { room, lm, air, mask, hero, swing, enemies, roomFrame: g } = scene;
        const ms = (Math.floor(t / 64) * 64 + (best[id] ?? 320)) % signatureDuration(id);
        if (!fx || ms < last) {
          fx = new FxSystem({ seed: 217 });
          if (boss) {
            bossActor = createEnemyActor(
              id === 'vicar_transform' ? 'vicar_sanguis' : id === 'phase_change' ? 'bleeding_saint' : 'red_bride',
            );
            bossActor.play(id === 'boss_death' ? 'death' : 'transform');
          }
          const target: Aim = {
            x: self.has(id) ? home : boss ? 368 : 329,
            y: bossActor ? 270 - bossActor.height * 0.52 : id === 'gouge_eye' || id === 'skull_bash' ? 196 : 217,
            feet: 270,
          };
          let aims = [target];
          if (!self.has(id)) {
            const count = all.has(id)
              ? 4
              : id === 'ember_volley'
                ? 3
                : id === 'storm_litany' || id === 'cleave'
                  ? 2
                  : 1;
            aims = Array.from({ length: count }, (_, i) => ({ ...target, x: target.x + i * 80 }));
          }
          fx.signature(id, {
            ...target,
            sx: home + 13,
            sy: 217,
            dir: 1,
            fluid: boss ? 'fresh' : 'undead',
            targets: aims,
            subjectPose: () => {
              if (!bossActor) return;
              const { buf, anchor } = bossActor.frame();
              return { x: 368, feet: 270, part: { buf, pivot: anchor } };
            },
            actorImage: { buf: hero, pivot: [62, 122] },
            summonX: home + 47,
          });
          last = 0;
          cache = undefined;
        }
        if (!cache || ms !== last) {
          fx.update(ms - last);
          bossActor?.update(ms - last);
          scene.floorMask.fill(0);
          g.data.set(room.albedo.data);
          mask.set(room.emissive);
          fx.drawBack(g);
          const look = !spell && !boss && id !== 'shoot' && id !== 'point_blank' ? swing : hero,
            opacity = fx.actorOpacity(home, 270);
          if (opacity >= 0.99) blitEmissive(g, mask, look, home - 62, 148, HERO_EMISSIVE);
          else g.blitDithered(look, home - 62, 148, opacity);
          const cover = (b: PixelBuffer, x: number, y: number) => {
            for (let j = 0; j < b.h; j++)
              for (let i = 0; i < b.w; i++) if (b.data[j * b.w + i]) scene.floorMask[(y + j) * 640 + x + i] = 1;
          };
          if (opacity >= 0.99) cover(look, home - 62, 148);
          if (bossActor) bossActor.draw(g, 368, 270, { emissive: mask, occlusion: scene.floorMask });
          for (let i = bossActor ? 2 : 0; i < 4; i++) {
            const left = 332 + i * 80 - 64;
            blitEmissive(g, mask, enemies[i]!, left, 156, SKELETON_EMISSIVE);
            cover(enemies[i]!, left, 156);
          }
          fx.drawFront(g);
          const lights: Light[] = [{ x: home, y: 231, color: LIGHT.lantern, radius: 152, intensity: 1.05 }];
          fx.appendLights(lights);
          lm.render(lights, ms).apply(g, mask, { floorMask: scene.floorMask });
          fixtures(g, air, ms);
          fx.drawGlow(g);
          quantize(g);
          cache ??= new PixelBuffer(640, 360);
          cache.data.set(g.data);
          last = ms;
        }
        putBuffer(ctx, cache);
      },
    };
  });
}
