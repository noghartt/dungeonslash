/**
 * The prepared scrolls as the battle HUD shows them: per SLOT, because two copies of a spell in two slots are two
 * different things (one may be sealed, GDD §6: a slot with an index at or beyond the `scrollSlots` stat keeps its
 * scroll but cannot be cast). Pure: asks the sim what can be cast, adds what is being shown (charges spent on
 * screen, cooldowns of the presented fight).
 */
import type { SpellForm, SpellId } from '../../data/ids';
import { findItemBase } from '../../data/items';
import { getSpell } from '../../data/spells';
import type { Snapshot, ViewCombatant } from '../../render/scenes/battle';
import { checkSpellRequirements } from '../../sim/combat';
import type { CombatState, Hero, ItemInstance, RequirementCheck, SpellDef } from '../../sim/types';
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

/** How many scroll slots the hero's mind holds right now, as the fight computes it (wounds taken in it included). */
export function openScrollSlots(snap: Snapshot): number {
  const me = snap.combat.combatants.find((c) => c.kind === 'hero');
  const layers = snap.combat.tally?.heroLayers?.scrollSlots;
  const stat = layers ? layers[0] * (1 + layers[1] / 100) * layers[2] : (me?.stats.scrollSlots ?? snap.hero.inventory.scrolls.length);
  return Math.max(0, Math.floor(stat + 1e-9));
}

/**
 * sim/combat's answer for the scroll in one slot. Its optional 5th argument (the slot: "is THIS copy castable")
 * arrives with the sealed-slot rule; a sim without it ignores the argument and the seal test here decides alone.
 */
function requirementsOf(snap: Snapshot, spellId: SpellId, form: SpellForm, slot: number): RequirementCheck {
  const ask = checkSpellRequirements as (hero: Hero, spellId: SpellId, form: SpellForm, state?: CombatState, slot?: number) => RequirementCheck;
  return ask(snap.hero, spellId, form, snap.combat, slot);
}

export function scrollSlots(snap: Snapshot, hero: Pick<ViewCombatant, 'cooldowns' | 'essence'>, spent: Readonly<Record<string, number>> = {}): ScrollSlot[] {
  const open = openScrollSlots(snap);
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
    const block = sealed ? sealedReason(open) : spellBlock({ failed: check.failed, charges, cooldown, essence: Math.round(hero.essence), cost: essence });
    return { index, item, spell, form: props.form, sealed, charges, cooldown, essence, blood: cost?.hp ?? 0, block };
  });
}
