// Spell sigils (9×9 masks) and spell schools. A sigil marks a spell on its scroll's sheet and wax seal, on its
// tome's cover and (enlarged) behind its spell icon, so the same spell reads the same everywhere.

import type { SpellId } from '../../../data/ids';
import { SPELL_ITEM_INFO } from '../../../data/items/spells';
import { type RampName, bl, bn, go, sl, st, te, vi } from './kit';

export type School = 'flame' | 'frost' | 'storm' | 'holy' | 'blood' | 'void' | 'bone';

export interface SchoolLook {
  /** ramp of the seal, ribbon and tome cover */
  ramp: RampName;
  /** seal tone index (bright enough to read on parchment and on a dark cell) */
  seal: number;
  /** tome cover leather: ramp and base tone */
  coverRamp: RampName;
  cover: number;
  /** ink colour of the sigil drawn on parchment */
  ink: number;
  /** glow colour (spell icon rim, tome sigil) */
  glow: number;
  /** metal of tome corners: gold or steel */
  metal: 'gold' | 'steel';
}

export const SCHOOL_LOOK: Record<School, SchoolLook> = {
  flame: { ramp: 'gold', seal: 4, coverRamp: 'rust', cover: 3, ink: bl(5), glow: go(5), metal: 'gold' },
  frost: { ramp: 'teal', seal: 5, coverRamp: 'teal', cover: 2, ink: te(3), glow: te(7), metal: 'steel' },
  storm: { ramp: 'steel', seal: 6, coverRamp: 'steel', cover: 3, ink: sl(2), glow: sl(8), metal: 'gold' },
  holy: { ramp: 'gold', seal: 6, coverRamp: 'bone', cover: 5, ink: go(3), glow: go(5), metal: 'gold' },
  blood: { ramp: 'blood', seal: 5, coverRamp: 'blood', cover: 3, ink: bl(4), glow: bl(7), metal: 'gold' },
  void: { ramp: 'violet', seal: 5, coverRamp: 'violet', cover: 2, ink: vi(3), glow: vi(6), metal: 'steel' },
  bone: { ramp: 'bone', seal: 4, coverRamp: 'stone', cover: 4, ink: st(1), glow: bn(7), metal: 'steel' },
};

/** The school of a spell = its first tag (data/items SPELL_ITEM_INFO). */
export function schoolOf(spell: SpellId | string): School {
  const tag = SPELL_ITEM_INFO[spell as SpellId]?.tags[0];
  return tag === 'flame' || tag === 'frost' || tag === 'storm' || tag === 'holy' || tag === 'blood' || tag === 'void' || tag === 'bone' ? tag : 'void';
}

/** 9×9 sigils, `#` = stroke. */
export const SIGILS: Record<SpellId, readonly string[]> = {
  ember_volley: ['....#....', '...###...', '....#....', '.#.....#.', '###...###', '.#.....#.', '.........', '.#######.', '#.......#'],
  pyre: ['....#....', '...##....', '..###.#..', '..#####..', '.##.###..', '..#####..', '#.......#', '.##...##.', '...###...'],
  rime_shard: ['....#....', '...###...', '...#.#...', '..##.##..', '..#...#..', '..##.##..', '...#.#...', '...###...', '....#....'],
  grave_chill: ['..#####..', '.#.....#.', '.#.#.#.#.', '.#.....#.', '..##.##..', '...#.#...', '#.......#', '.#.#.#.#.', '#.......#'],
  storm_litany: ['.....##..', '....##...', '...##....', '..######.', '....##...', '...##....', '..##.....', '.##......', '.#.......'],
  lux_benedicta: ['#...#...#', '.#..#..#.', '..#####..', '..#...#..', '###.#.###', '..#...#..', '..#####..', '.#..#..#.', '#...#...#'],
  rite_of_mending: ['....#....', '...#.#...', '....#....', '#.#.#.#.#', '.#######.', '#.#.#.#.#', '....#....', '...#.#...', '....#....'],
  consecrate: ['..#####..', '.#..#..#.', '#...#...#', '#.#####.#', '#...#...#', '#...#...#', '.#..#..#.', '..#####..', '.........'],
  sanguine_lance: ['....#....', '...###...', '..#.#.#..', '....#....', '....#....', '....#....', '...###...', '..#####..', '...###...'],
  hemoplague: ['....#....', '...###...', '...###...', '.#..#..#.', '###...###', '###...###', '.#.....#.', '....#....', '...###...'],
  blood_pact: ['..##.##..', '.#..#..#.', '#...#...#', '#..###..#', '#.#####.#', '#.#####.#', '.#.###.#.', '..#####..', '.........'],
  whispers_of_the_void: ['..#####..', '.#.....#.', '#..###..#', '#.#...#.#', '#.#.#.#.#', '#.#..##.#', '#..#....#', '.#..###..', '..#......'],
  eldritch_gaze: ['#...#...#', '.#..#..#.', '..#####..', '.#.###.#.', '##.#.#.##', '.#.###.#.', '..#####..', '.#.....#.', '#.......#'],
  corpse_explosion: ['#...#...#', '.#.....#.', '...###...', '..#####..', '#.##.##.#', '..#####..', '...###...', '.#.....#.', '#...#...#'],
  bone_thrall: ['#.......#', '.#.###.#.', '..#####..', '..#.#.#..', '..#####..', '...#.#...', '..#...#..', '.#.....#.', '#.......#'],
  sanctuary: ['...###...', '..#...#..', '.#..#..#.', '.#.###.#.', '#...#...#', '#...#...#', '#.......#', '#########', '.........'],
  sight_beyond: ['....#....', '...#.#...', '..#...#..', '..#.#.#..', '.#.###.#.', '.#..#..#.', '#.......#', '#########', '.........'],
  umbral_step: ['...###...', '..##.....', '.##......', '.##...##.', '.##..#..#', '.##..#..#', '..##..##.', '...###...', '.........'],
};

/** 5×5 reduction of a sigil for wax seals (every other row/column of the 9×9, centre-weighted). */
export function smallSigil(spell: SpellId): string[] {
  const s = SIGILS[spell];
  const pick = [0, 2, 4, 6, 8];
  return pick.map((y) => pick.map((x) => (s[y]?.[x] === '#' || s[y + (y < 8 ? 1 : 0)]?.[x] === '#' ? '#' : '.')).join(''));
}
