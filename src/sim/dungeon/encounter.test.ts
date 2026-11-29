import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { DUNGEONS, DUNGEON_BOSSES, MAX_ENEMIES } from '../../data/ids';
import { getDungeon } from '../../data/dungeons';
import { rollEncounter } from './encounter';
import type { EncounterInstance } from '../types';

function ranksOk(enc: EncounterInstance): boolean {
  const ranks = enc.enemies.map((e) => e.rank);
  return ranks.every((r, i) => r === i + 1);
}

describe('rollEncounter', () => {
  it('is deterministic for a seed', () => {
    const a = rollEncounter('ossuary', 2, 'combat', 60, seedRng(7));
    const b = rollEncounter('ossuary', 2, 'combat', 60, seedRng(7));
    expect(a).toEqual(b);
  });

  it('rolls 1–4 dungeon enemies in ranks with level = depth', () => {
    for (const dungeon of DUNGEONS) {
      const def = getDungeon(dungeon);
      for (let seed = 1; seed < 200; seed++) {
        const depth = 1 + (seed % 5);
        const enc = rollEncounter(dungeon, depth, 'combat', 80, seedRng(seed));
        expect(enc.enemies.length).toBeGreaterThanOrEqual(1);
        expect(enc.enemies.length).toBeLessThanOrEqual(MAX_ENEMIES);
        expect(ranksOk(enc)).toBe(true);
        for (const e of enc.enemies) {
          expect([...def.enemies, ...def.elites]).toContain(e.id);
          expect(e.level).toBe(depth);
        }
      }
    }
  });

  it('puts an elite in elite rooms', () => {
    for (let seed = 1; seed < 50; seed++) {
      const enc = rollEncounter('crimson_cathedral', 2, 'elite', 80, seedRng(seed));
      expect(enc.enemies.some((e) => e.id === 'executioner')).toBe(true);
      const abbey = rollEncounter('drowned_abbey', 1 + (seed % 5), 'elite', 80, seedRng(seed));
      expect(abbey.enemies.some((e) => e.id === 'eel_horror')).toBe(true);
    }
  });

  it('picks the level boss, cycling for endless depths', () => {
    for (const dungeon of DUNGEONS) {
      for (let depth = 1; depth <= 7; depth++) {
        const enc = rollEncounter(dungeon, depth, 'boss', 0, seedRng(depth));
        const bosses: readonly string[] = DUNGEON_BOSSES[dungeon];
        const boss = bosses[(depth - 1) % bosses.length];
        expect(enc.enemies.some((e) => e.id === boss)).toBe(true);
        expect(enc.enemies.find((e) => e.id === boss)?.level).toBe(depth);
      }
    }
  });

  it('gets more dangerous in the dark', () => {
    let bright = 0;
    let dark = 0;
    let brightLevels = 0;
    let darkLevels = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const a = rollEncounter('ossuary', 1, 'combat', 100, seedRng(seed));
      const b = rollEncounter('ossuary', 1, 'combat', 0, seedRng(seed));
      bright += a.enemies.length;
      dark += b.enemies.length;
      brightLevels += a.enemies.reduce((s, e) => s + e.level, 0) / a.enemies.length;
      darkLevels += b.enemies.reduce((s, e) => s + e.level, 0) / b.enemies.length;
    }
    expect(dark).toBeGreaterThan(bright);
    expect(darkLevels).toBeGreaterThan(brightLevels);
  });
});

describe('bossOf', () => {
  it('finds the boss among its escort', async () => {
    const { bossOf } = await import('./enemy-data');
    expect(bossOf({ enemies: [{ id: 'blood_cultist' }, { id: 'bleeding_saint' }] })).toBe('bleeding_saint');
    expect(bossOf({ enemies: [{ id: 'ghoul' }] })).toBe('ghoul');
  });
});
