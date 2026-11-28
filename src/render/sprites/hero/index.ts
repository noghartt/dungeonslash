// The hero paper doll (owner: art-kit). `heroLook(hero)` maps sim state to a HeroLook; `createHeroActor(look)`
// builds the ActorSprite. This first version is the style-frame Hunter for every look; the full doll (every
// equipment base, prostheses, eyes, Death's Door, blood) replaces it behind the same signatures.

import { referenceHeroActor } from '../reference';
import type { ActorOptions, ActorSprite, HeroLook } from '../types';

export { heroLook } from './look';

export function createHeroActor(look: HeroLook, opts?: ActorOptions): ActorSprite {
  const actor = referenceHeroActor(opts);
  actor.setParts(look.parts);
  actor.setCondition(look.condition);
  return actor;
}
