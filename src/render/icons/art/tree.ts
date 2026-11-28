// Passive tree node art (GDD §8): small 12 (round stud), notable 20 (lozenge with a cluster glyph), start 20
// (origin seal), keystone 28 (octagonal reliquary with its own emblem). States: locked (cold stone), available
// (lit iron rim), allocated (gold rim, blood field, bright glyph).

import type { AttributeId, KeystoneId, OriginId, RuleFlagId } from '../../../data/ids';
import type { TreeNodeDef } from '../../../sim/types';
import { INK, PixelBuffer, bayer4, bl, bn, finish, go, mask, ramp, sl, st, vi, type RampName } from './kit';

export type NodeState = 'locked' | 'available' | 'allocated';

interface Look {
  rim: number;
  rimLit: number;
  rimDark: number;
  field: number;
  fieldLit: number;
  glyph: number;
  glyphMid: number;
}

const LOOK: Record<NodeState, Look> = {
  locked: { rim: st(4), rimLit: st(5), rimDark: st(2), field: st(1), fieldLit: st(2), glyph: st(5), glyphMid: st(4) },
  available: { rim: sl(5), rimLit: sl(7), rimDark: sl(3), field: st(2), fieldLit: st(3), glyph: bn(6), glyphMid: bn(4) },
  allocated: { rim: go(5), rimLit: go(7), rimDark: go(3), field: bl(3), fieldLit: bl(4), glyph: bn(7), glyphMid: go(6) },
};

// ---- glyphs -----------------------------------------------------------------------------------------------------

/** 5×5 glyphs for small nodes, by stat family. */
const SMALL_GLYPHS: Record<string, readonly string[]> = {
  STR: ['.#.#.', '#####', '#####', '.###.', '.###.'],
  AGI: ['...##', '..##.', '.##..', '##...', '#....'],
  VIT: ['##.##', '#####', '#####', '.###.', '..#..'],
  INT: ['#####', '#.#.#', '#####', '#.#.#', '#####'],
  WIL: ['..#..', '.###.', '.#.#.', '.###.', '#####'],
  PER: ['.###.', '#...#', '#.#.#', '#...#', '.###.'],
  LCK: ['.#.#.', '#####', '.###.', '#####', '.#.#.'],
  offence: ['....#', '...#.', '#.#..', '.#...', '#.#..'],
  defence: ['#####', '#####', '#####', '.###.', '..#..'],
  life: ['##.##', '#####', '#####', '.###.', '..#..'],
  resist: ['.###.', '#.#.#', '#####', '#.#.#', '.###.'],
  mind: ['.###.', '#...#', '#.#.#', '#..#.', '.##..'],
  magic: ['..#..', '.###.', '#####', '.###.', '..#..'],
  explore: ['.###.', '.#.#.', '#.#.#', '.###.', '..#..'],
  speed: ['#.#..', '.#.#.', '..#.#', '.#.#.', '#.#..'],
  blood: ['..#..', '.###.', '#####', '#####', '.###.'],
  luck: ['.###.', '#.#.#', '##.##', '#.#.#', '.###.'],
};

function smallFamily(node: TreeNodeDef): string {
  const t = node.bonus.modifiers?.[0]?.target ?? '';
  if (['STR', 'AGI', 'VIT', 'INT', 'WIL', 'PER', 'LCK'].includes(t)) return t;
  if (/^resist/.test(t)) return 'resist';
  if (/maxHp|deathblow|injury/.test(t)) return 'life';
  if (/armor|dodge|damageTaken/.test(t)) return 'defence';
  if (/stress/.test(t)) return 'mind';
  if (/spell|essence|scroll/.test(t)) return 'magic';
  if (/search|trap|light|ambush|flee|xp/.test(t)) return 'explore';
  if (/speed/.test(t)) return 'speed';
  if (/lifesteal|healing/.test(t)) return 'blood';
  if (/magicFind|goldFind|price/.test(t)) return 'luck';
  return 'offence';
}

/** 9×9 cluster glyphs for notables. */
const CLUSTER_GLYPHS: Record<string, readonly string[]> = {
  bulwark: ['#########', '#.......#', '#.#####.#', '#.#####.#', '#.#####.#', '.#.###.#.', '..#.#.#..', '...#.#...', '....#....'],
  crusade: ['...###...', '...#.#...', '####.####', '#.......#', '####.####', '...#.#...', '...#.#...', '...#.#...', '...###...'],
  butchery: ['.#######.', '#.......#', '#.......#', '#...#...#', '.#######.', '....#....', '....#....', '....#....', '...###...'],
  abattoir: ['....#....', '....#....', '...###...', '....#....', '..#.#....', '.#..#....', '#...#....', '#..#.....', '.##......'],
  marksman: ['....#....', '..#####..', '.#..#..#.', '.#.....#.', '####.####', '.#.....#.', '.#..#..#.', '..#####..', '....#....'],
  predator: ['#...#...#', '#...#...#', '.#..#..#.', '.#..#..#.', '.#..#..#.', '..#.#.#..', '..#.#.#..', '...###...', '....#....'],
  nightstalker: ['...###...', '..##.....', '.##......', '.##...#..', '.##......', '.##..#...', '..##.....', '...###...', '.........'],
  umbral: ['.........', '..#####..', '.#.....#.', '#..###..#', '#.##.##.#', '.#.....#.', '..#####..', '.#.#.#.#.', '.........'],
  occult: ['....#....', '...#.#...', '#########', '.#.#.#.#.', '..#...#..', '.#.#.#.#.', '.#..#..#.', '#.#...#.#', '#.......#'],
  abyss: ['..#####..', '.#.....#.', '#..###..#', '#.#...#.#', '#.#.#.#.#', '#.#..##.#', '#..#....#', '.#..###..', '..#......'],
  sanguine: ['....#....', '...###...', '...###...', '..#####..', '.###.###.', '.##...##.', '.##...##.', '..#####..', '...###...'],
  ossuary: ['..#####..', '.#######.', '##..#..##', '##..#..##', '.###.###.', '..#####..', '..#.#.#..', '.........', '#.......#'],
  grave: ['...###...', '..#...#..', '.#.....#.', '.#..#..#.', '.#.###.#.', '.#..#..#.', '.#.....#.', '#########', '.#.#.#.#.'],
  lantern: ['...###...', '...#.#...', '..#####..', '.#.#.#.#.', '.#..#..#.', '.#.###.#.', '.#.###.#.', '..#####..', '...###...'],
  vigil: ['....#....', '...#.#...', '....#....', '...###...', '...###...', '...###...', '...###...', '.#######.', '#########'],
  penitent: ['##.......', '.##......', '..##.#.#.', '...#.#.#.', '...##.#..', '..#.#.#.#', '.#...#...', '#...#....', '...#.....'],
};

/** Glyphs of individual notables (second notables of a cluster and the bridges), so no two notables match. */
const NOTABLE_GLYPHS: Record<string, readonly string[]> = {
  unbroken_line: ['.........', '###.###.#', '#.#.#.#.#', '#.#.#.#.#', '#.#.#.#.#', '.#...#...', '.#...#...', '.........', '#########'],
  slaughterhouse_floor: ['...###...', '...#.....', '...#.....', '...#..#..', '...#.#...', '...##....', '.........', '.#..#..#.', '#.#.#.#.#'],
  blood_trail: ['.......#.', '......###', '.......#.', '....#....', '...###...', '....#....', '.#.......', '###......', '.#.......'],
  umbral_rite: ['...###...', '..##.....', '.##...#..', '.##..##..', '.##.##...', '.####....', '..###....', '...###...', '.........'],
  cartographer_of_stars: ['....#....', '..#####..', '.#..#..#.', '#.#####.#', '##.###.##', '#.#####.#', '.#..#..#.', '..#####..', '....#....'],
  feast_of_crows: ['.........', '..##.....', '.####....', '#.#####..', '..######.', '...######', '....###..', '....#.#..', '...#..#..'],
  lucky_bones: ['#.......#', '##.....##', '.##...##.', '..##.##..', '...###...', '..##.##..', '.##...##.', '##.....##', '#.......#'],
  litany_of_pain: ['.........', '####.####', '#..#.#..#', '#.##.##.#', '#..#.#..#', '#.##.##.#', '####.####', '....#....', '...###...'],
  butchers_oath: ['#######..', '#.....#..', '#.....#..', '#######..', '...##....', '...##.#.#', '...##..#.', '...##.#.#', '.........'],
  the_flaying_knife: ['......##.', '.....###.', '....###..', '...###...', '..###....', '.###.....', '.#.......', '##.......', '#........'],
  moonless_hunt: ['...###...', '..#...#..', '.#.....#.', '#..###..#', '#.#####.#', '#..###..#', '.#.....#.', '..#...#..', '...###...'],
  forbidden_margins: ['#########', '#...#...#', '#.#.#.#.#', '#...#...#', '#..###..#', '#.##.##.#', '#..###..#', '#...#...#', '#########'],
  hemomancy: ['..#####..', '.#..#..#.', '#..###..#', '#.#####.#', '#.#####.#', '#..###..#', '.#.....#.', '..#####..', '.........'],
  corpse_candles: ['.#..#..#.', '.#..#..#.', '.#..#..#.', '###.#.###', '###.#.###', '###...###', '###.#.###', '#########', '#########'],
  pilgrims_lantern: ['#..###...', '#..#.#...', '#.#####..', '#.#.#.#..', '#.##.##..', '#.#####..', '#..###...', '#........', '#........'],
  holy_wrath: ['.#.#.#.#.', '..#.#.#..', '....#....', '..#####..', '....#....', '....#....', '....#....', '....#....', '...###...'],
};

function notableGlyph(node: TreeNodeDef): readonly string[] {
  const own = NOTABLE_GLYPHS[node.id];
  if (own) return own;
  const c = node.cluster ?? '';
  const direct = CLUSTER_GLYPHS[c];
  if (direct) return direct;
  // bridges `n_ne` etc.: pick by the notable's id so each bridge differs
  const keys = Object.keys(CLUSTER_GLYPHS);
  let h = 0;
  for (const ch of node.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLUSTER_GLYPHS[keys[h % keys.length]!]!;
}

/** Origin crests for start nodes (11×11). */
const ORIGIN_CRESTS: Record<OriginId, readonly string[]> = {
  templar: ['....###....', '....#.#....', '....#.#....', '####...####', '#.........#', '####...####', '....#.#....', '....#.#....', '....#.#....', '....#.#....', '....###....'],
  hunter: ['....###....', '..#######..', '.##.....##.', '###########', '...#...#...', '...#.#.#...', '...#...#...', '....###....', '...........', '..#.#.#.#..', '.#.#.#.#.#.'],
  occultist: ['...........', '...#####...', '.##.....##.', '#...###...#', '#..#####..#', '#..##.##..#', '#...###...#', '.##.....##.', '...#####...', '.....#.....', '....###....'],
  gravedigger: ['....###....', '....#.#....', '....###....', '.....#.....', '.....#.....', '.....#.....', '...#####...', '..#.....#..', '..#.....#..', '..#.....#..', '...#####...'],
};

/** Keystone emblems (16×16; `#` light, `+` mid, `o` ink). */
const KEYSTONE_EMBLEMS: Record<string, readonly string[]> = {
  iron_flesh: [
    '......####......', '....##++++##....', '...#+######+#...', '..#+##++++##+#..', '..#+#+####+#+#..', '..#+#+#oo#+#+#..', '..#+#+####+#+#..', '..#+##++++##+#..',
    '...#+######+#...', '....#++++++#....', '...##+####+##...', '..#.#+#..#+#.#..', '.#..#+#..#+#..#.', '....#+#..#+#....', '....###..###....', '................'],
  unflinching: [
    '......#####.....', '....##.....##...', '...#..#####..#..', '..#..#.....#..#.', '..#.#..###..#.#.', '..#.#.#ooo#.#.#.', '..#.#.#ooo#.#.#.', '..#.#..###..#.#.',
    '..#..#.....#..#.', '...#..#####..#..', '....##.....##...', '......#####.....', '................', '..############..', '..#+#+#+#+#+#+..', '................'],
  berserker_heart: [
    '..###......###..', '.#+++#....#+++#.', '#+####+..+####+#', '#+#####++#####+#', '#+############+#', '#+######o#####+#', '.#+#####o####+#.', '..#+####o###+#..',
    '...#+###o##+#...', '....#+######....', '.....#+##+#.....', '......#++#......', '.......##.......', '..#..#....#..#..', '.#..#......#..#.', '#..#........#..#'],
  glass_cannon: [
    '...........###..', '..........#+++#.', '.........#+###+#', '........#+###+#.', '.......#+###+#..', '......#+###+#...', '.....#+###+#....', '....#+###+#.....',
    '...#+###+#......', '..####+##.......', '.#o##o#+#.......', '#o#oo#o#........', '.#o##o#.........', '..###...........', '.#.#.#..........', '#..#..#.........'],
  night_hunter: [
    '.....####.......', '...##+++.......', '..#++#..........', '.#+#....#.......', '.#+#...###......', '#+#.....#.......', '#+#.............', '#+#....#..#.....',
    '#+#...###.##....', '.#+#...#..#.....', '.#+#............', '..#++#..........', '...##+++........', '.....####.......', '..........#.#...', '.........#.#.#..'],
  eldritch_sight: [
    '#......#......#.', '.#.....#.....#..', '..#..#####..#...', '...##.....##....', '..#..#####..#...', '.#..#+++++#..#..', '#..#++#o#++#..#.', '#..#+#ooo#+#..#.',
    '#..#++#o#++#..#.', '.#..#+++++#..#..', '..#..#####..#...', '...##.....##....', '..#..#####..#...', '.#.....#.....#..', '#......#......#.', '................'],
  blood_magic: [
    '.......#........', '......###.......', '......###.......', '.....#####......', '....##+####.....', '...##+######....', '...#+#######....', '..##+########...',
    '..#+#########...', '..#+#########...', '..##+#######....', '...##+#####.....', '....#######.....', '.....#####......', '..#.........#...', '...#.#.#.#.#....'],
  ghoul_hunger: [
    '..############..', '.#++++++++++++#.', '#+#.#.#.#.#.#.+#', '#+.#.#.#.#.#.#+#', '#+............+#', '#+............+#', '#+.#.#.#.#.#.#+#', '#+#.#.#.#.#.#.+#',
    '.#++++++++++++#.', '..############..', '................', '...#..#..#..#...', '..#..#..#..#....', '................', '.....#....#.....', '....#....#......'],
  lantern_bearer: [
    '......####......', '.....#....#.....', '......####......', '.....######.....', '....#+####+#....', '...#+#.##.#+#...', '...#+.#++#.+#...', '...#+.####.+#...',
    '...#+.#++#.+#...', '...#+#.##.#+#...', '....#+####+#....', '.....######.....', '......####......', '.......##.......', '..+...+..+...+..', '.+...+....+...+.'],
  grave_pact: [
    '.....######.....', '....#+++++++#...', '...#+#######+#..', '...#+#..#..#+#..', '...#+#.###.#+#..', '...#+#..#..#+#..', '...#+#..#..#+#..', '...#+#.....#+#..',
    '...#+#.....#+#..', '..##+#######+##.', '.#++++++++++++#.', '################', '.#.#.#.#.#.#.#.#', '#.#.#.#.#.#.#.#.', '................', '................'],
  martyrdom: [
    '......####......', '.....#++++#.....', '......####......', '.......##.......', '..############..', '..#++++##++++#..', '..############..', '.......##.......',
    '.......##.......', '..#....##....#..', '.#.#...##...#.#.', '#...#..##..#...#', '......####......', '.....#++++#.....', '....##########..', '................'],
  iron_will: [
    '.....######.....', '....#++++++#....', '...#+######+#...', '..#+#......#+#..', '..#+#.####.#+#..', '..#+#.#oo#.#+#..', '..#+#.#oo#.#+#..', '..#+#.####.#+#..',
    '..#+#......#+#..', '...#+######+#...', '....#++++++#....', '.....######.....', '.......##.......', '.....######.....', '....#+####+#....', '....########....'],
};

// ---- shapes -----------------------------------------------------------------------------------------------------

function roundNode(size: number, look: Look, state: NodeState): PixelBuffer {
  const g = new PixelBuffer(size, size);
  const r = size / 2;
  g.fillEllipse(0, 0, size, size, (x, y) => {
    const nx = (x + 0.5 - r) / r;
    const ny = (y + 0.5 - r) / r;
    const d = Math.hypot(nx, ny);
    if (d > 0.84) return INK;
    if (d > 0.66) return nx + ny < -0.3 ? look.rimLit : nx + ny > 0.4 ? look.rimDark : look.rim;
    return nx + ny < -0.6 && state !== 'locked' ? look.fieldLit : look.field;
  });
  return g;
}

function lozenge(size: number, look: Look, state: NodeState): PixelBuffer {
  // a diamond with clipped tips (gothic quatrefoil-ish lozenge)
  const g = new PixelBuffer(size, size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.abs(x - c) + Math.abs(y - c);
      const m = Math.max(Math.abs(x - c), Math.abs(y - c));
      if (d > c + 1.5 || m > c) continue;
      const edge = d > c + 0.5 || m > c - 0.5;
      const rim = d > c - 1.5 || m > c - 1.5;
      if (edge) g.set(x, y, INK);
      else if (rim) g.set(x, y, x + y < size - 1 ? look.rimLit : look.rimDark);
      else if (d > c - 3 && m <= c - 2) g.set(x, y, look.rim);
      else g.set(x, y, (x + y < size - 4 && state !== 'locked' && bayer4(x, y) < 0.5) ? look.fieldLit : look.field);
    }
  }
  return g;
}

function octagon(size: number, look: Look, state: NodeState): PixelBuffer {
  const g = new PixelBuffer(size, size);
  const cut = Math.round(size * 0.3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);
      if (dx + dy < cut) continue;
      const ring = Math.min(dx, dy, dx + dy - cut);
      if (ring === 0) g.set(x, y, INK);
      else if (ring <= 2) g.set(x, y, x + y < size - 1 ? look.rimLit : look.rimDark);
      else if (ring === 3) g.set(x, y, ring === 3 && (x + y) % 4 === 0 ? look.rimLit : look.rim);
      else if (ring === 4) g.set(x, y, INK);
      else g.set(x, y, state !== 'locked' && x + y < size - 6 && bayer4(x, y) < 0.4 ? look.fieldLit : look.field);
    }
  }
  return g;
}

function emblem(g: PixelBuffer, rows: readonly string[], x: number, y: number, look: Look): void {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '#') g.set(x + i, y + j, look.glyph);
      else if (ch === '+') g.set(x + i, y + j, look.glyphMid);
      else if (ch === 'o') g.set(x + i, y + j, INK);
    }
  });
}

// ---- public -----------------------------------------------------------------------------------------------------

export function treeNodeArt(node: TreeNodeDef, state: NodeState, size: number): PixelBuffer {
  const look = LOOK[state];
  if (node.kind === 'small') {
    const g = roundNode(size, look, state);
    const glyph = SMALL_GLYPHS[smallFamily(node)] ?? SMALL_GLYPHS.offence!;
    // under-stroke for depth, then the glyph
    mask(g, glyph, Math.floor((size - 5) / 2) + 1, Math.floor((size - 5) / 2) + 1, state === 'allocated' ? bl(1) : st(1));
    mask(g, glyph, Math.floor((size - 5) / 2), Math.floor((size - 5) / 2), look.glyph);
    return g;
  }
  if (node.kind === 'start') {
    const g = roundNode(size, look, state);
    // double rim
    g.strokeEllipse(2, 2, size - 4, size - 4, look.rimDark);
    const crest = ORIGIN_CRESTS[node.origin ?? 'templar'];
    mask(g, crest, Math.floor((size - 11) / 2) + 1, Math.floor((size - 11) / 2) + 1, state === 'allocated' ? bl(1) : st(1));
    mask(g, crest, Math.floor((size - 11) / 2), Math.floor((size - 11) / 2), look.glyph);
    return g;
  }
  if (node.kind === 'notable') {
    const g = lozenge(size, look, state);
    const glyph = notableGlyph(node);
    const o = Math.floor((size - 9) / 2);
    mask(g, glyph, o + 1, o + 1, state === 'allocated' ? bl(1) : st(1));
    mask(g, glyph, o, o, look.glyph);
    return g;
  }
  // keystone
  const g = octagon(size, look, state);
  const key = (node.keystone ?? node.id) as KeystoneId | RuleFlagId;
  const rows = KEYSTONE_EMBLEMS[key] ?? KEYSTONE_EMBLEMS.iron_will!;
  const o = Math.floor((size - 16) / 2);
  emblem(g, rows, o, o, look);
  if (state === 'allocated') {
    // ember glints on the rim
    for (const [x, y] of [[Math.round(size * 0.3), 1], [size - 2, Math.round(size * 0.3)], [1, Math.round(size * 0.7)]] as const) g.set(x, y, go(7));
  }
  return g;
}

/** Attribute glyph colours (small nodes may tint by attribute when allocated). */
export const ATTRIBUTE_RAMP: Record<AttributeId, RampName> = {
  STR: 'blood',
  AGI: 'sick',
  VIT: 'blood',
  INT: 'teal',
  WIL: 'violet',
  PER: 'gold',
  LCK: 'teal',
};

void [finish, ramp, sl, vi];
