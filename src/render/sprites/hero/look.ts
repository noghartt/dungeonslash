// heroLook(hero): the pure mapping from a Hero (sim state) to what the paper doll draws. No DOM, deterministic.

import { BODY_PARTS, EQUIP_SLOTS } from '../../../data/ids';
import type { Hero } from '../../../sim/types';
import type { EyeVisual, HeroLook, PartVisual } from '../types';

/** Fraction of a part's HP under which it reads as hurt (without knowing max HP, conditions decide). */
export function heroLook(hero: Hero, opts: { bloodied?: number } = {}): HeroLook {
  const equipment: HeroLook['equipment'] = {};
  for (const slot of EQUIP_SLOTS) {
    const item = hero.inventory.equipment[slot];
    if (item) equipment[slot] = { baseId: item.baseId, rarity: item.rarity, ...(item.relicId ? { relicId: item.relicId } : {}) };
  }
  const belt = hero.inventory.equipment.belt;
  const beltLantern = !!belt?.contents?.items.some((p) => p.item.baseId === 'lantern');
  const parts = {} as Record<(typeof BODY_PARTS)[number], PartVisual>;
  for (const p of BODY_PARTS) {
    const part = hero.body.parts[p];
    parts[p] = part.condition === 'severed' ? 'severed' : part.condition === 'mangled' ? 'mangled' : part.hp <= 0 ? 'mangled' : 'ok';
  }
  const pro = hero.body.prosthetics;
  const eye = (id: 'eyeL' | 'eyeR'): EyeVisual => {
    const fitted = pro[id];
    if (fitted === 'glass_eye') return 'glass';
    if (fitted === 'eldritch_eye') return 'eldritch';
    const s = hero.body.eyes[id];
    return s === 'lost' ? 'lost' : s === 'injured' ? 'injured' : 'intact';
  };
  // a prosthetic replaces a severed limb: the limb is drawn again (as the prosthetic)
  for (const sock of ['armL', 'armR', 'legL', 'legR'] as const) if (pro[sock] && parts[sock] === 'severed') parts[sock] = 'ok';
  return {
    origin: hero.origin,
    equipment,
    beltLantern,
    parts,
    prosthetics: { ...pro },
    eyes: { eyeL: eye('eyeL'), eyeR: eye('eyeR') },
    condition: {
      bloodied: opts.bloodied ?? 0,
      deathsDoor: hero.body.deathsDoor,
      mind: hero.mind.affliction ? 'afflicted' : hero.mind.virtue ? 'virtuous' : 'steady',
    },
  };
}
