/**
 * The combat log: voice, grammar, coverage, and that wording never touches the fight's rng.
 */
import { describe, expect, it } from 'vitest';
import { ENEMY_DEFS } from '../../data/enemies';
import { SKILLS } from '../../data/skills';
import { SPELL_DEFS } from '../../data/spells';
import type { LogTone } from '../types';
import { simulateFight } from './index';
import * as P from './prose';
import { fill, nameOf, possessiveOf } from './prose';
import { describeGroup } from './turn';
import { encounterOf, eventsOf, logText, makeHero, startFight } from './testkit';

describe('voice', () => {
  it('the hero is "you", creatures are "the ghoul", bosses keep their names, summons are yours', () => {
    const t = startFight('templar', ['ghoul', 'bone_warden']);
    const [ghoul, warden] = t.enemies;
    expect(nameOf(t.heroC)).toBe('you');
    expect(possessiveOf(t.heroC)).toBe('your');
    expect(nameOf(ghoul!)).toBe('the ghoul');
    expect(possessiveOf(ghoul!)).toBe("the ghoul's");
    expect(nameOf(warden!)).toBe('the Bone Warden');
    const vicar = startFight('templar', ['vicar_sanguis']).enemies[0]!;
    expect(nameOf(vicar)).toBe('Vicar Sanguis');
    expect(possessiveOf(vicar)).toBe("Vicar Sanguis'");
    const thrall = { ...ghoul!, side: 'hero' as const, kind: 'summon' as const, name: 'Bone Thrall' };
    expect(nameOf(thrall)).toBe('your bone thrall');
  });

  it('fills tokens and capitalises sentences', () => {
    const t = startFight('templar', ['ghoul']);
    const ghoul = t.enemies[0]!;
    expect(fill("{actor's} claws open {target's} {part}.", { actor: ghoul, target: t.heroC, part: 'left eye' })).toBe("The ghoul's claws open your left eye.");
    expect(fill('{actor} slash {target} across the {part}. it bleeds.', { actor: t.heroC, target: ghoul, part: 'chest' })).toBe('You slash the ghoul across the chest. It bleeds.');
    expect(fill('{name}. {target} dies.', { name: 'the end', target: ghoul })).toBe('The end. The ghoul dies.');
  });

  it('describes who stands in the way', () => {
    const group = (ids: Parameters<typeof startFight>[1]): string => describeGroup(startFight('templar', ids).enemies);
    expect(group(['ghoul'])).toBe('a ghoul');
    expect(group(['skeleton_soldier', 'skeleton_soldier'])).toBe('two skeleton soldiers');
    expect(group(['ghoul', 'bone_rat_swarm', 'bone_rat_swarm'])).toBe('a ghoul and two bone rat swarms');
    expect(group(['executioner'])).toBe('an executioner');
    expect(group(['bone_warden'])).toBe('the Bone Warden');
    expect(group(['skeleton_soldier', 'skeleton_archer', 'crypt_acolyte'])).toBe('a skeleton soldier, a skeleton archer and a crypt acolyte');
  });
});

describe('templates', () => {
  it('every pool and every skill / spell line uses known tokens only', () => {
    const lines: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') lines.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    for (const [key, value] of Object.entries(P)) if (key === key.toUpperCase() && typeof value === 'object') walk(value);
    for (const s of SKILLS) walk(s.log ?? []);
    for (const s of SPELL_DEFS) walk(s.log ?? []);
    for (const d of ENEMY_DEFS) for (const p of d.phases ?? []) lines.push(p.text);
    expect(lines.length).toBeGreaterThan(400);
    for (const line of lines) {
      expect(line.length, line).toBeGreaterThan(2);
      expect(line.replace(/\{(actor|actor's|target|target's|part|name)\}/g, ''), line).not.toMatch(/[{}]/);
    }
  });
});

describe('the log of a fight', () => {
  it('tells every beat: attacks, wounds, deaths, statuses, stress, the end', () => {
    const tones = new Set<LogTone>();
    let lines = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const origin = (['templar', 'hunter', 'occultist', 'gravedigger'] as const)[seed % 4]!;
      const foes = seed % 3 === 0 ? (['grave_knight', 'crypt_acolyte'] as const) : seed % 3 === 1 ? (['ghoul', 'bone_rat_swarm', 'skeleton_archer'] as const) : (['blood_cultist', 'beast_hound', 'crimson_priest'] as const);
      const r = simulateFight(makeHero(origin), encounterOf(foes, seed % 5 === 0 ? 3 : 1), seed, { keepEvents: true, context: { light: seed % 4 === 0 ? 0 : 100 } });
      const events = r.events!;
      for (const e of eventsOf(events, 'log')) {
        tones.add(e.tone);
        lines += 1;
        expect(e.text, e.text).toMatch(/^["'A-Z]/);
        expect(e.text, e.text).not.toMatch(/[{}]|undefined|NaN|  /);
        expect(e.text, e.text).toMatch(/[.!?"…]$/);
      }
      // Every hit, death, wound and dismemberment has a line right after it.
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!;
        if (e.type === 'hit' && e.actor !== e.target) expect(events[i + 1]?.type, `after hit in seed ${seed}`).toBe('log');
        if (e.type === 'death') expect(events.slice(i + 1, i + 3).some((x) => x.type === 'log') || events.slice(Math.max(0, i - 6), i).some((x) => x.type === 'log' && (x.tone === 'gore' || x.tone === 'death'))).toBe(true);
        if (e.type === 'dismember') expect(events.slice(i + 1, i + 4).some((x) => x.type === 'log' && x.tone === 'gore')).toBe(true);
      }
      expect(logText(events)[0]).toMatch(/You face|Out of the dark|In your way/);
    }
    expect(lines).toBeGreaterThan(1500);
    for (const tone of ['info', 'hit', 'crit', 'miss', 'gore', 'wound', 'status', 'stress', 'heal', 'death'] as const) expect(tones.has(tone), tone).toBe(true);
  });

  it('varies by seed, and wording never changes an outcome', () => {
    const hero = makeHero('templar');
    const enc = encounterOf(['ghoul', 'skeleton_soldier']);
    const texts = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) for (const line of logText(simulateFight(hero, enc, seed, { keepEvents: true }).events!)) texts.add(line);
    expect(texts.size).toBeGreaterThan(60);
    // The same fight twice says the same words.
    expect(logText(simulateFight(hero, enc, 5, { keepEvents: true }).events!)).toEqual(logText(simulateFight(hero, enc, 5, { keepEvents: true }).events!));
    // Emptying every prose pool leaves every non-log event exactly as it was: the log draws no numbers.
    const before = simulateFight(hero, enc, 9, { keepEvents: true }).events!.filter((e) => e.type !== 'log');
    const pools: string[][] = [];
    const collect = (v: unknown): void => {
      if (Array.isArray(v) && v.every((x) => typeof x === 'string')) pools.push(v as string[]);
      else if (v && typeof v === 'object' && !Array.isArray(v)) Object.values(v).forEach(collect);
    };
    for (const [key, value] of Object.entries(P)) if (key === key.toUpperCase() && typeof value === 'object') collect(value);
    const saved = pools.map((p) => p.slice());
    try {
      for (const p of pools) p.length = Math.min(p.length, 1);
      const after = simulateFight(hero, enc, 9, { keepEvents: true }).events!.filter((e) => e.type !== 'log');
      expect(after).toEqual(before);
    } finally {
      pools.forEach((p, i) => p.splice(0, p.length, ...(saved[i] as string[])));
    }
  });

  it('boss transformations speak with the text of the phase', () => {
    const t = startFight(makeHero('templar', { level: 8 }), ['vicar_sanguis'], { seed: 3, context: { canFlee: false } });
    const all = t.run(400);
    const change = eventsOf(all, 'phaseChange')[0];
    if (change) expect(eventsOf(all, 'log').some((e) => e.tone === 'boss' && e.text === change.text)).toBe(true);
  });
});
