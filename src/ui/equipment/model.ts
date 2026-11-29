/**
 * Pure view model of the Equipment tab (no DOM): what each doll slot shows and why a held item cannot be used,
 * the hero's body as it bears on the gear, the weapon enchants (oils, runes), the light source, boons and curses,
 * and an aggregated stat summary. Every rule comes from the sim (`usableHands`, `effectiveEquipment`,
 * `computeStats`, `beltLantern`, `equipmentSynergies`); this only arranges the answers and words them.
 */
import { BODY_PARTS, EQUIP_SLOTS } from '../../data/ids';
import type { BodyPartId, EquipSlot, ProstheticSocket, Rarity, StatKey } from '../../data/ids';
import { getItemBase } from '../../data/items';
import { getProstheticEffect } from '../../data/body';
import { PART_LABELS, partMaxHp, usableHands } from '../../sim/body';
import { baseOf, beltLantern, equipmentSynergies, itemName } from '../../sim/items';
import { STAT_LABELS, computeStats, effectiveEquipment, formatBonus, unmetRequirements } from '../../sim/stats';
import { OFF_HAND_GRIP, ONE_ARM_GRIP, mainGrip, oneArmFor } from '../../sim/combat';
import { getSet } from '../../data/sets';
import type { Body, CombatState, ComputedStats, Hero, ItemInstance, ModSourceKind, RunState, StatContext } from '../../sim/types';

// --- the doll ---------------------------------------------------------------------------------------------------

/** Slot boxes of the doll (view px inside the 220-wide doll panel): x, y, w, h. */
export const DOLL_BOXES: Record<EquipSlot, readonly [number, number, number, number]> = {
  head: [4, 4, 48, 44],
  chest: [4, 52, 48, 54],
  mainHand: [4, 110, 48, 82],
  hands: [4, 196, 48, 40],
  neck: [168, 4, 22, 22],
  medallion: [194, 4, 22, 22],
  ring1: [168, 30, 22, 22],
  ring2: [194, 30, 22, 22],
  belt: [168, 56, 48, 50],
  offHand: [168, 110, 48, 82],
  legs: [168, 196, 48, 40],
  backpack: [4, 240, 48, 44],
  feet: [86, 240, 48, 44],
  pouch: [168, 240, 48, 44],
};
export const DOLL_PANEL_W = 220;
export const DOLL_PANEL_H = 312;
/** The niche with the hero, between the two columns (108×232, see figure/hero.ts); the plaque sits on its plinth. */
export const DOLL_FIGURE = { x: 56, y: 2, w: 108, h: 232, plaqueY: 218 } as const;

export const SLOT_NAMES: Record<EquipSlot, string> = {
  head: 'Head',
  chest: 'Chest',
  hands: 'Hands',
  legs: 'Legs',
  feet: 'Feet',
  neck: 'Neck',
  medallion: 'Medallion',
  ring1: 'Ring',
  ring2: 'Ring',
  mainHand: 'Main hand',
  offHand: 'Off hand',
  belt: 'Belt',
  backpack: 'Backpack',
  pouch: 'Pouch',
};

/** The arm that holds each hand slot (contract: mainHand = armR, offHand = armL). */
const HAND_ARM = { mainHand: 'armR', offHand: 'armL' } as const;

/** Body parts a slot dresses (for greying a slot whose limbs are gone). */
const SLOT_PARTS: Partial<Record<EquipSlot, readonly BodyPartId[]>> = {
  hands: ['armL', 'armR'],
  legs: ['legL', 'legR'],
  feet: ['legL', 'legR'],
};

/**
 * full: worn and working · empty · blocked: the off hand under a two-hander · unusable: held by a hand that
 * cannot use it (its bonuses do not apply) · makeshift: the main-hand weapon is still swung in a fight with a
 * makeshift grip (ADR 0024: taken up by the free off hand, or a two-hander one-armed) at a penalty, but its
 * bonuses do not apply · lost: the limbs the slot dresses are all gone.
 */
export type SlotState = 'full' | 'empty' | 'blocked' | 'unusable' | 'makeshift' | 'lost';

export interface SlotView {
  slot: EquipSlot;
  item: ItemInstance | null;
  state: SlotState;
  /** Why it is greyed / crossed (unusable, blocked, lost), or a body note on a working slot. */
  reason?: string;
  /** Attribute minimums the hero no longer meets (worn before a stat fell). */
  unmet: string[];
  /** The frame to draw: the item's rarity, `unique` for relics. */
  frame: Rarity | 'none';
}

function armProblem(body: Body, arm: 'armL' | 'armR'): string | null {
  const part = body.parts[arm];
  const name = PART_LABELS[arm];
  if (part.condition === 'mangled') return `The ${name} is mangled`;
  if (part.condition === 'severed') {
    const p = body.prosthetics[arm];
    if (!p) return `The ${name} is severed`;
    const fx = getProstheticEffect(p);
    if (!fx.grip) return `The ${fx.name} on the ${name} cannot grip`;
  }
  return null;
}

function oneHandedProsthetic(body: Body, arm: 'armL' | 'armR'): string | null {
  const p = body.parts[arm].condition === 'severed' ? body.prosthetics[arm] : undefined;
  if (!p) return null;
  const fx = getProstheticEffect(p);
  return fx.grip === 'oneHanded' ? `the ${fx.name} on the ${PART_LABELS[arm]} holds one-handed items only` : null;
}

function capital(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);

/**
 * ADR 0024: how a main-hand weapon its own arm cannot hold is still swung in a fight (sim/combat `mainGrip`), or
 * null. Its passive bonuses stay out (`effectiveEquipment`); only its attacks work, at the grip's penalty.
 */
export function makeshiftGrip(hero: Hero): string | null {
  const item = hero.inventory.equipment.mainHand;
  if (!item || effectiveEquipment(hero).mainHand) return null;
  const grip = mainGrip(hero);
  if (grip === 'off') {
    return `Taken up by the off hand: the ${itemName(item)} still strikes in a fight (${signed(OFF_HAND_GRIP.accuracy)} accuracy, ×${OFF_HAND_GRIP.damageMult} damage, no stances); its bonuses do not count.`;
  }
  if (grip === 'oneArm') {
    const arm = oneArmFor(hero) === 'armL' ? 'left' : 'right';
    return `Swung one-armed (${arm}): ${signed(ONE_ARM_GRIP.accuracy)} accuracy, ×${ONE_ARM_GRIP.damageMult} damage, no stances; its bonuses do not count.`;
  }
  return null;
}

/** Why the main-hand / off-hand item cannot be used (null when it can). Mirrors sim/stats `effectiveEquipment`. */
export function handReason(hero: Hero, slot: 'mainHand' | 'offHand'): string | null {
  const eq = hero.inventory.equipment;
  const item = eq[slot];
  if (!item) return null;
  const used = effectiveEquipment(hero)[slot];
  if (used) return null;
  const body = hero.body;
  const twoHanded = baseOf(item).weapon?.hands === 2;
  const own = armProblem(body, HAND_ARM[slot]);
  if (own) return `${own}: the ${itemName(item)} cannot be used and its bonuses do not count.`;
  if (twoHanded) {
    const other = armProblem(body, 'armL') ?? oneHandedProsthetic(body, 'armL') ?? oneHandedProsthetic(body, 'armR');
    return `A two-handed weapon needs both hands with a full grip${other ? `; ${other.charAt(0).toLowerCase()}${other.slice(1)}` : ''}. It cannot be swung.`;
  }
  const hands = usableHands(body);
  return hands[slot] ? null : `That hand is useless: the ${itemName(item)} cannot be used.`;
}

export function slotView(hero: Hero, slot: EquipSlot, computed: ComputedStats): SlotView {
  const eq = hero.inventory.equipment;
  const item = eq[slot];
  const frame: SlotView['frame'] = item ? item.rarity : 'none';
  const base = item ? baseOf(item) : null;
  const unmet = base?.requirements ? unmetRequirements(computed.attributes, base.requirements).map((a) => `${a} ${base.requirements?.[a]}`) : [];
  if (slot === 'mainHand' || slot === 'offHand') {
    const main = eq.mainHand;
    if (slot === 'offHand' && !item && main && baseOf(main).weapon?.hands === 2) {
      return { slot, item, state: 'blocked', reason: `Held by the two-handed ${itemName(main)}.`, unmet, frame };
    }
    const grip = slot === 'mainHand' ? makeshiftGrip(hero) : null;
    if (grip) return { slot, item, state: 'makeshift', reason: grip, unmet, frame };
    const why = handReason(hero, slot);
    if (why) return { slot, item, state: 'unusable', reason: why, unmet, frame };
    const own = armProblem(hero.body, HAND_ARM[slot]);
    if (!item && own) return { slot, item, state: 'lost', reason: `${own}: nothing can be held in this hand.`, unmet, frame };
  }
  const parts = SLOT_PARTS[slot];
  if (parts) {
    const gone = parts.filter((p) => hero.body.parts[p].condition === 'severed' && !hero.body.prosthetics[p as ProstheticSocket]);
    if (gone.length === parts.length) {
      return { slot, item, state: 'lost', reason: `No ${slot === 'hands' ? 'hands' : 'legs'} left to dress: ${gone.map((p) => PART_LABELS[p]).join(' and ')} severed.`, unmet, frame };
    }
    if (gone.length) return { slot, item, state: item ? 'full' : 'empty', reason: `${capital(gone.map((p) => PART_LABELS[p]).join(' and '))} severed.`, unmet, frame };
  }
  return { slot, item, state: item ? 'full' : 'empty', unmet, frame };
}

export function dollSlots(hero: Hero, computed: ComputedStats): SlotView[] {
  return EQUIP_SLOTS.map((s) => slotView(hero, s, computed));
}

// --- keyboard navigation over the doll ----------------------------------------------------------------------------

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The slot to move to from `from` in a direction (arrow keys on the doll). */
export function neighbourSlot(from: EquipSlot, dir: Direction, boxes: Record<EquipSlot, readonly [number, number, number, number]> = DOLL_BOXES): EquipSlot {
  const c = (s: EquipSlot): [number, number] => {
    const [x, y, w, h] = boxes[s];
    return [x + w / 2, y + h / 2];
  };
  const [fx, fy] = c(from);
  // the nearest centre within a 90° cone around the direction; nothing there = stay
  let best: EquipSlot = from;
  let bestScore = Infinity;
  for (const s of Object.keys(boxes) as EquipSlot[]) {
    if (s === from) continue;
    const [x, y] = c(s);
    const dx = x - fx;
    const dy = y - fy;
    const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0.5 || across > along) continue;
    const score = along + across * 2;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

// --- body ---------------------------------------------------------------------------------------------------------

export interface BodyLine {
  id: string;
  text: string;
  tone: 'ok' | 'hurt' | 'bad' | 'fitted';
}

/** Limbs and eyes that are not whole, prosthetics fitted, Death's Door: what the doll greys and why. */
export function bodyLines(hero: Hero, maxHp: number): BodyLine[] {
  const out: BodyLine[] = [];
  const b = hero.body;
  if (b.deathsDoor) out.push({ id: 'deathsDoor', text: "Death's Door: the next blow to head or torso may kill.", tone: 'bad' });
  for (const p of BODY_PARTS) {
    const part = b.parts[p];
    const name = capital(PART_LABELS[p]);
    const fitted = p !== 'head' && p !== 'torso' ? b.prosthetics[p] : undefined;
    if (part.condition === 'severed') {
      out.push(fitted ? { id: p, text: `${name} severed, ${getProstheticEffect(fitted).name} fitted.`, tone: 'fitted' } : { id: p, text: `${name} severed.`, tone: 'bad' });
    } else if (part.condition === 'mangled') out.push({ id: p, text: `${name} mangled: useless until treated.`, tone: 'bad' });
    else {
      const max = partMaxHp(maxHp, p);
      if (max > 0 && part.hp < max) out.push({ id: p, text: `${name} ${Math.max(0, part.hp)}/${max} HP.`, tone: part.hp <= max * 0.25 ? 'bad' : 'hurt' });
    }
  }
  for (const e of ['eyeL', 'eyeR'] as const) {
    const st = b.eyes[e];
    const fitted = b.prosthetics[e];
    if (st === 'lost') out.push(fitted ? { id: e, text: `${capital(PART_LABELS[e])} lost, ${getProstheticEffect(fitted).name} set.`, tone: 'fitted' } : { id: e, text: `${capital(PART_LABELS[e])} lost.`, tone: 'bad' });
    else if (st === 'injured') out.push({ id: e, text: `${capital(PART_LABELS[e])} injured.`, tone: 'hurt' });
  }
  return out;
}

// --- weapons, enchants, light -------------------------------------------------------------------------------------

export interface HandView {
  slot: 'mainHand' | 'offHand';
  name: string;
  /** "4–9 slash damage" for a weapon, else the item's kind. */
  line: string;
  usable: boolean;
  reason?: string;
  /** ADR 0024: swung with a makeshift grip (usable in a fight at a penalty, bonuses out). */
  makeshift?: string;
  enchants: string[];
}

export function handViews(hero: Hero): HandView[] {
  const out: HandView[] = [];
  for (const slot of ['mainHand', 'offHand'] as const) {
    const item = hero.inventory.equipment[slot];
    if (!item) continue;
    const base = baseOf(item);
    const w = base.weapon;
    const line = w && w.damage[1] > 0 ? `${w.damage[0]}–${w.damage[1]} ${w.damageType}${w.hands === 2 ? ', two-handed' : ''}` : base.light ? `Light +${base.light.lightBonus}` : base.kind;
    const enchants: string[] = [];
    if (item.coating) enchants.push(`${getItemBase(item.coating.oil).name}: ${item.coating.fightsLeft} fight${item.coating.fightsLeft === 1 ? '' : 's'} left`);
    if (w && w.sockets > 0) {
      for (let i = 0; i < w.sockets; i++) {
        const rune = item.sockets?.[i] ?? null;
        enchants.push(rune ? `${getItemBase(rune).name} socketed` : 'Empty rune socket');
      }
    }
    const makeshift = slot === 'mainHand' ? makeshiftGrip(hero) : null;
    const reason = makeshift ? null : handReason(hero, slot);
    out.push({ slot, name: itemName(item), line, usable: !reason, ...(reason ? { reason } : {}), ...(makeshift ? { makeshift } : {}), enchants });
  }
  return out;
}

export interface LightView {
  /** The burning thing (held, hung on the belt) or null. */
  item: ItemInstance | null;
  where: 'held' | 'belt' | 'none';
  /** Final `lightBonus` stat. */
  bonus: number;
}

export function lightView(hero: Hero, computed: ComputedStats): LightView {
  // the light in force: a lantern in a useless hand does not burn for you, a belt lantern then does
  const eq = effectiveEquipment(hero);
  const bonus = Math.round(computed.stats.lightBonus);
  for (const slot of ['offHand', 'mainHand'] as const) {
    const it = eq[slot];
    if (it && baseOf(it).light) return { item: it, where: 'held', bonus };
  }
  const hung = beltLantern(eq);
  if (hung) return { item: hung, where: 'belt', bonus };
  return { item: null, where: 'none', bonus };
}

// --- boons, curses, fight buffs -----------------------------------------------------------------------------------

export interface BoonView {
  id: string;
  name: string;
  positive: boolean;
  lines: string[];
  left?: string;
}

export function boonViews(run: RunState | null, combat: CombatState | null): BoonView[] {
  const out: BoonView[] = [];
  for (const b of run?.buffs ?? []) {
    const left = b.roomsLeft !== undefined ? `${b.roomsLeft} room${b.roomsLeft === 1 ? '' : 's'} left` : b.fightsLeft !== undefined ? `${b.fightsLeft} fight${b.fightsLeft === 1 ? '' : 's'} left` : 'Until the expedition ends';
    out.push({ id: b.id, name: b.name, positive: b.positive, lines: formatBonus(b.bonus), left });
  }
  const me = combat?.combatants.find((c) => c.kind === 'hero');
  me?.buffs.forEach((b, i) => out.push({ id: `fight-${i}`, name: b.name, positive: b.positive, lines: formatBonus(b.bonus), left: `${b.turnsLeft} turn${b.turnsLeft === 1 ? '' : 's'} left` }));
  return out;
}

// --- aggregated stats ---------------------------------------------------------------------------------------------

export const SUMMARY_KEYS: readonly StatKey[] = ['maxHp', 'armor', 'dodge', 'physDamage', 'damage', 'critChance', 'critMult', 'accuracy', 'speed', 'spellPower', 'maxEssence', 'lifesteal', 'lightBonus', 'magicFind'];

export interface SummaryLine {
  key: StatKey;
  label: string;
  value: number;
  /** Part of it from the gear (flat modifiers with an item / affix / set / synergy source). */
  fromGear: number;
}

const GEAR_SOURCES = new Set<ModSourceKind>(['item', 'affix', 'set', 'synergy', 'rune']);

export function summaryLines(computed: ComputedStats): SummaryLine[] {
  return SUMMARY_KEYS.map((key) => {
    let fromGear = 0;
    for (const m of computed.breakdown) if (m.target === key && m.kind === 'flat' && GEAR_SOURCES.has(m.source.kind)) fromGear += m.value;
    return { key, label: STAT_LABELS[key], value: computed.stats[key], fromGear };
  });
}

// --- the whole tab ------------------------------------------------------------------------------------------------

export interface EquipmentModel {
  computed: ComputedStats;
  slots: SlotView[];
  body: BodyLine[];
  hands: HandView[];
  light: LightView;
  boons: BoonView[];
  bonds: { tags: string[]; active: string[]; sets: { name: string; count: number; of: number }[] };
  summary: SummaryLine[];
  /** Relic (unique) items worn. */
  relics: ItemInstance[];
}

export function equipmentModel(hero: Hero, run: RunState | null, combat: CombatState | null = null): EquipmentModel {
  const ctx: StatContext = run && run.status !== 'dead' && run.status !== 'extracted' ? { light: run.light, buffs: run.buffs } : {};
  const computed = computeStats(hero, ctx);
  // what is actually in force: items held by a useless hand count for nothing (sim/stats `effectiveEquipment`)
  const syn = equipmentSynergies(effectiveEquipment(hero));
  const tags = (Object.keys(syn.tagCounts) as (keyof typeof syn.tagCounts)[]).filter((t) => syn.tagCounts[t] > 0).map((t) => `${t} ${syn.tagCounts[t]}`);
  const sets = (Object.keys(syn.setCounts) as (keyof typeof syn.setCounts)[])
    .filter((id) => syn.setCounts[id] > 0)
    .map((id) => {
      const def = getSet(id);
      return { name: def.name, count: syn.setCounts[id], of: def.pieces.length };
    });
  return {
    computed,
    slots: dollSlots(hero, computed),
    body: bodyLines(hero, computed.stats.maxHp),
    hands: handViews(hero),
    light: lightView(hero, computed),
    boons: boonViews(run, combat),
    bonds: { tags, active: syn.active.map((a) => `${a.source.label}: ${a.description}`), sets },
    summary: summaryLines(computed),
    relics: Object.values(hero.inventory.equipment).filter((i): i is ItemInstance => !!i && i.rarity === 'relic'),
  };
}
