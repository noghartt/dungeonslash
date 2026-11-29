import { describe, expect, it } from 'vitest';
import * as ids from './ids';

const lists: [string, readonly (string | number)[]][] = [];
for (const [name, value] of Object.entries(ids as Record<string, unknown>)) {
  if (Array.isArray(value)) lists.push([name, value as (string | number)[]]);
}

describe('canonical ids', () => {
  it('every list is non-empty and has no duplicates', () => {
    expect(lists.length).toBeGreaterThan(50);
    for (const [name, list] of lists) {
      expect(list.length, name).toBeGreaterThan(0);
      expect(new Set(list).size, `${name} has duplicates`).toBe(list.length);
    }
  });

  it('string ids are snake_case, except the GDD camelCase / upper-case keys', () => {
    const camel = new Set([
      'CORE_STAT_KEYS', 'EXTRA_STAT_KEYS', 'STAT_KEYS', 'BODY_PARTS', 'LIMBS', 'ARMS', 'LEGS', 'EYES', 'WOUNDS',
      'EQUIP_SLOTS', 'PROSTHETIC_SOCKETS', 'CREATURE_PARTS', 'SPELL_REQUIREMENT_KINDS', 'ATTRIBUTES',
    ]);
    for (const [name, list] of lists) {
      if (camel.has(name)) continue;
      for (const id of list) if (typeof id === 'string') expect(id, `${name}: ${id}`).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
    }
  });

  it('matches the counts of the GDD and ADR 0003', () => {
    expect(ids.ATTRIBUTES).toHaveLength(7);
    expect(ids.ORIGINS).toHaveLength(4);
    expect(ids.CORE_STAT_KEYS).toHaveLength(29);
    expect(ids.BODY_PARTS).toHaveLength(6);
    expect(ids.STATUSES).toHaveLength(14); // GDD §4.2's thirteen + `drowning` (ADR 0029)
    expect(ids.AFFLICTIONS).toHaveLength(6);
    expect(ids.VIRTUES).toHaveLength(5);
    expect(ids.NEGATIVE_TRAUMAS).toHaveLength(10);
    expect(ids.POSITIVE_TRAUMAS).toHaveLength(8);
    expect(ids.DAMAGE_TYPES).toHaveLength(10);
    expect(ids.WEAPON_TYPES).toHaveLength(14);
    expect(ids.WEAPON_SKILLS).toHaveLength(24);
    expect(ids.SPELLS).toHaveLength(18);
    expect(ids.EQUIP_SLOTS).toHaveLength(14);
    expect(ids.TAGS).toHaveLength(10);
    expect(ids.MAIN_HAND_BASES).toHaveLength(17);
    expect(ids.OFF_HAND_BASES).toHaveLength(8);
    expect(ids.CONSUMABLE_BASES).toHaveLength(20);
    expect(ids.VALUABLE_BASES).toHaveLength(12);
    expect(ids.ROOM_TYPES).toHaveLength(11);
    expect(ids.BUILDINGS).toHaveLength(8);
    expect(ids.KEYSTONES).toHaveLength(8);
    expect(ids.SCREENS).toHaveLength(14);
    expect(ids.MUSIC_TRACKS).toHaveLength(8);
    expect(ids.SFX_IDS).toHaveLength(58);
    expect(ids.ENEMIES).toHaveLength(16);
    expect(ids.BOSSES).toHaveLength(7);
  });

  it('derived tables are consistent with their lists', () => {
    expect(Object.values(ids.BODY_PART_HP_SHARE).reduce((a, b) => a + b, 0)).toBe(100);
    expect(Object.values(ids.HIT_LOCATION_WEIGHT).reduce((a, b) => a + b, 0)).toBe(100);
    expect(Object.values(ids.WEAPON_TYPE_SKILLS).flat().sort()).toEqual([...ids.WEAPON_SKILLS].sort());
    expect(Object.values(ids.RUNE_SKILL).sort()).toEqual([...ids.RUNE_SKILLS].sort());
    expect(ids.SCROLL_BASES).toHaveLength(ids.SPELLS.length);
    expect(ids.TOME_BASES).toContain('tome_pyre');
    expect(new Set(ids.ITEM_BASES).size).toBe(ids.ITEM_BASES.length);
    for (const t of ids.TREATMENT_ITEMS) expect(ids.CONSUMABLE_BASES).toContain(t);
    for (const o of ids.OILS) expect(ids.CONSUMABLE_BASES).toContain(o);
    for (const r of ids.RUNES) expect(ids.ITEM_BASES).toContain(r);
    for (const d of ids.DUNGEONS) {
      for (const e of ids.DUNGEON_ENEMIES[d]) expect(ids.ENEMIES).toContain(e);
      for (const b of ids.DUNGEON_BOSSES[d]) expect(ids.BOSSES).toContain(b);
    }
    for (const plan of ids.BODY_PLANS) for (const p of ids.BODY_PLAN_PARTS[plan]) expect(ids.CREATURE_PARTS).toContain(p);
    const bands = ids.LIGHT_BANDS.map((b) => ids.LIGHT_BAND_MIN[b]);
    expect(bands).toEqual([...bands].sort((a, b) => b - a));
  });

  it('guards and helpers', () => {
    expect(ids.isItemBaseId('longsword')).toBe(true);
    expect(ids.isItemBaseId('scroll_pyre')).toBe(true);
    expect(ids.isItemBaseId('excalibur')).toBe(false);
    expect(ids.isScreenId('battle')).toBe(true);
    expect(ids.isScreenId('nope')).toBe(false);
    expect(ids.spellOfBase('scroll_pyre')).toBe('pyre');
    expect(ids.spellOfBase('tome_whispers_of_the_void')).toBe('whispers_of_the_void');
    expect(ids.spellOfBase('scroll_case')).toBeNull();
    expect(ids.scrollBaseId('pyre')).toBe('scroll_pyre');
  });
});
