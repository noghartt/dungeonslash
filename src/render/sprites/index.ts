// Actor registry (contract: ./types.ts). Monster areas register factories by exporting
// `actors: Partial<Record<CreatureId, ActorFactory>>` from src/render/sprites/<area>/actors.ts; this module collects
// them. Creatures without registered art get the style-frame skeleton as a stand-in (`actor.placeholder === true`).
//
//   const enemy = createEnemyActor('ghoul', { seed: 7 });
//   const hero = createHeroActor(heroLook(state.hero));
//   const face = heroPortraitCanvas(heroLook(state.hero), { size: 48 });   // HUD / village / character sheet
//   enemy.play('claw', { onEvent: (e) => e.type === 'impact' && applyHit() });
//   enemy.update(dt); enemy.draw(albedo, x, 270, { emissive, occlusion });

import { CREATURES, type CreatureId } from '../../data/ids';
import { placeholderActor } from './reference';
import type { ActorFactory, ActorModule, ActorOptions, ActorSprite } from './types';

export * from './types';
export { RigActor, type BoneAnchor, type RigActorDef, type RigActorState, type RigClip } from './rig-actor';
export { createHeroActor, heroLook, heroPortrait, heroPortraitCanvas, type PortraitOptions, type PortraitSize } from './hero';

const modules = import.meta.glob<ActorModule>('./*/actors.ts', { eager: true });

/** Every registered factory, by creature id (later modules win on duplicates, reported once). */
export const ACTOR_FACTORIES: Partial<Record<CreatureId, ActorFactory>> = (() => {
  const out: Partial<Record<CreatureId, ActorFactory>> = {};
  for (const path of Object.keys(modules).sort()) {
    for (const [id, f] of Object.entries(modules[path]!.actors ?? {}) as [CreatureId, ActorFactory][]) {
      if (!(CREATURES as readonly string[]).includes(id)) throw new Error(`${path}: unknown creature id ${id}`);
      if (out[id]) console.warn(`actors: ${id} registered twice (${path} wins)`);
      out[id] = f;
    }
  }
  return out;
})();

export function hasActorArt(id: CreatureId): boolean {
  return !!ACTOR_FACTORIES[id];
}

/** The actor for a creature (a placeholder skeleton if no art is registered yet). */
export function createEnemyActor(id: CreatureId, opts?: ActorOptions): ActorSprite {
  const f = ACTOR_FACTORIES[id];
  return f ? f(opts) : placeholderActor(id, opts);
}
