/**
 * Words of the battle HUD: names, short labels and tooltip lines derived from the presented fight. Pure functions
 * (tested in text.test.ts); the components only lay them out.
 */
import { LIGHT_BANDS, LIGHT_BAND_MIN } from '../../data/ids';
import type { BodyPartId, LightBand, SpellRequirementKind, StatusId } from '../../data/ids';
import { getAfflictionDef, getVirtueDef } from '../../data/body';
import { findItemBase } from '../../data/items';
import { findSkill, getStatusDef } from '../../data/skills';
import { findSpell } from '../../data/spells';
// the pure module, not the scene's index: these words are also used where no stage exists (tests)
import { ESCALATION_WARN_TURNS } from '../../render/scenes/battle/timeline';
import type { BannerTone, Escalation, RuleFired, ViewCombatant, ViewPart, ViewStatus } from '../../render/scenes/battle';
import type { CombatCommand, Intent, LogTone, TacticRule } from '../../sim/types';
import { describeAction, describeCondition } from '../character';

export const PART_NAMES: Record<BodyPartId, string> = { head: 'Head', torso: 'Torso', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };

const title = (s: string): string => s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const skillName = (id: string): string => findSkill(id)?.name ?? title(id.replace(/^enemy_/, ''));
export const spellName = (id: string): string => findSpell(id)?.name ?? title(id);
export const itemName = (id: string): string => findItemBase(id)?.name ?? title(id);

export function statusName(s: Pick<ViewStatus, 'status' | 'severity'>): string {
  const name = getStatusDef(s.status).name;
  return s.status === 'bleed' && s.severity ? `${title(s.severity)} ${name.toLowerCase()}` : name;
}

/** "Heavy bleed ×2 — until treated" · "Guard — 1 turn". */
export function statusLine(s: ViewStatus): string {
  const stacks = s.stacks > 1 ? ` ×${s.stacks}` : '';
  const time = s.duration < 0 ? (getStatusDef(s.status).persistent ? 'until treated' : 'until the fight ends') : `${s.duration} turn${s.duration === 1 ? '' : 's'}`;
  return `${statusName(s)}${stacks} — ${time}`;
}

export const statusDescription = (id: StatusId): string => getStatusDef(id).description;

/** The number shown on a status icon: turns left, or stacks for the ones that pile up; empty when neither says much. */
export function statusBadge(s: ViewStatus): string {
  if (s.duration >= 0) return String(s.duration);
  return s.stacks > 1 ? `×${s.stacks}` : '';
}

/** How a part is doing, least to most alarming (the scale of the character screen's diagram). */
export type PartState = 'healthy' | 'hurt' | 'critical' | 'mangled' | 'severed' | 'deathsdoor';

export function partState(p: Pick<ViewPart, 'hp' | 'maxHp' | 'condition' | 'vital'>): PartState {
  if (p.condition === 'severed') return 'severed';
  if (p.condition === 'mangled') return 'mangled';
  if (p.hp <= 0) return p.vital ? 'deathsdoor' : 'mangled';
  const pct = p.maxHp > 0 ? Math.min(1, p.hp / p.maxHp) : 0;
  return pct > 0.66 ? 'healthy' : pct > 0.25 ? 'hurt' : 'critical';
}

/** A vital part (head, torso) under this share of its maximum is what kills: the HUD's life bars pulse below it. */
export const VITAL_LOW = 0.35;

/** Whether a life bar should warn: the part still works, and is under `VITAL_LOW` of its maximum (or at 0). */
export function vitalLow(p: Pick<ViewPart, 'hp' | 'maxHp' | 'condition'>): boolean {
  if (p.condition === 'severed' || p.maxHp <= 0) return true;
  return Math.max(0, p.hp) / p.maxHp < VITAL_LOW;
}

const PART_STATE_WORD: Record<PartState, string> = { healthy: '', hurt: 'hurt', critical: 'critical', mangled: 'mangled', severed: 'severed', deathsdoor: 'ruined' };

/** "Left claw 0/3 — mangled". HP never reads above its maximum. */
export function partLine(p: ViewPart, name = title(p.name)): string {
  const word = PART_STATE_WORD[partState(p)];
  if (p.condition === 'severed') return `${name} — severed`;
  return `${name} ${Math.max(0, Math.min(p.hp, p.maxHp))}/${p.maxHp}${word ? ` — ${word}` : ''}`;
}

export const INTENT_WORD: Record<Intent['kind'], string> = {
  attack: 'Attack',
  heavy: 'Heavy blow',
  debuff: 'Curse',
  stress: 'Terror',
  buff: 'Rite',
  heal: 'Mending',
  summon: 'Summons',
  guard: 'Guard',
  unknown: 'Unknown',
};

/** "Ghoul Claw → you" · "Bone Mend → the crypt acolyte" · "Swarm Overrun → you ×3". */
export function intentLine(intent: Intent, self: Pick<ViewCombatant, 'id'>, nameOf: (id: string) => string | undefined): string {
  const counts = new Map<string, number>();
  for (const id of intent.targets) counts.set(id, (counts.get(id) ?? 0) + 1);
  const who = [...counts.entries()].map(([id, n]) => {
    const label = id === self.id ? 'itself' : id === 'hero' ? 'you' : (nameOf(id) ?? 'someone');
    return n > 1 ? `${label} ×${n}` : label;
  });
  return `${skillName(intent.skillId)}${who.length ? ` → ${who.join(', ')}` : ''}`;
}

export function lightBandOf(light: number): LightBand {
  for (const band of LIGHT_BANDS) if (light >= LIGHT_BAND_MIN[band]) return band;
  return 'pitch_black';
}

export const LIGHT_BAND_LABEL: Record<LightBand, string> = { radiant: 'Radiant', dim: 'Dim', shadowy: 'Shadowy', dark: 'Dark', pitch_black: 'Pitch black' };

export const LIGHT_BAND_NOTE: Record<LightBand, string> = {
  radiant: 'The torch burns high. Nothing hides.',
  dim: 'Enough light to fight by.',
  shadowy: 'Enemies hit harder and truer in the gloom.',
  dark: 'The dark gnaws: stress every turn, enemies emboldened, richer spoils.',
  pitch_black: 'Blind fighting. Stress mounts fast; the dead see well.',
};

/** "Rule 3: when my HP is below 35% → use Blood Vial from the belt" · "No rule matched → Slash". */
export function ruleLine(fired: RuleFired | null, tactics: readonly TacticRule[]): { label: string; text: string } | null {
  if (!fired) return null;
  if (fired.index < 0) return { label: 'Fallback', text: 'no rule matched: best weapon skill' };
  const rule = tactics[fired.index] ?? tactics.find((r) => r.id === fired.ruleId);
  if (!rule) return { label: `Rule ${fired.index + 1}`, text: '' };
  const conds = rule.when.filter((c) => c.kind !== 'always');
  const when = conds.length === 0 ? 'always' : `when ${conds.map(describeCondition).join(' and ')}`;
  return { label: `Rule ${fired.index + 1}`, text: `${when} → ${describeAction(rule.do, { skill: skillName, spell: spellName })}` };
}

export const REQUIREMENT_TEXT: Record<SpellRequirementKind, string> = {
  attribute: 'your attributes are too low',
  sight: 'you cannot see to read it',
  freeHand: 'you need a free hand',
  bothArms: 'you need both arms',
  catalyst: 'you need a catalyst in the off hand',
  stress: 'your mind is not in the state it asks for',
  blood: 'you have no blood left to pay with',
  corpse: 'there is no corpse on the field',
};

/** Why a prepared spell cannot be cast now; '' when it can. */
export function spellBlock(opts: { failed: readonly SpellRequirementKind[]; charges: number | null; cooldown: number; essence: number; cost: number }): string {
  if (opts.charges !== null && opts.charges <= 0) return 'No charges left.';
  if (opts.cooldown > 0) return `Ready in ${opts.cooldown} turn${opts.cooldown === 1 ? '' : 's'}.`;
  if (opts.failed.length > 0) return `Cannot cast: ${opts.failed.map((k) => REQUIREMENT_TEXT[k] ?? k).join('; ')}.`;
  if (opts.cost > opts.essence) return `Needs ${opts.cost} essence (you have ${opts.essence}).`;
  return '';
}

/**
 * Why a scroll in a slot beyond the hero's current count cannot be cast, when nothing in the hero's own state
 * names the cause (`open` = slots the mind still holds, `causes` = what is known to weigh on it in this fight).
 */
export function sealedReason(open: number, causes: readonly string[] = []): string {
  const why = causes.length ? causes.join(', ') : 'something in this fight dulls your mind';
  return `Sealed: only ${open} scroll slot${open === 1 ? '' : 's'} now (${why}). The scroll stays but cannot be cast; it unseals when the stat recovers.`;
}

export function commandLine(cmd: CombatCommand, belt: (slot: number) => string | undefined, scroll: (slot: number) => string | undefined): string {
  switch (cmd.kind) {
    case 'flee':
      return 'Flee';
    case 'useBeltItem':
      return belt(cmd.slot) ?? `Belt ${cmd.slot + 1}`;
    case 'castScroll':
      return scroll(cmd.slot) ?? `Scroll ${cmd.slot + 1}`;
    case 'setTactics':
      return 'New tactics';
    case 'cancel':
      return 'Cancel';
  }
}

export function mindLine(affliction: string | null, virtue: string | null): { name: string; text: string; kind: 'affliction' | 'virtue' } | null {
  if (affliction) {
    const def = getAfflictionDef(affliction as Parameters<typeof getAfflictionDef>[0]);
    return { name: def.name, text: def.description, kind: 'affliction' };
  }
  if (virtue) {
    const def = getVirtueDef(virtue as Parameters<typeof getVirtueDef>[0]);
    return { name: def.name, text: def.description, kind: 'virtue' };
  }
  return null;
}

/** Banner words for ids ("paranoid" → "Paranoid"). */
export function bannerText(tone: BannerTone, text: string): string {
  if (tone === 'affliction' || tone === 'virtue') return mindLine(tone === 'affliction' ? text : null, tone === 'virtue' ? text : null)?.name ?? title(text);
  return text;
}

/**
 * The tag beside the turn counter for "the dark loses patience" (R5), readable without a hover:
 * - shortly before: "PATIENCE" and one pip per hero turn left (no number: the counter beside it counts everybody's
 *   actions, and two turn units side by side would read as one);
 * - once it runs: what it does, "ALL BLOWS +30%".
 */
export function escalationTag(e: Escalation | null): { state: 'active' | 'soon'; label: string; left: number; of: number; title: string; note: string } | null {
  if (!e) return null;
  const pct = Math.round(e.damageBonus * 100);
  if (e.active) {
    return {
      state: 'active',
      label: `All blows +${pct}%`,
      left: 0,
      of: ESCALATION_WARN_TURNS,
      title: 'The dark loses patience',
      note: `Every blow lands ${pct}% harder, yours and theirs, and harder still with each of your turns.${e.regenStopped ? ' Nothing regenerates; vials and spells still mend.' : ''}`,
    };
  }
  const left = e.startsAtTurn - e.heroTurn;
  if (left < 1 || left > ESCALATION_WARN_TURNS) return null;
  return {
    state: 'soon',
    label: 'Patience',
    left,
    of: ESCALATION_WARN_TURNS,
    title: 'The dark grows restless',
    note: `In ${left} of your own turns (your ${ordinal(e.startsAtTurn)}) every blow starts to land harder, yours and theirs, and nothing regenerates. End it, or run.`,
  };
}

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${tail}`;
}

/** CSS modifier of a log line. */
export const toneClass = (tone: LogTone | 'system'): string => `bt-log__line--${tone}`;

/** Stress thresholds on the 0–200 bar (GDD §4.3). */
export const STRESS_RESOLVE = 100;
export const STRESS_MAX = 200;

export function stressNote(stress: number, affliction: string | null, virtue: string | null): string {
  if (stress >= STRESS_MAX) return 'The heart gives out.';
  if (affliction || virtue) return `Heart attack at ${STRESS_MAX}.`;
  if (stress >= STRESS_RESOLVE) return 'Resolve was tested.';
  return `Resolve is tested at ${STRESS_RESOLVE}; the heart fails at ${STRESS_MAX}.`;
}
