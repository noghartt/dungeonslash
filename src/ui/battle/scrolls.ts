/**
 * The prepared scrolls as the battle HUD shows them: per SLOT, because two copies of a spell in two slots are two
 * different things (one may be sealed, GDD §6: a slot with an index at or beyond the `scrollSlots` stat keeps its
 * scroll but cannot be cast). Pure: asks the sim what can be cast, adds what is being shown (charges spent on
 * screen, cooldowns of the presented fight).
 */
import type { SpellForm, SpellId } from '../../data/ids';
import { findItemBase } from '../../data/items';
import { SPELL_DEFS, getSpell } from '../../data/spells';
import type { Snapshot, ViewCombatant } from '../../render/scenes/battle';
import * as simCombat from '../../sim/combat';
import { checkSpellRequirements } from '../../sim/combat';
import type { CombatState, Hero, ItemInstance, RequirementCheck, SpellDef } from '../../sim/types';
import { sealInfo } from '../inventory/equipment';
import { sealedReason, spellBlock } from './text';

export interface ScrollSlot {
  index: number;
  /** null: an empty slot */
  item: ItemInstance | null;
  spell: SpellDef | null;
  form: SpellForm | null;
  /** beyond what the hero's mind holds now */
  sealed: boolean;
  /** casts left (scrolls); null for tomes and empty slots */
  charges: number | null;
  /** own turns until a tome can be read again */
  cooldown: number;
  essence: number;
  blood: number;
  /** why it cannot be cast now; '' = it can */
  block: string;
}

/**
 * sim/combat's answer for the scroll in one slot. Its optional 5th argument (the slot: "is THIS copy castable")
 * arrives with the sealed-slot rule (contract-5); a sim without it ignores the argument.
 */
function requirementsOf(snap: Snapshot, spellId: SpellId, form: SpellForm, slot: number): RequirementCheck {
  const ask = checkSpellRequirements as (hero: Hero, spellId: SpellId, form: SpellForm, state?: CombatState, slot?: number) => RequirementCheck;
  return ask(snap.hero, spellId, form, snap.combat, slot);
}

/** A spell that asks nothing of the attributes: with it, an `attribute` failure for a slot can only be the seal. */
const PROBE: SpellDef | undefined = SPELL_DEFS.find((d) => !d.requirements.attributes || Object.keys(d.requirements.attributes).length === 0);

/**
 * How many scroll slots the hero's mind holds right now, AS THE FIGHT COUNTS THEM (its effective `scrollSlots`:
 * the build, wounds taken in the fight, buffs and curses in force).
 *
 * The sim is asked: directly where it exports the count; else slot by slot (the first slot index for which
 * sim/combat reports the seal is the count). A sim that does not answer per slot yet (the sealed-slot rule not landed) reports no seal anywhere; the count is then
 * folded here from what the fight state holds — its stat layers plus the unconditional modifiers of the buffs in
 * force — which is the same number in every case but a conditional modifier on scroll slots.
 */
export function openScrollSlots(snap: Snapshot): number {
  const prepared = snap.hero.inventory.scrolls.length;
  // the direct question, in sims that export it (`scrollSlotsNow(hero, state?)`, sim-combat's balance pass 2)
  const direct = (simCombat as { scrollSlotsNow?: (hero: Hero, state?: CombatState) => number }).scrollSlotsNow;
  if (typeof direct === 'function') return Math.max(0, Math.floor(direct(snap.hero, snap.combat)));
  if (PROBE) {
    const sealedAt = (slot: number): boolean => requirementsOf(snap, PROBE.id, 'scroll', slot).failed.includes('attribute');
    // a slot no hero has is sealed for any sim that judges slots at all
    if (sealedAt(1_000_000)) {
      for (let slot = 0; slot <= prepared; slot++) if (sealedAt(slot)) return slot;
      return prepared + 1;
    }
  }
  const me = snap.combat.combatants.find((c) => c.kind === 'hero');
  const layers = snap.combat.tally?.heroLayers?.scrollSlots;
  let flat = layers ? layers[0] : (me?.stats.scrollSlots ?? prepared);
  let increased = layers ? layers[1] : 0;
  let more = layers ? layers[2] : 1;
  for (const buff of me?.buffs ?? []) {
    for (const m of buff.bonus.modifiers ?? []) {
      if (m.target !== 'scrollSlots' || m.when) continue;
      if (m.kind === 'flat') flat += m.value;
      else if (m.kind === 'increased') increased += m.value;
      else more *= 1 + m.value / 100;
    }
  }
  return Math.max(0, Math.floor(flat * (1 + increased / 100) * Math.max(0, more) + 1e-9));
}

/**
 * Why slots beyond `open` are sealed, naming what dulls the mind where the hero's own state shows it (a
 * concussion, sepsis, a curse: the inventory screen's wording). When the fight counts fewer slots than the
 * hero's standing stats explain, the cause is something in force in this fight.
 */
export function sealReason(snap: Snapshot, open: number): string {
  const standing = sealInfo(snap.hero, { light: snap.combat.light, ...(snap.combat.context.buffs ? { buffs: snap.combat.context.buffs } : {}) });
  if (standing.slots === open && /\(.*\)/.test(standing.reason)) return standing.reason;
  const me = snap.combat.combatants.find((c) => c.kind === 'hero');
  const curses = (me?.buffs ?? []).filter((b) => (b.bonus.modifiers ?? []).some((m) => m.target === 'scrollSlots' && m.value < 0)).map((b) => b.name);
  return sealedReason(open, curses);
}

export function scrollSlots(snap: Snapshot, hero: Pick<ViewCombatant, 'cooldowns' | 'essence'>, spent: Readonly<Record<string, number>> = {}): ScrollSlot[] {
  const open = openScrollSlots(snap);
  const reason = open < snap.hero.inventory.scrolls.length ? sealReason(snap, open) : '';
  return snap.hero.inventory.scrolls.map((item, index) => {
    const sealed = index >= open;
    const props = item ? findItemBase(item.baseId)?.spell : undefined;
    if (!item || !props) return { index, item: null, spell: null, form: null, sealed, charges: null, cooldown: 0, essence: 0, blood: 0, block: '' };
    const spell = getSpell(props.spellId);
    const tome = props.form === 'tome';
    const cost = tome ? spell.tomeCost : spell.scrollCost;
    const charges = tome ? null : (spent[item.id] ?? item.charges ?? spell.scrollCharges);
    const cooldown = hero.cooldowns[spell.id] ?? 0;
    const essence = cost?.essence ?? 0;
    const check = requirementsOf(snap, spell.id, props.form, index);
    const block = sealed ? reason : spellBlock({ failed: check.failed, charges, cooldown, essence: Math.round(hero.essence), cost: essence });
    return { index, item, spell, form: props.form, sealed, charges, cooldown, essence, blood: cost?.hp ?? 0, block };
  });
}
