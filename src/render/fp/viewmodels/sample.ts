// Sample heroes for the catalog, the tests and the legacy `renderViewModel` shim: real `Hero` objects built with
// the sim's own `createHero`, re-equipped and wounded by hand, then read through `deriveHeroAppearance`, so every
// catalog image goes down the same path as the game.

import { seedRng } from '../../../core/rng';
import type { ArmId, ItemBaseId, OilId, OriginId, ProstheticId, Rarity, RuneId } from '../../../data/ids';
import { emptyGameState } from '../../../sim/defaults';
import { createHero } from '../../../sim/stats';
import type { Hero, ItemInstance, StatusInstance } from '../../../sim/types';
import { deriveHeroAppearance, type AppearanceContext, type HeroAppearance, type LimbVisualState } from './appearance';

export interface SampleItem {
  base: ItemBaseId | string;
  rarity?: Rarity;
  relic?: string;
  affixes?: string[];
  sockets?: (RuneId | null)[];
  oil?: OilId;
  ilvl?: number;
  id?: string;
}

export function sampleItem(s: SampleItem | ItemBaseId | string): ItemInstance {
  const o: SampleItem = typeof s === 'string' ? { base: s } : s;
  const item: ItemInstance = {
    id: o.id ?? `sample:${o.base}:${o.rarity ?? 'common'}:${o.relic ?? ''}:${(o.affixes ?? []).join('+')}`,
    baseId: o.base as ItemBaseId,
    ilvl: o.ilvl ?? 1,
    rarity: o.relic ? 'relic' : (o.rarity ?? 'common'),
    affixes: (o.affixes ?? []).map((affixId) => ({ affixId, tier: 1, values: [1] })),
    stack: 1,
    rotated: false,
  };
  if (o.relic) item.relicId = o.relic;
  if (o.sockets) item.sockets = o.sockets;
  if (o.oil) item.coating = { oil: o.oil, fightsLeft: 2 };
  return item;
}

export interface SampleHero {
  origin?: OriginId;
  /** undefined = the origin's kit; null = empty hand */
  main?: SampleItem | string | null;
  off?: SampleItem | string | null;
  chest?: SampleItem | string | null;
  hands?: SampleItem | string | null;
  legs?: string | null;
  feet?: string | null;
  /** arm states: main = armR, off = armL */
  armMain?: LimbVisualState;
  armOff?: LimbVisualState;
  prosthetic?: ProstheticId;
  stress?: number;
  affliction?: Hero['mind']['affliction'];
  statuses?: StatusInstance[];
  ctx?: AppearanceContext;
}

function setArm(hero: Hero, arm: ArmId, state: LimbVisualState, prosthetic?: ProstheticId): void {
  if (state === 'intact') return;
  const severed = state === 'stump' || state === 'stump_bandaged' || state === 'prosthetic';
  hero.body.parts[arm] = { hp: 0, condition: severed ? 'severed' : 'mangled' };
  hero.body.wounds.push({ id: `w:${arm}`, type: severed ? 'severed' : 'mangled', part: arm, roomsUntreated: 0, treated: state === 'bandaged' || state === 'stump_bandaged' });
  if (state === 'prosthetic') hero.body.prosthetics[arm] = prosthetic ?? 'hook_hand';
}

const heroCache = new Map<string, HeroAppearance>();

/** A hero as the first-person layers see them. Cached by its description (appearances are immutable). */
export function sampleAppearance(o: SampleHero = {}): HeroAppearance {
  const key = JSON.stringify(o);
  const hit = heroCache.get(key);
  if (hit) return hit;
  const state = emptyGameState(11);
  const hero = createHero({ name: 'Sample', origin: o.origin ?? 'hunter' }, { rng: seedRng(11), ids: state.ids });
  const eq = hero.inventory.equipment;
  const put = (slot: 'mainHand' | 'offHand' | 'chest' | 'hands' | 'legs' | 'feet', v: SampleItem | string | null | undefined): void => {
    if (v === undefined) return;
    eq[slot] = v === null ? null : sampleItem(v);
  };
  put('mainHand', o.main);
  put('offHand', o.off);
  put('chest', o.chest);
  put('hands', o.hands);
  put('legs', o.legs);
  put('feet', o.feet);
  if (o.armMain) setArm(hero, 'armR', o.armMain, o.prosthetic);
  if (o.armOff) setArm(hero, 'armL', o.armOff, o.prosthetic);
  if (o.stress !== undefined) hero.mind.stress = o.stress;
  if (o.affliction) hero.mind.affliction = o.affliction;
  if (o.statuses) hero.statuses = o.statuses;
  const ap = deriveHeroAppearance(hero, o.ctx);
  heroCache.set(key, ap);
  return ap;
}
