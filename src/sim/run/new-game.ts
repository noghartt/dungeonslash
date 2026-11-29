/** A new save and the Gate's loadout check. */
import { hashSeed, seedRng } from '../../core/rng';
import type { GameState, NewGameOptions } from '../types';
import { emptyGameState } from '../defaults';
import { createHero, computeStats } from '../stats';
import { carriedItems, countItems, heroGrids } from '../inventory';
import { baseOf } from '../items';
import { createVillage } from '../village';
import { partyMembers, unpaidAtDeparture, wagesDue } from '../party';

export function newGame(opts: NewGameOptions = {}): GameState {
  const seed = (opts.seed ?? 1) >>> 0;
  const state = emptyGameState(seed);
  const ctx = { rng: seedRng(hashSeed(seed, 'new-game')), ids: state.ids };
  state.hero = createHero({ name: opts.name ?? 'Nameless', origin: opts.origin ?? 'templar' }, ctx);
  state.village = createVillage({ rng: seedRng(hashSeed(seed, 'village', 0)), ids: state.ids });
  // post-MVP permadeath (ADR 0028): only a permadeath hunt carries the field, standard saves stay as they were
  if (opts.mode === 'permadeath') {
    state.mode = 'permadeath';
    if (opts.huntId) state.huntId = opts.huntId;
  }
  return state;
}

export interface LoadoutWarning {
  id: string;
  text: string;
  severe: boolean;
}

/** Things worth warning about at the Gate. Severe ones are likely to get the hero killed. */
export function loadoutWarnings(state: GameState): LoadoutWarning[] {
  const hero = state.hero;
  if (!hero) return [];
  const out: LoadoutWarning[] = [];
  const eq = hero.inventory.equipment;
  const stats = computeStats(hero);
  const items = carriedItems(hero);
  const rations = countItems(hero, 'ration');
  const torches = countItems(hero, 'torch_bundle');
  if (!eq.mainHand) out.push({ id: 'no_weapon', text: 'You carry no weapon. Fists are a poor argument with the dead.', severe: true });
  if (rations === 0) out.push({ id: 'no_rations', text: 'No rations: you will starve, and you cannot rest.', severe: true });
  else if (rations < 2) out.push({ id: 'few_rations', text: 'Only one ration. Hunger comes every 5–7 rooms.', severe: false });
  // The light meter is the expedition's own torch: it starts lit (100) and burns down; torch bundles refuel it and a
  // held torch / lantern only adds to it. So a missing supply is worth a warning, never a severe one.
  if (torches === 0 && (stats.stats.lightBonus ?? 0) <= 0) out.push({ id: 'no_light', text: 'No torch bundles and no lantern: once your torch burns down the dark will close in.', severe: false });
  else if (torches === 0) out.push({ id: 'no_torches', text: 'No torch bundles to refuel your light.', severe: false });
  const belt = heroGrids(hero).belt;
  if (!belt) out.push({ id: 'no_belt', text: 'No belt: nothing is usable in combat.', severe: true });
  else if (belt.items.length === 0) out.push({ id: 'empty_belt', text: 'Your belt is empty: only belt items can be used in a fight.', severe: false });
  const meds = items.filter((i) => baseOf(i).consumable?.effects.some((e) => e.kind === 'heal' || e.kind === 'treatWound' || e.kind === 'cleanse'));
  if (meds.length === 0) out.push({ id: 'no_meds', text: 'No bandages or vials.', severe: false });
  // #1059: nothing mends a mangled limb in the dark but a field surgery kit — say so before the gate
  if (countItems(hero, 'field_surgery_kit') === 0) out.push({ id: 'no_surgery_kit', text: 'No field surgery kit: a ruined limb will stay ruined until the Surgeon.', severe: false });
  if (!heroGrids(hero).backpack) out.push({ id: 'no_backpack', text: 'No backpack: there will be no room for loot.', severe: false });
  if (hero.skillPoints > 0) out.push({ id: 'unspent_points', text: `${hero.skillPoints} unspent skill point${hero.skillPoints === 1 ? '' : 's'}.`, severe: false });
  if (hero.inventory.scrolls.some((s) => s === null) && items.some((i) => i.baseId.startsWith('scroll_') || i.baseId.startsWith('tome_'))) out.push({ id: 'unprepared_scrolls', text: 'You carry scrolls but have empty scroll slots.', severe: false });
  const hp = Object.values(hero.body.parts).reduce((s, p) => s + p.hp, 0);
  if (hero.body.wounds.length > 0) out.push({ id: 'wounded', text: `You carry ${hero.body.wounds.length} untreated wound${hero.body.wounds.length === 1 ? '' : 's'}. The Surgeon can help.`, severe: hero.body.wounds.some((w) => w.type === 'mangled' || w.type === 'sepsis') });
  if (hp < stats.stats.maxHp * 0.6) out.push({ id: 'low_hp', text: 'You are badly hurt.', severe: true });
  if (hero.mind.affliction) out.push({ id: 'afflicted', text: `You are ${hero.mind.affliction}. The Chapel can help.`, severe: true });
  else if (hero.mind.stress >= 60) out.push({ id: 'stressed', text: 'Your mind is fraying (stress ' + hero.mind.stress + ').', severe: hero.mind.stress >= 90 });
  // post-MVP hirelings (ADR 0030): the company is paid at the Gate and eats when the hero eats
  const company = partyMembers(state);
  if (company.length > 0) {
    const unpaid = unpaidAtDeparture(state);
    if (unpaid.length > 0) {
      out.push({ id: 'company_unpaid', text: `Wages are ${wagesDue(state)} gold and you have ${state.village.gold}: ${unpaid.map((m) => m.name).join(' and ')} will not march unpaid and ${unpaid.length === 1 ? 'leaves' : 'leave'} your company.`, severe: true });
    }
    const mouths = company.length + 1;
    if (rations > 0 && rations < mouths) out.push({ id: 'company_rations', text: `${mouths} mouths and ${rations} ration${rations === 1 ? '' : 's'}: at the first meal someone goes hungry.`, severe: false });
  }
  return out;
}
