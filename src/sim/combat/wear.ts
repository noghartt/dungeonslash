/**
 * Item durability in a fight (post-MVP, ADR 0031; rules: docs/systems/items.md "Durability"). The hero's gear wears
 * by fixed amounts, never rolled, so wear draws no random numbers and a fight with fresh gear plays out exactly
 * as before:
 *
 *  - every skill used from a held item (a swing, a shot, a bash, a brace) wears that item by `WEAR.use`;
 *  - every blow that lands on a part wears each armour piece (or shield) covering that part by `WEAR.hit`;
 *  - a held shield wears by `WEAR.block` when a raised guard soaks a blow;
 *  - `wearGear` effects (rust, acid, crushing blows) add their own amount.
 *
 * Crossing a threshold (worn below 25 %, broken at 0) emits `itemWorn` and a log line and recomputes the hero:
 * a broken piece's stats and armour are gone at once and a broken weapon's skills with it (the body attacks of
 * ADR 0024 take over).
 */
import { WEAR } from '../../data/items';
import type { BodyPartId, EquipSlot } from '../../data/ids';
import type { Combatant, CombatantPart, CombatEventOf, ItemInstance } from '../types';
import { refreshHero } from './create';
import { emit, isHero } from './fight';
import type { Fight } from './fight';
import { itemBase, itemLogName, wearItem } from './peers';
import { say } from './prose';

const ARMOUR_SLOTS: readonly EquipSlot[] = ['head', 'chest', 'hands', 'legs', 'feet', 'offHand'];
const BLADES: ReadonlySet<string> = new Set(['sword', 'greatsword', 'axe', 'dagger', 'scythe', 'cleaver', 'spear']);

const WORN_PROSE = {
  weapon: ['Your {name} is notched and dull now.', 'The edge of your {name} is going.', 'Your {name} rattles in your grip.'],
  firearm: ['Your {name} fouls; the lock catches.', 'Powder grime chokes your {name}.'],
  armour: ['Your {name} is dented and torn.', 'Your {name} hangs loose, more holes than iron.'],
} as const;
const BROKEN_PROSE = {
  blade: ['Your {name}\'s edge splinters.', 'Your {name} snaps a hand\'s breadth above the hilt.'],
  blunt: ['The haft of your {name} cracks through.', 'Your {name} breaks apart in your hands.'],
  firearm: ['The barrel of your {name} splits. It will not fire again.'],
  shield: ['Your {name} splits down the middle.'],
  armour: ['The straps of your {name} part; it hangs off you, useless.', 'Your {name} gives way and protects nothing now.'],
} as const;

function slotOf(f: Fight, item: ItemInstance): EquipSlot | undefined {
  const eq = f.hero.inventory.equipment;
  for (const slot of Object.keys(eq) as EquipSlot[]) if (eq[slot]?.id === item.id) return slot;
  return undefined;
}

function proseFor(item: ItemInstance, broken: boolean): readonly string[] {
  const base = itemBase(item);
  const w = base.weapon;
  if (broken) {
    if (w?.type === 'shield') return BROKEN_PROSE.shield;
    if (w?.type === 'firearm') return BROKEN_PROSE.firearm;
    if (w) return BLADES.has(w.type) ? BROKEN_PROSE.blade : BROKEN_PROSE.blunt;
    return BROKEN_PROSE.armour;
  }
  if (w?.type === 'firearm') return WORN_PROSE.firearm;
  if (w && w.type !== 'shield') return WORN_PROSE.weapon;
  return WORN_PROSE.armour;
}

/** Wear one equipped item of the hero; reports and applies a crossed threshold. */
export function wearHeroItem(f: Fight, item: ItemInstance | null | undefined, points: number): void {
  if (!item || points <= 0) return;
  const change = wearItem(item, points);
  if (!change || change.state === change.previous || change.state === 'whole') return;
  const slot = slotOf(f, item);
  if (!slot) return;
  const hero = f.state.combatants[0] as Combatant;
  const ev: CombatEventOf<'itemWorn'> = { type: 'itemWorn', actor: hero.id, itemId: item.id, baseId: item.baseId, slot, durability: change.after, max: change.max, condition: change.state };
  emit(f, ev);
  say(f, change.state === 'broken' ? 'wound' : 'info', proseFor(item, change.state === 'broken'), { name: itemLogName(item) });
  if (hero.alive) refreshHero(f);
}

/** A skill used from a held item wears that item (firearms: per shot). */
export function wearFromUse(f: Fight, itemId: string | undefined): void {
  if (!itemId) return;
  const eq = f.hero.inventory.equipment;
  const item = eq.mainHand?.id === itemId ? eq.mainHand : eq.offHand?.id === itemId ? eq.offHand : null;
  wearHeroItem(f, item, WEAR.use);
}

/** Armour pieces (and a shield) covering a part of the hero. */
function coveringItems(f: Fight, part: BodyPartId | string): ItemInstance[] {
  const eq = f.hero.inventory.equipment;
  const out: ItemInstance[] = [];
  for (const slot of ARMOUR_SLOTS) {
    const item = eq[slot];
    if (!item) continue;
    const covers = itemBase(item).armor?.covers;
    if (covers && (covers[part as BodyPartId] ?? 0) > 0) out.push(item);
  }
  return out;
}

/** A blow landed on the hero: the armour on that part takes it (`WEAR.hit` + any extra). */
export function wearFromHit(f: Fight, target: Combatant, part: CombatantPart, extra = 0): void {
  if (!isHero(target)) return;
  for (const item of coveringItems(f, part.id)) wearHeroItem(f, item, WEAR.hit + extra);
}

/** A raised guard soaked a blow: the shield in the off hand takes it. */
export function wearFromBlock(f: Fight, target: Combatant): void {
  if (!isHero(target)) return;
  const off = f.hero.inventory.equipment.offHand;
  if (off && itemBase(off).weapon?.type === 'shield') wearHeroItem(f, off, WEAR.block);
}

/** `wearGear` effects on the hero: rust, acid, crushing (extra wear on top of the blow's own). */
export function wearGearEffect(f: Fight, receiver: Combatant, part: CombatantPart | undefined, amount: number, what: 'armor' | 'weapon' | 'all' = 'armor'): void {
  if (!isHero(receiver) || amount <= 0) return;
  if (what !== 'weapon') for (const item of coveringItems(f, part?.id ?? 'torso')) wearHeroItem(f, item, amount);
  if (what !== 'armor') {
    const eq = f.hero.inventory.equipment;
    wearHeroItem(f, eq.mainHand, amount);
    if (eq.offHand && itemBase(eq.offHand).weapon?.type !== 'shield') wearHeroItem(f, eq.offHand, amount);
  }
}
