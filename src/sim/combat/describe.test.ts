/**
 * describeSpell / describeSkill: every spell in both forms and every skill has a readable description; with a
 * hero the numbers are his and every requirement says whether he meets it.
 */
import { describe, expect, it } from 'vitest';
import { SPELLS } from '../../data/ids';
import { SKILLS } from '../../data/skills';
import { getSpell } from '../../data/spells';
import { checkSpellRequirements, describeSkill, describeSpell } from './index';
import { addWound } from '../body';
import { genContext, makeHero } from './testkit';

const texts = (d: { lines: { kind: string; text: string }[] }, kind: string): string[] => d.lines.filter((l) => l.kind === kind).map((l) => l.text);

describe('describeSpell', () => {
  it('every spell, as scroll and as tome: name, effects, a target, a cost, clean text', () => {
    for (const id of SPELLS) {
      for (const form of ['scroll', 'tome'] as const) {
        const d = describeSpell(id, form);
        expect(d.name, id).toBe(getSpell(id).name);
        expect(d.summary.length, id).toBeGreaterThan(10);
        expect(texts(d, 'effect').length, `${id} effects`).toBeGreaterThan(0);
        expect(texts(d, 'target'), `${id} target`).toHaveLength(1);
        expect(texts(d, 'cost').length, `${id} ${form} cost`).toBeGreaterThan(0);
        for (const l of d.lines) {
          expect(l.text, `${id}: ${l.text}`).not.toMatch(/undefined|NaN|\[object|^\s*$/);
          expect(l.met, `${id}: no hero, no verdict`).toBeUndefined();
        }
        // The same call gives the same answer (pure).
        expect(describeSpell(id, form)).toEqual(d);
      }
    }
  });

  it('a scroll counts charges, a tome costs essence and cools down; requirements are in words', () => {
    const scroll = describeSpell('ember_volley', 'scroll');
    expect(texts(scroll, 'cost')).toEqual(['One charge per cast (3 when found); the scroll crumbles at none']);
    expect(texts(scroll, 'target')).toEqual(['3 hits on random enemies in any rank']);
    expect(texts(scroll, 'effect')[0]).toBe('2–4 + 0.1× Intellect fire damage');
    expect(texts(scroll, 'requirement')).toEqual(['Sight (not blind)']);
    const tome = describeSpell('ember_volley', 'tome');
    expect(texts(tome, 'cost')).toEqual(['A tome: unlimited casts', '15 essence', 'Cooldown 2 turns']);
    expect(texts(tome, 'requirement')).toEqual(['Intellect 13 or more', 'Sight (not blind)']);
    expect(texts(describeSpell('sanguine_lance', 'scroll'), 'cost').some((t) => t.includes('HP from the torso'))).toBe(true);
    expect(texts(describeSpell('whispers_of_the_void', 'scroll'), 'requirement')).toEqual(['Stress 100 or more']);
    expect(texts(describeSpell('bone_thrall', 'tome'), 'requirement')).toContain('A corpse on the field');
  });

  it('with a hero: his numbers, and every requirement and payable cost says whether he meets it', () => {
    const occultist = makeHero('occultist');
    const templar = makeHero('templar');
    const mine = describeSpell('ember_volley', 'tome', occultist);
    // 2–4 + 0.1 × INT 14, times his spell power: more than the bare 2–4.
    const [lo, hi] = (/^(\d+)–(\d+) fire damage$/.exec(texts(mine, 'effect')[0]!) ?? []).slice(1).map(Number);
    expect(lo).toBeGreaterThan(3);
    expect(hi).toBeGreaterThan(lo!);
    expect(mine.lines.filter((l) => l.kind === 'requirement').map((l) => [l.text, l.met])).toEqual([['Intellect 13 or more', true], ['Sight (not blind)', true]]);
    expect(mine.lines.find((l) => l.text === '15 essence')?.met).toBe(true);
    const his = describeSpell('pyre', 'tome', templar);
    expect(his.lines.filter((l) => l.kind === 'requirement').map((l) => [l.text, l.met])).toEqual([['Intellect 15 or more', false], ['Sight (not blind)', true], ['A catalyst in the off hand', false]]);
    // The verdicts are the ones checkSpellRequirements gives.
    for (const id of SPELLS) {
      for (const form of ['scroll', 'tome'] as const) {
        for (const hero of [occultist, templar]) {
          const d = describeSpell(id, form, hero);
          const unmet = d.lines.some((l) => l.met === false);
          expect(unmet, `${id} ${form} ${hero.origin}`).toBe(!checkSpellRequirements(hero, id, form).ok);
        }
      }
    }
    occultist.essence = 3;
    expect(describeSpell('ember_volley', 'tome', occultist).lines.find((l) => l.text === '15 essence')?.met).toBe(false);
  });
});

describe('describeSkill', () => {
  it('every skill of the registry, hero and enemy, describes itself in clean text', () => {
    for (const skill of SKILLS) {
      const d = describeSkill(skill.id);
      expect(d.name, skill.id).toBe(skill.name);
      expect(texts(d, 'target'), skill.id).toHaveLength(1);
      // (`flee` and `defend`-like basics may be a target line and nothing else.)
      expect(d.lines.length, skill.id).toBeGreaterThan(0);
      for (const l of d.lines) expect(l.text, `${skill.id}: ${l.text}`).not.toMatch(/undefined|NaN|\[object|^\s*$/);
    }
  });

  it('weapon skills: the formula without a hero, his weapon and strength with one; costs and reach in words', () => {
    expect(texts(describeSkill('slash'), 'effect')[0]).toMatch(/^[\d.]+× weapon damage$/);
    expect(texts(describeSkill('lunge'), 'effect')[0]).toMatch(/^[\d.]+× weapon pierce damage; ignores 25% of armour$/);
    const templar = makeHero('templar');
    const slash = describeSkill('slash', templar);
    const [lo, hi] = (/^(\d+)–(\d+) slash damage$/.exec(texts(slash, 'effect')[0]!) ?? []).slice(1).map(Number);
    // A longsword is 6–10; a templar's Strength adds to it.
    expect(lo).toBeGreaterThanOrEqual(6);
    expect(hi).toBeGreaterThan(10);
    expect(texts(slash, 'target')).toEqual(['One enemy in rank 1']);
    expect(texts(describeSkill('lunge'), 'target')).toEqual(['One enemy in ranks 1–2']);
    const shot = describeSkill('point_blank', makeHero('hunter'));
    expect(texts(shot, 'cost')).toEqual(['1 × Quicksilver Bullets from the belt', 'Cooldown 3 turns']);
    expect(texts(shot, 'effect').some((t) => t.startsWith('Throws the target back 1 rank'))).toBe(true);
    expect(texts(describeSkill('riposte_stance'), 'target')).toEqual(['Yourself']);
    expect(texts(describeSkill('shoot'), 'effect')).toContain('Staggers: the target loses 25% of a turn (50%)');
  });
});
describe('tooltips tell the truth about real loadouts (rev-sim #809)', () => {
  it('a heavy bleed that runs until treated says so; a fight-long status says "until the fight ends"', () => {
    const heavy = SKILLS.find((sk) => sk.source !== 'enemy' && sk.effects.some((e) => e.kind === 'status' && e.status === 'bleed' && e.severity === 'heavy' && e.duration === -1));
    expect(heavy, 'a hero skill with a lasting heavy bleed').toBeDefined();
    const line = texts(describeSkill(heavy!.id), 'effect').find((t) => t.startsWith('Heavy Bleeding'))!;
    expect(line).toContain('until it is treated (it outlasts the fight)');
    expect(line).not.toContain('until the fight ends');
    // No description promises a persistent ailment will end with the fight.
    for (const skill of SKILLS) {
      for (const e of skill.effects) {
        if (e.kind !== 'status' || e.duration !== -1) continue;
        const all = texts(describeSkill(skill.id), 'effect').join(' | ');
        if (e.status === 'bleed' || e.status === 'blight') expect(all, skill.id).toContain('until it is treated');
        else expect(all, skill.id).toContain('until the fight ends');
      }
    }
  });

  it('blood_magic: a rune skill costs torso HP, not essence, and says whether the torso can pay', () => {
    const hero = makeHero('hunter');
    hero.inventory.equipment.mainHand!.sockets = ['rune_flame'];
    const plain = describeSkill('ember_strike', hero);
    expect(plain.lines.filter((l) => l.kind === 'cost').map((l) => [l.text, l.met])).toEqual([['12 essence', true], ['Cooldown 3 turns', undefined]]);
    hero.tree.allocated.push('blood_magic');
    const bloody = describeSkill('ember_strike', hero);
    expect(bloody.lines.filter((l) => l.kind === 'cost').map((l) => [l.text, l.met])).toEqual([['12 HP from the torso (blood price)', true], ['Cooldown 3 turns', undefined]]);
    hero.body.parts.torso.hp = 5;
    expect(describeSkill('ember_strike', hero).lines.find((l) => l.text.includes('HP from the torso'))?.met).toBe(false);
    // Spells follow the same rule.
    const occ = makeHero('occultist');
    occ.tree.allocated.push('blood_magic');
    expect(texts(describeSpell('ember_volley', 'tome', occ), 'cost')).toEqual(['A tome: unlimited casts', '15 HP from the torso (blood price)', 'Cooldown 2 turns']);
  });

  it('ammunition: met with bullets on the belt, unmet with an empty belt', () => {
    const hunter = makeHero('hunter');
    expect(describeSkill('shoot', hunter).lines.find((l) => l.text.includes('Quicksilver Bullets'))?.met).toBe(true);
    const empty = makeHero('hunter', { unbelt: ['quicksilver_bullets'] });
    expect(describeSkill('shoot', empty).lines.find((l) => l.text.includes('Quicksilver Bullets'))?.met).toBe(false);
    expect(describeSkill('shoot').lines.find((l) => l.text.includes('Quicksilver Bullets'))?.met).toBeUndefined();
  });

  it('a sealed slot is an unmet requirement, exactly when checkSpellRequirements says so', () => {
    // tools' fuzz seed 1: a hunter with one slot, concussed: INT 8, no slot, the scroll stays in index 0.
    const hunter = makeHero('hunter', { scrolls: ['scroll_ember_volley'] });
    expect(describeSpell('ember_volley', 'scroll', hunter).lines.every((l) => l.met !== false)).toBe(true);
    addWound(hunter.body, 'concussion', genContext(4));
    expect(checkSpellRequirements(hunter, 'ember_volley', 'scroll').ok).toBe(false);
    const sealed = describeSpell('ember_volley', 'scroll', hunter);
    expect(sealed.lines.filter((l) => l.met === false).map((l) => l.text)).toEqual(['An open scroll slot (this one is sealed: the mind no longer holds it)']);
    // Per slot: an occultist with the same spell in an open and in a sealed slot.
    const occ = makeHero('occultist', { scrolls: ['scroll_ember_volley', 'scroll_rite_of_mending', 'scroll_ember_volley'] });
    expect(describeSpell('ember_volley', 'scroll', occ).lines.some((l) => l.met === false)).toBe(false);
    expect(describeSpell('ember_volley', 'scroll', occ, 0).lines.some((l) => l.met === false)).toBe(false);
    expect(describeSpell('ember_volley', 'scroll', occ, 2).lines.some((l) => l.met === false)).toBe(true);
    for (const slot of [0, 1, 2]) {
      const item = occ.inventory.scrolls[slot]!;
      const id = item.baseId.replace('scroll_', '') as (typeof SPELLS)[number];
      expect(describeSpell(id, 'scroll', occ, slot).lines.some((l) => l.met === false), `slot ${slot}`).toBe(!checkSpellRequirements(occ, id, 'scroll', undefined, slot).ok);
    }
  });

  it('a heal on oneself is shown as the hero receives it (healingReceived)', () => {
    const occ = makeHero('occultist');
    const base = describeSpell('rite_of_mending', 'scroll', occ);
    const [lo, hi] = (/^Heals (\d+)–(\d+) HP/.exec(texts(base, 'effect')[0]!) ?? []).slice(1).map(Number);
    // An infection cuts healing received by 20%.
    addWound(occ.body, 'infection', genContext(5));
    const cut = describeSpell('rite_of_mending', 'scroll', occ);
    const [lo2, hi2] = (/^Heals (\d+)–(\d+) HP/.exec(texts(cut, 'effect')[0]!) ?? []).slice(1).map(Number);
    expect(lo2).toBe(Math.round(lo! * 0.8));
    expect(hi2).toBe(Math.round(hi! * 0.8));
    // Without a hero it stays the formula.
    expect(texts(describeSpell('rite_of_mending', 'scroll'), 'effect')[0]).toMatch(/^Heals .*Intellect|^Heals \d/);
  });
});
