import { describe, expect, it, vi } from 'vitest';
import { AFFLICTIONS, ATTRIBUTES, CORE_STAT_KEYS, HIRELING_CLASSES, LIGHT_BANDS, RARITIES, STATUSES, STAT_KEYS, TRAUMAS, VIRTUES, WOUNDS } from '../ids';
import { getStatusDef } from '../skills/statuses';
import { TRAUMA_DEFS, WOUND_DEFS } from '../body';
import {
  GLOSSARY,
  afflictionTermId,
  attrTermId,
  escapeMarkup,
  glossaryByCategory,
  linkTerms,
  glossaryEntry,
  modifierMarkup,
  parseGlossaryText,
  parseMarkup,
  plainText,
  searchGlossary,
  statTermId,
  statusTermId,
  stripMarkup,
  term,
  termIds,
  traumaTermId,
  virtueTermId,
  woundTermId,
} from './index';

describe('glossary markup', () => {
  const resolve = (id: string): string | undefined => ({ dodge: 'Dodge', agi: 'Agility' } as Record<string, string>)[id];

  it('parses terms with and without labels between text', () => {
    expect(parseMarkup('Raised by {t:agi} and {t:dodge|evasion}.', { resolve })).toEqual([
      { kind: 'text', text: 'Raised by ' },
      { kind: 'term', id: 'agi', label: 'Agility', known: true },
      { kind: 'text', text: ' and ' },
      { kind: 'term', id: 'dodge', label: 'evasion', known: true },
      { kind: 'text', text: '.' },
    ]);
  });

  it('honours escapes outside and inside labels', () => {
    expect(stripMarkup('a \\{t:dodge\\} b', resolve)).toBe('a {t:dodge} b');
    expect(parseMarkup('{t:dodge|a \\| b \\} c}', { resolve })).toEqual([{ kind: 'term', id: 'dodge', label: 'a | b } c', known: true }]);
    expect(stripMarkup('back\\\\slash')).toBe('back\\slash');
    // escapeMarkup / term round-trip any text
    const nasty = 'odd {t:x} | \\ }';
    expect(stripMarkup(escapeMarkup(nasty))).toBe(nasty);
    expect(parseMarkup(term('dodge', nasty), { resolve })).toEqual([{ kind: 'term', id: 'dodge', label: nasty, known: true }]);
  });

  it('keeps malformed markup as literal text', () => {
    for (const s of ['{t:}', '{t:Dodge}', '{t:dodge', '{t:dodge|}', '{x:dodge}', '{ t:dodge }']) {
      const segs = parseMarkup(s, { resolve });
      expect(segs.every((x) => x.kind === 'text'), s).toBe(true);
    }
    expect(stripMarkup('{t:dodge|a {t:agi} b}', resolve)).toBe('{t:dodge|a Agility b}');
  });

  it('turns unknown ids into plain text and reports them', () => {
    const onUnknown = vi.fn();
    expect(parseMarkup('a {t:night_terrors} b {t:nope|Nope}', { resolve, onUnknown })).toEqual([{ kind: 'text', text: 'a night terrors b Nope' }]);
    expect(onUnknown).toHaveBeenCalledTimes(2);
    expect(onUnknown.mock.calls[0]?.[0]).toBe('night_terrors');
  });

  it('lists the ids of a text', () => {
    expect(termIds('{t:a} x {t:b|B} {t:a}')).toEqual(['a', 'b', 'a']);
  });

  it('nests: a body names terms whose bodies name terms', () => {
    const stat = glossaryEntry('stat_dodge');
    const inner = termIds(stat?.body ?? '');
    expect(inner).toContain('attr_agi');
    const agi = glossaryEntry('attr_agi');
    expect(termIds(agi?.body ?? '')).toContain('stat_dodge');
  });
});

describe('glossary coverage', () => {
  const must = (id: string): void => {
    expect(glossaryEntry(id), id).toBeDefined();
  };

  it('has an entry for every attribute, stat, status, wound, trauma, affliction, virtue', () => {
    for (const a of ATTRIBUTES) must(attrTermId(a));
    for (const k of STAT_KEYS) must(statTermId(k));
    for (const s of STATUSES) must(statusTermId(s));
    for (const w of WOUNDS) must(woundTermId(w));
    for (const t of TRAUMAS) must(traumaTermId(t));
    for (const a of AFFLICTIONS) must(afflictionTermId(a));
    for (const v of VIRTUES) must(virtueTermId(v));
    for (const b of LIGHT_BANDS) must(`light_${b}`);
    for (const r of RARITIES) must(`rarity_${r}`);
    for (const c of HIRELING_CLASSES) must(`hireling_${c}`);
  });

  it('has the ids of the tutorial contract', () => {
    for (const id of ['attr_str', 'attr_agi', 'attr_vit', 'attr_int', 'attr_wil', 'attr_per', 'attr_lck', 'stat_dodge', 'stat_resist_bleed', 'status_drowning'])
      must(id);
    for (const id of ['light', 'hunger', 'stress', 'deaths_door', 'atb', 'ranks', 'tactics', 'belt', 'scroll_slots', 'rarity', 'durability', 'extraction', 'death_debt', 'permadeath', 'company', 'flea_market', 'tree', 'keystone', 'body_parts', 'xp'])
      must(id);
    for (const id of ['stat_layers', 'layer_flat', 'layer_increased', 'layer_more', 'worn', 'broken', 'affixes', 'tags', 'synergies', 'sets', 'scrolls', 'tomes', 'fair_value', 'traumas', 'afflictions', 'virtues', 'resolve', 'eyes'])
      must(id);
  });

  it('snake_cases camelCase keys', () => {
    expect(statTermId('resistBleed')).toBe('stat_resist_bleed');
    expect(statTermId('maxHp')).toBe('stat_max_hp');
    expect(woundTermId('eyeInjured')).toBe('wound_eye_injured');
    expect(woundTermId('deathsDoorRecovery')).toBe('wound_deaths_door_recovery');
    for (const e of GLOSSARY) expect(e.id, e.id).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it('resolves every inline reference and every see link', () => {
    const unknown: string[] = [];
    for (const e of GLOSSARY) {
      parseGlossaryText(e.body, (id) => unknown.push(`${e.id} → ${id}`));
      for (const s of e.see ?? []) if (!glossaryEntry(s)) unknown.push(`${e.id} see ${s}`);
      expect(e.title.trim(), e.id).not.toBe('');
      expect(plainText(e.body).trim().length, e.id).toBeGreaterThan(10);
    }
    expect(unknown).toEqual([]);
  });

  it('derives text from the data so it never drifts', () => {
    expect(glossaryEntry('status_bleed')?.title).toBe(getStatusDef('bleed').name);
    expect(glossaryEntry('status_drowning')?.body).toContain(getStatusDef('drowning').description);
    expect(glossaryEntry('trauma_tremors')?.body).toContain(TRAUMA_DEFS.tremors.description);
    expect(glossaryEntry('wound_sepsis')?.body).toContain(WOUND_DEFS.sepsis.description);
    // attribute lines come from the stat formulas
    expect(plainText(glossaryEntry('attr_vit')?.body ?? '')).toContain('+4 Maximum HP per point');
    expect(plainText(glossaryEntry('stat_dodge')?.body ?? '')).toContain('Agility +1.2% per point above 10');
  });

  it('marks up modifier lines with the stat they name', () => {
    expect(modifierMarkup({ target: 'dodge', kind: 'flat', value: -10 })).toBe('−10% {t:stat_dodge|Dodge}');
    expect(modifierMarkup({ target: 'STR', kind: 'flat', value: 2 })).toBe('+2 {t:attr_str|Strength}');
    expect(stripMarkup(modifierMarkup({ target: 'speed', kind: 'more', value: -25 }))).toBe('25% less Speed');
  });

  it('covers every §3.3 stat and groups by category', () => {
    for (const k of CORE_STAT_KEYS) expect(glossaryEntry(statTermId(k))?.category).toMatch(/stats|resistances/);
    const groups = glossaryByCategory();
    expect(groups.reduce((n, g) => n + g.entries.length, 0)).toBe(GLOSSARY.length);
  });

  it('searches titles, aliases and bodies', () => {
    expect(searchGlossary('dodge')[0]?.id).toBe('stat_dodge');
    expect(searchGlossary('AGI').map((e) => e.id)).toContain('attr_agi');
    expect(searchGlossary('death door').map((e) => e.id)).toContain('deaths_door');
    expect(searchGlossary('zzzz')).toEqual([]);
    expect(searchGlossary('  ').length).toBe(GLOSSARY.length);
  });
});

describe('linkTerms', () => {
  it('links stats, attributes, statuses and concepts in formatter lines', () => {
    expect(linkTerms('+5% dodge')).toBe('+5% {t:stat_dodge|dodge}');
    expect(linkTerms('12% increased Maximum HP')).toBe('12% increased {t:stat_max_hp|Maximum HP}');
    expect(linkTerms('+2 Strength, +10% stress resistance')).toBe('+2 {t:attr_str|Strength}, +10% {t:stat_stress_resist|stress resistance}');
    expect(linkTerms('inflict heavy bleed (2 turns)')).toBe('inflict heavy {t:status_bleed|bleed} (2 turns)');
    expect(linkTerms("at Death's Door: +5 stress")).toBe("at {t:deaths_door|Death's Door}: +5 {t:stress|stress}");
  });

  it('leaves common words and markup-like text alone', () => {
    expect(linkTerms('5–9 slash damage')).toBe('5–9 slash damage');
    expect(linkTerms('light source')).toBe('light source');
    expect(stripMarkup(linkTerms('odd {t:x} text'))).toBe('odd {t:x} text');
    // every produced id resolves
    const unknown: string[] = [];
    parseGlossaryText(linkTerms('+1 Perception, +3% critical chance, 10% reduced Speed, inflict stun, gain guard'), (id) => unknown.push(id));
    expect(unknown).toEqual([]);
  });
});
