import { describe, expect, it } from 'vitest';
import { SPELL_REQUIREMENT_KINDS, STATUSES } from '../../data/ids';
import { defaultTactics, getSkill, getStatusDef } from '../../data/skills';
import type { ViewPart } from '../../render/scenes/battle';
import type { Intent, TacticRule } from '../../sim/types';
import {
  INTENT_WORD,
  LIGHT_BAND_LABEL,
  REQUIREMENT_TEXT,
  commandLine,
  escalationTag,
  intentLine,
  lightBandOf,
  mindLine,
  partLine,
  partState,
  VITAL_LOW,
  vitalLow,
  ruleLine,
  sealedReason,
  spellBlock,
  statusBadge,
  statusLine,
  statusName,
  stressNote,
} from './text';

const part = (over: Partial<ViewPart>): ViewPart => ({ id: 'armL', role: 'arm', name: 'left claw', hp: 3, maxHp: 3, condition: 'ok', vital: false, ...over });

describe('battle HUD words', () => {
  it('names every status and tells how long it lasts', () => {
    for (const status of STATUSES) expect(statusName({ status }).length).toBeGreaterThan(2);
    expect(statusName({ status: 'bleed', severity: 'heavy' })).toBe(`Heavy ${getStatusDef('bleed').name.toLowerCase()}`);
    expect(statusLine({ status: 'guard', duration: 1, stacks: 1 })).toBe(`${getStatusDef('guard').name} — 1 turn`);
    expect(statusLine({ status: 'burn', duration: 3, stacks: 2 })).toMatch(/×2 — 3 turns$/);
    expect(statusLine({ status: 'bleed', severity: 'heavy', duration: -1, stacks: 1 })).toMatch(/^Heavy .* — until treated$/);
    expect(statusLine({ status: 'marked', duration: -1, stacks: 1 })).toMatch(/ — until the fight ends$/);
    expect(statusBadge({ status: 'burn', duration: 3, stacks: 2 })).toBe('3');
    expect(statusBadge({ status: 'blight', duration: -1, stacks: 3 })).toBe('×3');
    expect(statusBadge({ status: 'bleed', duration: -1, stacks: 1 })).toBe('');
  });

  it('grades a part from sound to gone, the scale of the body diagram', () => {
    expect(partState(part({ hp: 3 }))).toBe('healthy');
    expect(partState(part({ hp: 2, maxHp: 4 }))).toBe('hurt');
    expect(partState(part({ hp: 1, maxHp: 8 }))).toBe('critical');
    expect(partState(part({ hp: 0 }))).toBe('mangled');
    expect(partState(part({ hp: 0, vital: true }))).toBe('deathsdoor');
    expect(partState(part({ hp: 0, condition: 'mangled' }))).toBe('mangled');
    expect(partState(part({ hp: 0, condition: 'severed' }))).toBe('severed');
    // the life bars warn under 35% of a vital part, wherever the whole body stands
    expect(vitalLow(part({ hp: 13, maxHp: 39, vital: true }))).toBe(true);
    expect(vitalLow(part({ hp: 14, maxHp: 39, vital: true }))).toBe(false);
    expect(vitalLow(part({ hp: 0, maxHp: 13, vital: true }))).toBe(true);
    expect(vitalLow(part({ hp: 13, maxHp: 13, vital: true }))).toBe(false);
    expect(VITAL_LOW).toBe(0.35);
    expect(partLine(part({ hp: 0, condition: 'mangled' }))).toBe('Left Claw 0/3 — mangled');
    expect(partLine(part({ condition: 'severed', hp: 0 }))).toBe('Left Claw — severed');
    // HP above a lowered maximum is never shown as such
    expect(partLine(part({ hp: 13, maxHp: 12 }), 'Head')).toBe('Head 12/12');
  });

  it('says what an enemy is about to do and to whom', () => {
    const names: Record<string, string> = { e2: 'crypt acolyte' };
    const line = (intent: Intent, self = 'e1'): string => intentLine(intent, { id: self }, (id) => names[id]);
    expect(line({ skillId: 'enemy_ghoul_claw', targets: ['hero'], kind: 'attack' })).toBe(`${getSkill('enemy_ghoul_claw').name} → you`);
    expect(line({ skillId: 'enemy_swarm_overrun', targets: ['hero', 'hero', 'hero'], kind: 'attack' })).toMatch(/→ you ×3$/);
    expect(line({ skillId: 'enemy_bone_mend', targets: ['e2'], kind: 'heal' })).toMatch(/→ crypt acolyte$/);
    expect(line({ skillId: 'enemy_shield_wall', targets: ['e1'], kind: 'guard' })).toMatch(/→ itself$/);
    for (const kind of Object.keys(INTENT_WORD)) expect(INTENT_WORD[kind as Intent['kind']].length).toBeGreaterThan(2);
  });

  it('light bands follow GDD §9.1', () => {
    expect([100, 76, 75, 51, 50, 26, 25, 1, 0].map(lightBandOf)).toEqual(['radiant', 'radiant', 'dim', 'dim', 'shadowy', 'shadowy', 'dark', 'dark', 'pitch_black']);
    expect(LIGHT_BAND_LABEL.pitch_black).toBe('Pitch black');
  });

  it('spells out the tactic rule that fired', () => {
    // its own rules: what the default lists hold is sim-combat's to change
    const tactics: TacticRule[] = [
      { id: 'r1', enabled: true, when: [{ kind: 'always' }], do: { kind: 'defend' } },
      { id: 'r2', enabled: true, when: [{ kind: 'selfHpPct', op: 'lt', value: 35 }], do: { kind: 'item', baseId: 'blood_vial' } },
    ];
    expect(ruleLine(null, tactics)).toBeNull();
    expect(ruleLine({ index: -1, ruleId: null, turn: 3 }, tactics)).toEqual({ label: 'Fallback', text: 'no rule matched: best weapon skill' });
    const line = ruleLine({ index: 1, ruleId: 'r2', turn: 3 }, tactics);
    expect(line?.label).toBe('Rule 2');
    expect(line?.text).toMatch(/^when .*HP.*35.* → use Blood Vial from the belt$/);
    expect(ruleLine({ index: 0, ruleId: 'r1', turn: 3 }, tactics)?.text).toMatch(/^always → \w/);
    // every default rule of every origin reads as a sentence
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      defaultTactics(origin).forEach((rule, index) => {
        const text = ruleLine({ index, ruleId: rule.id, turn: 1 }, defaultTactics(origin))?.text ?? '';
        expect(text).toMatch(/^(always|when .+) → \w/);
        expect(text).not.toMatch(/undefined|\[object/);
      });
    }
  });

  it('tags the escalation: a fuse of the hero\'s own turns, then what it does', () => {
    const at = (heroTurn: number, bonus = 0) => ({ active: bonus > 0, damageBonus: bonus, startsAtTurn: 20, heroTurn, regenStopped: bonus > 0 });
    expect(escalationTag(null)).toBeNull();
    expect(escalationTag(at(1))).toBeNull();
    expect(escalationTag(at(14))).toBeNull();
    // no number beside the turn counter (which counts everybody's actions): pips
    expect(escalationTag(at(15))).toMatchObject({ state: 'soon', label: 'Patience', left: 5, of: 5 });
    expect(escalationTag(at(19))).toMatchObject({ state: 'soon', label: 'Patience', left: 1 });
    expect(escalationTag(at(19))?.label).not.toMatch(/\d/);
    expect(escalationTag(at(19))?.note).toMatch(/^In 1 of your own turns every blow/);
    expect(escalationTag(at(19))?.note).not.toMatch(/\d\d/);
    expect(escalationTag(at(20, 0.1))).toMatchObject({ state: 'active', label: 'All blows +10%', title: 'The dark loses patience' });
    expect(escalationTag(at(23, 0.4))?.label).toBe('All blows +40%');
    expect(escalationTag(at(23, 0.4))?.note).toMatch(/40% harder.*creatures no longer heal; you still can/);
    // the start is the sim's (it differs by the kind of fight): nothing here assumes the 20th turn
    expect(escalationTag({ active: false, damageBonus: 0, startsAtTurn: 10, heroTurn: 6, regenStopped: false })).toMatchObject({ state: 'soon', left: 4 });
    expect(escalationTag({ active: true, damageBonus: 0.25, startsAtTurn: 10, heroTurn: 10, regenStopped: true })?.label).toBe('All blows +25%');
    expect(escalationTag(at(22, 0.30000000000000004))?.label).toBe('All blows +30%');
  });

  it('gives the reason a prepared spell cannot be cast', () => {
    for (const kind of SPELL_REQUIREMENT_KINDS) expect(REQUIREMENT_TEXT[kind].length).toBeGreaterThan(8);
    const ok = { failed: [], charges: 2, cooldown: 0, essence: 20, cost: 0 } as const;
    expect(spellBlock(ok)).toBe('');
    expect(spellBlock({ ...ok, charges: 0 })).toBe('No charges left.');
    expect(spellBlock({ ...ok, charges: null, cooldown: 2 })).toBe('Ready in 2 turns.');
    expect(spellBlock({ ...ok, failed: ['sight', 'corpse'] })).toBe('Cannot cast: you cannot see to read it; there is no corpse on the field.');
    expect(spellBlock({ ...ok, charges: null, cost: 24 })).toBe('Needs 24 essence (you have 20).');
    expect(sealedReason(1)).toMatch(/^Sealed: only 1 scroll slot now \(something in this fight/);
    expect(sealedReason(0, ['Hex of Fog'])).toMatch(/^Sealed: only 0 scroll slots now \(Hex of Fog\)/);
  });

  it('names orders, minds and the state of the nerves', () => {
    expect(commandLine({ kind: 'useBeltItem', slot: 1 }, () => 'Blood Vial', () => undefined)).toBe('Blood Vial');
    expect(commandLine({ kind: 'castScroll', slot: 0 }, () => undefined, () => undefined)).toBe('Scroll 1');
    expect(commandLine({ kind: 'flee' }, () => undefined, () => undefined)).toBe('Flee');
    expect(mindLine(null, null)).toBeNull();
    expect(mindLine('paranoid', null)).toMatchObject({ kind: 'affliction', name: 'Paranoid' });
    expect(mindLine(null, 'stalwart')).toMatchObject({ kind: 'virtue', name: 'Stalwart' });
    expect(stressNote(20, null, null)).toMatch(/100.*200/);
    expect(stressNote(120, 'paranoid', null)).toMatch(/200/);
  });
});
