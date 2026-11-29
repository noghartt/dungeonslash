/**
 * What a spell or a skill does, in words, for tooltips (scrolls, tomes, weapon skills, the battle deck).
 * Pure and deterministic: everything is read from the registries; with a `hero` the damage and healing numbers
 * are worked out for that hero as he stands (attributes, spell power or physical damage, the weapon in hand) and
 * every requirement says whether he meets it.
 */
import type { CreatureTag, SkillId, SpellForm, SpellId, StatusId } from '../../data/ids';
import { getEnemy } from '../../data/enemies';
import { getSkill, getStatusDef } from '../../data/skills';
import { getSpell } from '../../data/spells';
import type { ActionCost, Amount, ComputedStats, Effect, Hero, TargetSpec } from '../types';
import { beltPlacements, heroIsBlind, heroStats, itemBaseName } from './peers';
import { costPaid, isSealedSlot, requirementCheck, skillSources, spellCost, spellRequirements, weaponFor } from './tactics';
import type { CasterView } from './tactics';

export interface DescriptionLine {
  kind: 'effect' | 'target' | 'accuracy' | 'cost' | 'requirement';
  text: string;
  /** Requirements (and costs the hero cannot pay) with a `hero`: does he meet it right now? */
  met?: boolean;
}

export interface ActionDescription {
  name: string;
  /** The registry's own one-line description (flavour and intent). */
  summary: string;
  /** Tooltip lines in reading order: effects, target, accuracy, cost, requirements. */
  lines: DescriptionLine[];
}

const ATTR_NAME: Record<string, string> = { STR: 'Strength', AGI: 'Agility', VIT: 'Vitality', INT: 'Intellect', WIL: 'Will', PER: 'Perception', LCK: 'Luck' };
const TAG_NAME: Record<CreatureTag, string> = { undead: 'the undead', beast: 'beasts', human: 'the living', cultist: 'cultists', vampire: 'vampires', eldritch: 'eldritch things', swarm: 'swarms', aquatic: 'things of the deep' };

const round = (n: number): number => Math.round(n);
const range = (lo: number, hi: number): string => (round(lo) === round(hi) ? `${round(lo)}` : `${round(lo)}–${round(hi)}`);
const num = (n: number): string => `${Math.round(n * 100) / 100}`;
const pct = (chance: number | undefined): string => (chance === undefined || chance >= 1 ? '' : ` (${Math.round(chance * 100)}%)`);
/**
 * How long a status lasts. −1 on a persistent status (a heavy bleed, blight) outlives the fight: it runs until
 * it is treated. −1 on anything else ends with the fight.
 */
const lasts = (status: StatusId, n: number): string => (n !== -1 ? `for ${n} turn${n === 1 ? '' : 's'}` : getStatusDef(status).persistent ? 'until it is treated (it outlasts the fight)' : 'until the fight ends');
const statusName = (id: StatusId): string => getStatusDef(id).name;

interface Scale {
  cs?: ComputedStats;
  /** The action is aimed at the caster (a self spell, a self skill): heals on "the target" land on him too. */
  selfTarget?: boolean;
  /** Damage range of the weapon the skill is used with. */
  weapon?: readonly [number, number];
  kind: 'skill' | 'spell';
}

/** An amount in words: worked out for the hero when there is one, the formula otherwise. */
function amountText(a: Amount, scale: Scale): string {
  const mode = a.scale ?? (scale.kind === 'spell' ? 'spell' : 'phys');
  const needsWeapon = (a.weapon ?? 0) > 0;
  if (scale.cs && (!needsWeapon || scale.weapon) && !a.pctMaxHp) {
    let lo = a.min;
    let hi = a.max;
    if (needsWeapon && scale.weapon) {
      lo += scale.weapon[0] * (a.weapon ?? 0);
      hi += scale.weapon[1] * (a.weapon ?? 0);
    }
    for (const [k, per] of Object.entries(a.attr ?? {})) {
      const bonus = (scale.cs.attributes[k as keyof ComputedStats['attributes']] ?? 10) * (per ?? 0);
      lo += bonus;
      hi += bonus;
    }
    const mult = mode === 'phys' ? 1 + scale.cs.stats.physDamage / 100 : mode === 'spell' ? 1 + scale.cs.stats.spellPower / 100 : 1;
    return range(Math.max(0, lo * mult), Math.max(0, hi * mult));
  }
  const parts: string[] = [];
  if (a.max > 0) parts.push(range(a.min, a.max));
  if (needsWeapon) parts.push(`${num(a.weapon ?? 0)}× weapon`);
  for (const [k, per] of Object.entries(a.attr ?? {})) parts.push(`${num(per ?? 0)}× ${ATTR_NAME[k] ?? k}`);
  if (a.pctMaxHp) parts.push(`${num(a.pctMaxHp)}% of the target's max HP`);
  return parts.join(' + ') || '0';
}

/** `amountText` for a hero, times a further factor (never below 1 for a heal that lands). */
function scaledRange(a: Amount, scale: Scale, factor: number): string {
  const m = /^(\d+)(?:–(\d+))?$/.exec(amountText(a, scale));
  if (!m) return amountText(a, scale);
  const lo = Math.max(1, Number(m[1]) * factor);
  const hi = Math.max(1, Number(m[2] ?? m[1]) * factor);
  return range(lo, hi);
}

function effectText(e: Effect, scale: Scale, weaponType: string | undefined): string | null {
  const self = e.to === 'self' ? ' on yourself' : '';
  const chance = pct(e.chance);
  switch (e.kind) {
    case 'damage': {
      if (e.damageType === 'stress') {
        const who = Object.keys(e.versus ?? {}).map((t) => TAG_NAME[t as CreatureTag] ?? t);
        const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}` : who[0];
        return `${list ? `${list} falter` : 'The target falters'}: they lose part of their next turn${chance}`;
      }
      // `weapon`: the type of whatever is wielded — named when a hero holds it, left out otherwise.
      const type = e.damageType === 'weapon' ? (weaponType ?? '') : e.damageType;
      const extra: string[] = [];
      if (e.armorPierce) extra.push(`ignores ${Math.round(e.armorPierce * 100)}% of armour`);
      if (e.executeBelowPct) extra.push(`kills outright at or below ${e.executeBelowPct}% HP (bosses take double)`);
      if (e.severChance) extra.push(`+${Math.round(e.severChance * 100)}% to sever a mangled limb`);
      for (const [tag, mult] of Object.entries(e.versus ?? {})) extra.push(`×${num(mult ?? 1)} against ${TAG_NAME[tag as CreatureTag] ?? tag}`);
      if (e.canCrit === false) extra.push('cannot crit');
      return `${amountText(e.amount, scale)} ${type ? `${type} ` : ''}damage${self}${chance}${extra.length ? `; ${extra.join('; ')}` : ''}`;
    }
    case 'heal': {
      // A heal the hero receives himself goes through his `healingReceived` (a wound or a keystone can cut it);
      // with a hero the number shown is what he actually gets back.
      const onHero = e.to === 'self' || scale.selfTarget;
      const received = scale.cs && onHero ? Math.max(0, 1 + scale.cs.stats.healingReceived / 100) : 1;
      const text = received !== 1 ? scaledRange(e.amount, scale, received) : amountText(e.amount, scale);
      return `Heals ${text} HP${onHero ? '' : ' on the target'}${e.part === 'worst' ? ', the worst part first' : ''}${chance}`;
    }
    case 'essence':
      return `${e.amount >= 0 ? 'Restores' : 'Drains'} ${Math.abs(e.amount)} essence${chance}`;
    case 'stress':
      return `${e.amount >= 0 ? `+${e.amount}` : `−${Math.abs(e.amount)}`} stress${self}${chance}`;
    case 'status': {
      const name = `${e.severity === 'heavy' ? 'Heavy ' : ''}${statusName(e.status)}`;
      const perTurn = e.status === 'bleed' || e.status === 'blight' || e.status === 'burn' || e.status === 'regen';
      const strength = e.potency ? ` (${e.potency}${e.status === 'guard' || e.status === 'riposte' ? '%' : perTurn ? ' per turn' : ''})` : '';
      return `${name}${strength}${e.stacks && e.stacks > 1 ? ` ×${e.stacks}` : ''} ${lasts(e.status, e.duration)}${self}${chance}`;
    }
    case 'cleanse':
      return `Removes ${e.statuses === 'negative' ? 'every ailment' : e.statuses.map(statusName).join(', ')}${e.maxSeverity === 'light' ? ' (light bleeds only)' : ''}${self}${chance}`;
    case 'wound':
      return `Inflicts ${e.wound}${chance}`;
    case 'treatWound':
      return `Treats ${e.wound}`;
    case 'move':
      return `${e.ranks > 0 ? 'Throws the target back' : 'Pulls the target forward'} ${Math.abs(e.ranks)} rank${Math.abs(e.ranks) === 1 ? '' : 's'}${chance}`;
    case 'summon':
      return `Raises ${getEnemy(e.creature).name}${e.turns ? ` for ${e.turns} turns` : ''} to fight ${e.side === 'hero' ? 'in front of you' : 'for the enemy'}`;
    case 'consumeCorpse':
      return 'Consumes a corpse on the field';
    case 'light':
      return `${e.amount >= 0 ? '+' : '−'}${Math.abs(e.amount)} light`;
    case 'buff': {
      const mods = (e.bonus.modifiers ?? []).map((m) => `${m.value >= 0 ? '+' : '−'}${Math.abs(m.value)}${m.kind === 'flat' ? '' : '%'} ${m.target}`);
      return `${e.name}${mods.length ? `: ${mods.join(', ')}` : ''}${e.turns ? ` for ${e.turns} turns` : ''}${self}${chance}`;
    }
    case 'gauge':
      if (e.to === 'self') return `Quick: your next turn comes ${Math.round((e.amount / 1000) * 100)}% sooner`;
      return e.amount < 0 ? `Staggers: the target loses ${Math.round((-e.amount / 1000) * 100)}% of a turn${chance}` : `Hastens the target by ${Math.round((e.amount / 1000) * 100)}% of a turn${chance}`;
    case 'reveal':
      return e.what === 'intents' ? 'Reveals what the enemies intend' : `Reveals ${e.what}`;
    // post-MVP item durability (ADR 0031)
    case 'wearGear':
      return `Wears ${e.what === 'weapon' ? 'your weapon' : e.what === 'all' ? 'your armour and weapon' : 'the armour it strikes'} by ${e.amount} more durability${chance}`;
    case 'repairGear':
      return `Restores ${e.pct}% of an item's durability`;
    default:
      return null;
  }
}

function targetText(t: TargetSpec): string {
  if (t.side === 'self') return 'Yourself';
  const who = t.side === 'ally' ? ['an ally', 'all allies'] : ['one enemy', 'all enemies'];
  const ranks = t.ranks.length >= 4 ? 'any rank' : t.ranks.length === 1 ? `rank ${t.ranks[0]}` : `ranks ${Math.min(...t.ranks)}–${Math.max(...t.ranks)}`;
  const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
  if (t.scope === 'all') return cap(`${who[1]} in ${ranks}`);
  if (t.scope === 'random') return `${t.count ?? 1} hits on random ${t.side === 'ally' ? 'allies' : 'enemies'} in ${ranks}`;
  return cap(`${who[0]} in ${ranks}`);
}

function describeEffects(effects: readonly Effect[], scale: Scale, weaponType: string | undefined): DescriptionLine[] {
  const out: DescriptionLine[] = [];
  for (const e of effects) {
    const text = effectText(e, scale, weaponType);
    if (text) out.push({ kind: 'effect', text: text.charAt(0).toUpperCase() + text.slice(1) });
  }
  return out;
}

function costLines(cost: ActionCost, hero: Hero | undefined, have: { essence: number; torsoHp: number } | undefined): DescriptionLine[] {
  const onBelt = (baseId: string): number => {
    let n = 0;
    for (const p of hero ? beltPlacements(hero) : []) if (p.item.baseId === baseId) n += p.item.stack;
    return n;
  };
  const out: DescriptionLine[] = [];
  const line = (text: string, met?: boolean): void => {
    const l: DescriptionLine = { kind: 'cost', text };
    if (hero && met !== undefined) l.met = met;
    out.push(l);
  };
  if (cost.essence) line(`${cost.essence} essence`, have ? have.essence >= cost.essence : undefined);
  if (cost.hp) line(`${cost.hp} HP from the torso (blood price)`, have ? have.torsoHp > cost.hp : undefined);
  if (cost.ammo) line(`${cost.ammo.count} × ${itemBaseName(cost.ammo.baseId)} from the belt`, hero ? onBelt(cost.ammo.baseId) >= cost.ammo.count : undefined);
  if (cost.cooldown) line(`Cooldown ${cost.cooldown} turn${cost.cooldown === 1 ? '' : 's'}`);
  return out;
}

/**
 * A spell as a scroll or as a tome: effects, target, accuracy, cost (charges for a scroll, essence and cooldown
 * for a tome, the blood price of blood spells — and of every essence cost under `blood_magic`) and requirements.
 * With `hero`: numbers for his Intellect and spell power (heals on himself through his `healingReceived`), and
 * `met` on every requirement and payable cost, as `checkSpellRequirements(hero, spell, form, undefined, slot)`
 * judges them outside a fight (a corpse is never there outside one; a sealed slot is an unmet requirement).
 */
export function describeSpell(spellId: SpellId, form: SpellForm, hero?: Hero, slot?: number): ActionDescription {
  const spell = getSpell(spellId);
  const cs = hero ? heroStats(hero, 100, undefined) : undefined;
  const scale: Scale = { kind: 'spell', selfTarget: spell.target.side === 'self' };
  if (cs) scale.cs = cs;
  const lines = describeEffects(spell.effects, scale, undefined);
  lines.push({ kind: 'target', text: targetText(spell.target) });
  if (spell.accuracy !== undefined) lines.push({ kind: 'accuracy', text: `Accuracy ${spell.accuracy}` });

  const bloodMagic = !!cs?.rules.includes('blood_magic');
  const cost = spellCost(spell, form, bloodMagic);
  if (form === 'scroll') lines.push({ kind: 'cost', text: `One charge per cast (${spell.scrollCharges} when found); the scroll crumbles at none` });
  else lines.push({ kind: 'cost', text: 'A tome: unlimited casts' });
  lines.push(...costLines(cost, hero, hero ? { essence: hero.essence, torsoHp: hero.body.parts.torso.hp } : undefined));

  const req = spellRequirements(spell, form);
  let failed: readonly string[] = [];
  if (hero && cs) {
    const view: CasterView = {
      attributes: cs.attributes,
      rules: cs.rules,
      blind: heroIsBlind(hero) && !cs.rules.includes('eldritch_sight'),
      stress: hero.mind.stress,
      torsoHp: hero.body.parts.torso.hp,
      corpse: false,
      scrollSlots: cs.stats.scrollSlots,
    };
    failed = requirementCheck(hero, spell, form, view).failed;
  }
  const need = (text: string, kind: string, met?: boolean): void => {
    const l: DescriptionLine = { kind: 'requirement', text };
    if (hero) l.met = met ?? !failed.includes(kind);
    lines.push(l);
  };
  for (const [k, v] of Object.entries(req.attributes ?? {})) {
    need(`${ATTR_NAME[k] ?? k} ${v} or more`, 'attribute', cs ? (cs.attributes[k as keyof ComputedStats['attributes']] ?? 0) >= (v ?? 0) : undefined);
  }
  if (req.sight) need('Sight (not blind)', 'sight');
  if (req.freeHand) need('A free hand', 'freeHand');
  if (req.bothArms) need('Both arms', 'bothArms');
  if (req.catalyst) need('A catalyst in the off hand', 'catalyst');
  if (req.stressMin !== undefined || req.stressMax !== undefined) {
    const text = req.stressMin !== undefined && req.stressMax !== undefined ? `Stress between ${req.stressMin} and ${req.stressMax}` : req.stressMin !== undefined ? `Stress ${req.stressMin} or more` : `Stress ${req.stressMax} or less`;
    need(text, 'stress');
  }
  if (req.corpse) need('A corpse on the field', 'corpse');
  // contract-5: a prepared copy in a sealed slot cannot be cast (as `checkSpellRequirements` judges it: the given
  // slot, or every prepared copy of this form when no slot is given).
  if (hero && cs) {
    const baseId = `${form}_${spellId}`;
    const held = hero.inventory.scrolls.map((item, i) => (item?.baseId === baseId ? i : -1)).filter((i) => i >= 0);
    const sealed = slot !== undefined ? isSealedSlot(slot, cs.stats.scrollSlots) : held.length > 0 && held.every((i) => isSealedSlot(i, cs.stats.scrollSlots));
    if (sealed) lines.push({ kind: 'requirement', text: 'An open scroll slot (this one is sealed: the mind no longer holds it)', met: false });
  }
  return { name: spell.name, summary: spell.description, lines };
}

/**
 * A skill (weapon, rune, basic or enemy): effects, target, accuracy and crit, cost. With `hero`: numbers for the
 * weapon that grants it as he holds it, the cost he would really pay (`blood_magic`), and `met` on the cost lines
 * (essence, blood, ammunition on the belt).
 */
export function describeSkill(skillId: SkillId, hero?: Hero): ActionDescription {
  const skill = getSkill(skillId);
  const scale: Scale = { kind: 'skill', selfTarget: skill.target.side === 'self' };
  let weaponType: string | undefined;
  let bloodMagic = false;
  if (hero && skill.source !== 'enemy') {
    const cs = heroStats(hero, 100, undefined);
    scale.cs = cs;
    bloodMagic = cs.rules.includes('blood_magic');
    const src = skillSources(hero, cs.bonusSkills).find((s) => s.skillId === skillId);
    const weapon = src ? weaponFor(hero, src) : undefined;
    if (weapon && weapon.damage[1] > 0) {
      scale.weapon = [weapon.damage[0], weapon.damage[1]];
      weaponType = weapon.damageType;
    }
  }
  const lines = describeEffects(skill.effects, scale, weaponType);
  if (skill.calledShot) lines.push({ kind: 'effect', text: `Aims for the ${skill.calledShot.parts.join(' or ')}` });
  lines.push({ kind: 'target', text: targetText(skill.target) });
  if (skill.accuracy !== undefined) lines.push({ kind: 'accuracy', text: `Accuracy ${skill.accuracy}${skill.critBonus ? `, crit ${skill.critBonus > 0 ? '+' : ''}${skill.critBonus}` : ''}` });
  // What is actually paid: under `blood_magic` an essence cost is taken from the torso instead.
  lines.push(...costLines(costPaid(skill.cost, bloodMagic), hero, hero ? { essence: hero.essence, torsoHp: hero.body.parts.torso.hp } : undefined));
  return { name: skill.name, summary: skill.description, lines };
}
