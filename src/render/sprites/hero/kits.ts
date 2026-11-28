// Reference looks: the four origin starter kits (GDD §3.2) and helpers to build looks for the gallery and tests.

import type { ItemBaseId, OriginId, Rarity } from '../../../data/ids';
import type { HeroLook } from '../types';

type Slots = HeroLook['equipment'];
const item = (baseId: ItemBaseId, rarity: Rarity = 'common') => ({ baseId, rarity });

export const ORIGIN_KITS: Record<OriginId, Slots> = {
  templar: { mainHand: item('longsword'), offHand: item('kite_shield'), chest: item('chainmail'), head: item('iron_sallet'), legs: item('cloth_trousers'), feet: item('worn_boots'), hands: item('leather_gloves') },
  hunter: { mainHand: item('serrated_cleaver'), offHand: item('flintlock_pistol'), chest: item('hunter_coat'), legs: item('cloth_trousers'), feet: item('hunter_boots'), hands: item('leather_gloves') },
  occultist: { mainHand: item('ritual_dagger'), offHand: item('grimoire_catalyst'), chest: item('occult_vestments'), legs: item('cloth_trousers'), feet: item('worn_boots') },
  gravedigger: { mainHand: item('gravedigger_shovel'), chest: item('leather_jerkin'), legs: item('cloth_trousers'), feet: item('worn_boots'), hands: item('leather_gloves'), backpack: item('gravedigger_pack') },
};

/** A healthy look with the given equipment. */
export function lookOf(origin: OriginId, equipment: Slots = ORIGIN_KITS[origin], extra: Partial<HeroLook> = {}): HeroLook {
  return {
    origin,
    equipment: { ...equipment },
    beltLantern: origin === 'gravedigger',
    parts: { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' },
    prosthetics: {},
    eyes: { eyeL: 'intact', eyeR: 'intact' },
    condition: { bloodied: 0, deathsDoor: false, mind: 'steady' },
    ...extra,
  };
}
