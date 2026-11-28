/**
 * Tactics editor model (GDD §5 gambits): the condition / action vocabulary of the contract, defaults for new
 * rules and conditions, and plain-language summaries. Pure: no DOM, no state writes. Whether a rule can work is
 * sim/combat's `validateTactics`, never decided here.
 */
import { BODY_PARTS, CREATURES, CREATURE_TAGS, ENEMY_TIERS, RANKS, STATUSES } from '../../data/ids';
import type { BodyPartId, ItemBaseId } from '../../data/ids';
import { findEnemy } from '../../data/enemies';
import { findItemBase } from '../../data/items';
import { findSkill } from '../../data/skills';
import { findSpell } from '../../data/spells';
import type { Comparison, TacticAction, TacticCondition, TacticConditionKind, TacticRule, TargetPreference } from '../../sim/types';

export const COMPARISONS: readonly Comparison[] = ['lt', 'lte', 'eq', 'gte', 'gt'];
export const COMPARISON_SYMBOL: Record<Comparison, string> = { lt: '<', lte: '≤', eq: '=', gte: '≥', gt: '>' };
const COMPARISON_WORDS: Record<Comparison, string> = { lt: 'below', lte: 'at most', eq: 'exactly', gte: 'at least', gt: 'above' };

export const PREFERENCES: readonly TargetPreference[] = ['front', 'back', 'lowestHp', 'highestHp', 'lowestHpPct', 'marked', 'elite', 'caster', 'random'];
export const PREFERENCE_LABEL: Record<TargetPreference, string> = {
  front: 'front rank',
  back: 'back rank',
  lowestHp: 'lowest HP',
  highestHp: 'highest HP',
  lowestHpPct: 'most wounded',
  marked: 'marked',
  elite: 'elite',
  caster: 'caster',
  random: 'random',
};

export const PART_LABEL: Record<BodyPartId, string> = { head: 'head', torso: 'torso', armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg' };

/** Turns an id into words: `lowest_hp` → "lowest hp", `bone_rat_swarm` → "bone rat swarm". */
export function words(id: string): string {
  return id.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

export const titleCase = (s: string): string => s.replace(/\b\w/g, (c) => c.toUpperCase());

// --- conditions ----------------------------------------------------------------------------------------------

export interface ConditionKindInfo {
  kind: TacticConditionKind;
  label: string;
  group: 'self' | 'enemy' | 'world';
  make: () => TacticCondition;
}

export const CONDITION_KINDS: readonly ConditionKindInfo[] = [
  { kind: 'always', label: 'Always', group: 'world', make: () => ({ kind: 'always' }) },
  { kind: 'selfHpPct', label: 'My HP', group: 'self', make: () => ({ kind: 'selfHpPct', op: 'lt', value: 50 }) },
  { kind: 'selfPartHpPct', label: 'My part HP', group: 'self', make: () => ({ kind: 'selfPartHpPct', part: 'torso', op: 'lt', value: 50 }) },
  { kind: 'selfPartCondition', label: 'My part is', group: 'self', make: () => ({ kind: 'selfPartCondition', part: 'armR', condition: 'mangled' }) },
  { kind: 'selfStatus', label: 'I have status', group: 'self', make: () => ({ kind: 'selfStatus', status: 'bleed', present: true }) },
  { kind: 'selfDeathsDoor', label: "On Death's Door", group: 'self', make: () => ({ kind: 'selfDeathsDoor', present: true }) },
  { kind: 'selfBlind', label: 'I am blind', group: 'self', make: () => ({ kind: 'selfBlind', present: true }) },
  { kind: 'selfAffliction', label: 'I am afflicted', group: 'self', make: () => ({ kind: 'selfAffliction', present: true }) },
  { kind: 'selfVirtue', label: 'I am virtuous', group: 'self', make: () => ({ kind: 'selfVirtue', present: true }) },
  { kind: 'selfEssencePct', label: 'My essence', group: 'self', make: () => ({ kind: 'selfEssencePct', op: 'gte', value: 50 }) },
  { kind: 'stress', label: 'My stress', group: 'self', make: () => ({ kind: 'stress', op: 'gte', value: 100 }) },
  { kind: 'enemyCount', label: 'Enemy count', group: 'enemy', make: () => ({ kind: 'enemyCount', op: 'gte', value: 3 }) },
  { kind: 'enemyTag', label: 'Enemy kind', group: 'enemy', make: () => ({ kind: 'enemyTag', tag: 'undead', present: true }) },
  { kind: 'enemyTier', label: 'Enemy tier', group: 'enemy', make: () => ({ kind: 'enemyTier', tier: 'elite', present: true }) },
  { kind: 'enemyIs', label: 'Enemy is', group: 'enemy', make: () => ({ kind: 'enemyIs', id: 'ghoul', present: true }) },
  { kind: 'enemyAtRank', label: 'Enemy at rank', group: 'enemy', make: () => ({ kind: 'enemyAtRank', rank: 1, present: true }) },
  { kind: 'enemyHpPct', label: 'Enemy HP', group: 'enemy', make: () => ({ kind: 'enemyHpPct', who: 'any', op: 'lt', value: 25 }) },
  { kind: 'enemyStatus', label: 'Enemy has status', group: 'enemy', make: () => ({ kind: 'enemyStatus', who: 'target', status: 'marked', present: true }) },
  { kind: 'corpsePresent', label: 'A corpse lies here', group: 'world', make: () => ({ kind: 'corpsePresent', present: true }) },
  { kind: 'light', label: 'Light', group: 'world', make: () => ({ kind: 'light', op: 'lt', value: 26 }) },
  { kind: 'turn', label: 'Turn', group: 'world', make: () => ({ kind: 'turn', op: 'eq', value: 1 }) },
];

export const conditionInfo = (kind: TacticConditionKind): ConditionKindInfo =>
  CONDITION_KINDS.find((c) => c.kind === kind) ?? (CONDITION_KINDS[0] as ConditionKindInfo);

/** The editable fields of a condition, in display order. */
export type ConditionField =
  | { key: 'op'; options: readonly Comparison[] }
  | { key: 'value'; min: number; max: number; suffix: string }
  | { key: 'part'; options: readonly BodyPartId[] }
  | { key: 'condition'; options: readonly ('ok' | 'mangled' | 'severed')[] }
  | { key: 'status'; options: readonly string[] }
  | { key: 'present'; options: readonly boolean[] }
  | { key: 'tag'; options: readonly string[] }
  | { key: 'tier'; options: readonly string[] }
  | { key: 'id'; options: readonly string[] }
  | { key: 'rank'; options: readonly number[] }
  | { key: 'who'; options: readonly ('any' | 'all' | 'target')[] };

const pct = (max = 100): ConditionField => ({ key: 'value', min: 0, max, suffix: '%' });
const OP: ConditionField = { key: 'op', options: COMPARISONS };
const PRESENT: ConditionField = { key: 'present', options: [true, false] };

export function conditionFields(c: TacticCondition): ConditionField[] {
  switch (c.kind) {
    case 'always':
      return [];
    case 'selfHpPct':
    case 'selfEssencePct':
      return [OP, pct()];
    case 'selfPartHpPct':
      return [{ key: 'part', options: BODY_PARTS }, OP, pct()];
    case 'selfPartCondition':
      return [{ key: 'part', options: BODY_PARTS }, { key: 'condition', options: ['ok', 'mangled', 'severed'] }];
    case 'selfStatus':
      return [{ key: 'status', options: STATUSES }, PRESENT];
    case 'selfDeathsDoor':
    case 'selfBlind':
    case 'selfAffliction':
    case 'selfVirtue':
    case 'corpsePresent':
      return [PRESENT];
    case 'stress':
      return [OP, { key: 'value', min: 0, max: 200, suffix: '' }];
    case 'enemyCount':
      return [OP, { key: 'value', min: 0, max: 4, suffix: '' }];
    case 'enemyTag':
      return [{ key: 'tag', options: CREATURE_TAGS }, PRESENT];
    case 'enemyTier':
      return [{ key: 'tier', options: ENEMY_TIERS }, PRESENT];
    case 'enemyIs':
      return [{ key: 'id', options: CREATURES }, PRESENT];
    case 'enemyAtRank':
      return [{ key: 'rank', options: RANKS }, PRESENT];
    case 'enemyHpPct':
      return [{ key: 'who', options: ['any', 'all', 'target'] }, OP, pct()];
    case 'enemyStatus':
      return [{ key: 'who', options: ['any', 'all', 'target'] }, { key: 'status', options: STATUSES }, PRESENT];
    case 'light':
      return [OP, { key: 'value', min: 0, max: 100, suffix: '' }];
    case 'turn':
      return [OP, { key: 'value', min: 1, max: 99, suffix: '' }];
  }
}

/** Set one field of a condition (values come from the pickers as strings). */
export function setConditionField(c: TacticCondition, key: ConditionField['key'], raw: string): TacticCondition {
  const next = { ...c } as Record<string, unknown>;
  if (key === 'value') {
    const field = conditionFields(c).find((f) => f.key === 'value') as Extract<ConditionField, { key: 'value' }> | undefined;
    const n = Math.round(Number(raw));
    next['value'] = Number.isFinite(n) ? Math.max(field?.min ?? 0, Math.min(field?.max ?? 999, n)) : (field?.min ?? 0);
  } else if (key === 'present') next['present'] = raw === 'true';
  else if (key === 'rank') next['rank'] = Number(raw);
  else next[key] = raw;
  return next as unknown as TacticCondition;
}

const yes = (present: boolean, a: string, b: string): string => (present ? a : b);

export function describeCondition(c: TacticCondition): string {
  switch (c.kind) {
    case 'always':
      return 'always';
    case 'selfHpPct':
      return `my HP is ${COMPARISON_WORDS[c.op]} ${c.value}%`;
    case 'selfPartHpPct':
      return `my ${PART_LABEL[c.part]} is ${COMPARISON_WORDS[c.op]} ${c.value}% HP`;
    case 'selfPartCondition':
      return `my ${PART_LABEL[c.part]} is ${c.condition === 'ok' ? 'whole' : c.condition}`;
    case 'selfStatus':
      return yes(c.present, `I suffer ${words(c.status)}`, `I am free of ${words(c.status)}`);
    case 'selfDeathsDoor':
      return yes(c.present, "I stand at Death's Door", "I am not at Death's Door");
    case 'selfBlind':
      return yes(c.present, 'I am blind', 'I can see');
    case 'selfAffliction':
      return yes(c.present, 'I am afflicted', 'I am not afflicted');
    case 'selfVirtue':
      return yes(c.present, 'I am virtuous', 'I am not virtuous');
    case 'selfEssencePct':
      return `my essence is ${COMPARISON_WORDS[c.op]} ${c.value}%`;
    case 'stress':
      return `my stress is ${COMPARISON_WORDS[c.op]} ${c.value}`;
    case 'enemyCount':
      return `${COMPARISON_WORDS[c.op]} ${c.value} ${c.value === 1 ? 'enemy stands' : 'enemies stand'}`;
    case 'enemyTag':
      return yes(c.present, `a foe is ${words(c.tag)}`, `no foe is ${words(c.tag)}`);
    case 'enemyTier':
      return yes(c.present, `an ${c.tier === 'elite' ? 'elite' : c.tier} foe is present`, `no ${c.tier} foe is present`);
    case 'enemyIs':
      return yes(c.present, `a ${creatureLabel(c.id)} is present`, `no ${creatureLabel(c.id)} is present`);
    case 'enemyAtRank':
      return yes(c.present, `a foe stands in rank ${c.rank}`, `rank ${c.rank} is empty`);
    case 'enemyHpPct': {
      const who = c.who === 'any' ? 'any foe' : c.who === 'all' ? 'every foe' : 'the target';
      return `${who} is ${COMPARISON_WORDS[c.op]} ${c.value}% HP`;
    }
    case 'enemyStatus': {
      const who = c.who === 'any' ? 'any foe' : c.who === 'all' ? 'every foe' : 'the target';
      return yes(c.present, `${who} has ${words(c.status)}`, `${who} lacks ${words(c.status)}`);
    }
    case 'corpsePresent':
      return yes(c.present, 'a corpse lies on the field', 'no corpse lies on the field');
    case 'light':
      return `the light is ${COMPARISON_WORDS[c.op]} ${c.value}`;
    case 'turn':
      return `it is ${c.op === 'eq' ? 'turn' : `${COMPARISON_WORDS[c.op]} turn`} ${c.value}`;
  }
}

// --- actions -------------------------------------------------------------------------------------------------

export const ACTION_KINDS: readonly { kind: TacticAction['kind']; label: string }[] = [
  { kind: 'skill', label: 'Use skill' },
  { kind: 'spell', label: 'Cast scroll' },
  { kind: 'item', label: 'Use belt item' },
  { kind: 'defend', label: 'Defend' },
  { kind: 'flee', label: 'Flee' },
];

export const itemLabel = (id: string): string => findItemBase(id)?.name ?? titleCase(words(id));
export const skillLabel = (id: string): string => findSkill(id)?.name ?? titleCase(words(id));
export const spellLabel = (id: string): string => findSpell(id)?.name ?? titleCase(words(id));
export const creatureLabel = (id: string): string => findEnemy(id)?.name ?? titleCase(words(id));

export function actionTargetsEnemy(a: TacticAction): boolean {
  return a.kind === 'skill' || a.kind === 'spell' || a.kind === 'item';
}

export function describeAction(a: TacticAction, names: { skill?: (id: string) => string; spell?: (id: string) => string } = {}): string {
  const prefer = 'prefer' in a && a.prefer ? `, aiming at the ${PREFERENCE_LABEL[a.prefer]}` : '';
  switch (a.kind) {
    case 'skill':
      return `use ${names.skill?.(a.skillId) ?? skillLabel(a.skillId)}${prefer}`;
    case 'spell':
      return `cast ${names.spell?.(a.spellId) ?? spellLabel(a.spellId)}${prefer}`;
    case 'item':
      return `use ${itemLabel(a.baseId)} from the belt${prefer}`;
    case 'defend':
      return 'defend';
    case 'flee':
      return 'flee';
  }
}

/** "When my HP is below 35%: use Blood Vial from the belt." */
export function summarizeRule(rule: TacticRule, names?: Parameters<typeof describeAction>[1]): string {
  const conds = rule.when.filter((c) => c.kind !== 'always');
  const when = conds.length === 0 ? 'Otherwise' : `When ${conds.map(describeCondition).join(' and ')}`;
  const text = `${when}: ${describeAction(rule.do, names)}.`;
  return rule.enabled ? text : `(Off) ${text}`;
}

/** Choices for an action's value picker. `current` stays listed even when the loadout no longer offers it. */
export interface ActionChoices {
  skills: string[];
  spells: string[];
  items: ItemBaseId[];
}

export function defaultAction(kind: TacticAction['kind'], choices: ActionChoices): TacticAction {
  switch (kind) {
    case 'skill':
      return { kind: 'skill', skillId: (choices.skills[0] ?? 'unarmed_strike') as never, prefer: 'front' };
    case 'spell':
      return { kind: 'spell', spellId: (choices.spells[0] ?? 'ember_volley') as never, prefer: 'front' };
    case 'item':
      return { kind: 'item', baseId: choices.items[0] ?? 'blood_vial' };
    case 'defend':
      return { kind: 'defend' };
    case 'flee':
      return { kind: 'flee' };
  }
}

export function newRule(id: string, choices: ActionChoices): TacticRule {
  return { id, enabled: true, when: [{ kind: 'always' }], do: defaultAction('skill', choices) };
}

/** Move item `from` to index `to` (a new array). */
export function moveRule<T>(list: readonly T[], from: number, to: number): T[] {
  const out = list.slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item as T);
  return out;
}
