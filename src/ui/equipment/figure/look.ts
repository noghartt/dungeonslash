/**
 * What the equipment doll's figure must show, derived purely from the hero (no DOM): origin, every worn piece
 * (base, rarity, relic), each limb's state and prosthetic, the eyes, which hands still hold their item, the lantern
 * hung on the belt. Its JSON is the figure's cache key.
 */
import type { EquipSlot, ItemBaseId, OriginId, ProstheticId, Rarity } from '../../../data/ids';
import { EQUIP_SLOTS } from '../../../data/ids';
import { partMaxHp } from '../../../sim/body';
import { baseOf, beltLantern } from '../../../sim/items';
import { mainGrip, oneArmFor } from '../../../sim/combat';
import { effectiveEquipment } from '../../../sim/stats';
import type { Hero, ItemInstance } from '../../../sim/types';

export interface GearLook {
  base: ItemBaseId;
  rarity: Rarity;
  relicId?: string;
}

export type LimbState = 'ok' | 'hurt' | 'mangled' | 'severed';
export interface LimbLook {
  state: LimbState;
  prosthetic?: ProstheticId;
}
export type EyeLook = 'intact' | 'injured' | 'lost' | 'glass' | 'eldritch';

export interface FigureLook {
  origin: OriginId;
  gear: Partial<Record<EquipSlot, GearLook>>;
  /** R = the hero's right (viewer's left, main hand), L = the hero's left (off hand). */
  arms: { R: LimbLook; L: LimbLook };
  legs: { R: LimbLook; L: LimbLook };
  head: 'ok' | 'hurt';
  torso: 'ok' | 'hurt';
  eyes: { R: EyeLook; L: EyeLook };
  /** The held item is in use (false: it lies against the wall). */
  mainHeld: boolean;
  /** ADR 0024: the hand that holds the main-hand weapon (L: taken up by the off hand, or swung one-armed in it). */
  mainSide: 'R' | 'L';
  offHeld: boolean;
  twoHanded: boolean;
  beltLantern?: GearLook;
  deathsDoor: boolean;
}

function gear(item: ItemInstance): GearLook {
  return { base: item.baseId, rarity: item.rarity, ...(item.relicId ? { relicId: item.relicId } : {}) };
}

function limb(hero: Hero, part: 'armL' | 'armR' | 'legL' | 'legR', maxHp: number): LimbLook {
  const p = hero.body.parts[part];
  const prosthetic = hero.body.prosthetics[part];
  const max = partMaxHp(maxHp, part);
  const state: LimbState = p.condition === 'severed' ? 'severed' : p.condition === 'mangled' ? 'mangled' : max > 0 && p.hp < max * 0.66 ? 'hurt' : 'ok';
  return prosthetic && state === 'severed' ? { state, prosthetic } : { state };
}

function eye(hero: Hero, e: 'eyeL' | 'eyeR'): EyeLook {
  const p = hero.body.prosthetics[e];
  if (hero.body.eyes[e] === 'lost' && p) return p === 'eldritch_eye' ? 'eldritch' : 'glass';
  return hero.body.eyes[e];
}

export function figureLook(hero: Hero, maxHp: number): FigureLook {
  const eq = hero.inventory.equipment;
  const g: Partial<Record<EquipSlot, GearLook>> = {};
  for (const s of EQUIP_SLOTS) {
    const it = eq[s];
    if (it) g[s] = gear(it);
  }
  const used = effectiveEquipment(hero);
  const grip = used.mainHand ? 'main' : mainGrip(hero);
  const lantern = beltLantern(eq);
  const part = (p: 'head' | 'torso'): 'ok' | 'hurt' => {
    const max = partMaxHp(maxHp, p);
    return max > 0 && hero.body.parts[p].hp < max * 0.66 ? 'hurt' : 'ok';
  };
  return {
    origin: hero.origin,
    gear: g,
    arms: { R: limb(hero, 'armR', maxHp), L: limb(hero, 'armL', maxHp) },
    legs: { R: limb(hero, 'legR', maxHp), L: limb(hero, 'legL', maxHp) },
    head: part('head'),
    torso: part('torso'),
    eyes: { R: eye(hero, 'eyeR'), L: eye(hero, 'eyeL') },
    mainHeld: !!eq.mainHand && (!!used.mainHand || grip === 'off' || grip === 'oneArm'),
    mainSide: grip === 'off' || (grip === 'oneArm' && oneArmFor(hero) === 'armL') ? 'L' : 'R',
    offHeld: !!eq.offHand && !!used.offHand,
    twoHanded: !!eq.mainHand && baseOf(eq.mainHand).weapon?.hands === 2,
    ...(lantern ? { beltLantern: gear(lantern) } : {}),
    deathsDoor: hero.body.deathsDoor,
  };
}

export function figureKey(look: FigureLook): string {
  return JSON.stringify(look);
}
