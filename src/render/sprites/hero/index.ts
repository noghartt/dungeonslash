// The hero paper doll (owner: art-kit). `heroLook(hero)` maps sim state to a HeroLook (pure); `createHeroActor(look)`
// builds the ActorSprite: every equipment base drawn, prostheses, eyes, Death's Door posture, blood soak, mind aura,
// the whole animation set per loadout (two-handed grips, shield, firearm, catalyst, drinking, fleeing, dragged away).
// `heroPortrait(look, { size })` draws the matching 32/48/64 px bust for the HUD, village and character sheet.

import { heroActor } from './actor';
import type { ActorOptions, ActorSprite, HeroLook } from '../types';

export { heroLook } from './look';
export { clearHeroPortraits, heroPortrait, heroPortraitCanvas, type PortraitOptions, type PortraitSize } from './portrait';
export { HERO_ACTOR_SIZE, heroDef } from './actor';
export { ORIGIN_KITS, lookOf } from './kits';
export { WEAPONS, OFFHANDS, weaponVisual, offVisual } from './weapons';
export { CHEST_LOOKS, LEG_LOOKS, FOOT_LOOKS, HAND_LOOKS } from './armor';

export function createHeroActor(look: HeroLook, opts?: ActorOptions): ActorSprite {
  return heroActor(look, opts);
}
