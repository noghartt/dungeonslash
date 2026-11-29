// Catalog entries (fp-catalog.html): groups `viewmodels` (every weapon / off-hand base, its rarity and unique
// variants, arms by armour and origin, limb states, enchants) and `animations` (every clip as a frame strip and as
// a playing loop).

import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { PAL } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { MAIN_HAND_BASES, OFF_HAND_BASES, ORIGINS } from '../../../data/ids';
import { RELICS } from '../../../data/items';
import { FP_H, FP_W, HORIZON_Y } from '../types';
import { FP_ELEMENTS, type HeroAppearance } from './appearance';
import { MODELS } from './models';
import { VIEW_ANIMS, VIEW_ANIM_IDS, type PropKind, type ViewAnimId } from './poses';
import { sampleAppearance, type SampleHero, type SampleItem } from './sample';
import { blitHeroView, renderHeroView, type HeroViewOptions } from './view';

const N = (PAL as unknown as Record<string, readonly number[]>).night ?? PAL.stone;

/** A dark corridor to judge the view models against: near walls darkest, a dim lit pool at the vanishing point. */
let plateCache: PixelBuffer | undefined;
export function backdrop(): PixelBuffer {
  if (plateCache) return plateCache.clone();
  const b = new PixelBuffer(FP_W, FP_H);
  const cx = FP_W / 2;
  for (let y = 0; y < FP_H; y++) {
    for (let x = 0; x < FP_W; x++) {
      const dx = Math.abs(x - cx) / cx;
      const dy = (y - HORIZON_Y) / (FP_H - HORIZON_Y);
      const floor = dy > 0 && dy * 0.9 > dx * 0.62;
      const ceil = dy < 0 && -dy * 0.9 > dx * 0.62;
      // depth 0 at the frame's edge → 1 at the vanishing point
      const depth = 1 - Math.max(dx, Math.abs(dy) * 0.9);
      let v = floor ? 2 : ceil ? 0 : 1;
      if (depth > 0.86) v = 1;
      if (floor) {
        // flagstone courses: rows crowd toward the horizon
        const row = Math.floor(9 / Math.max(0.06, dy));
        const u = (x - cx) / Math.max(0.06, dy);
        if (Math.abs(9 / Math.max(0.06, dy) - row) < 0.1 * (1 + row * 0.12)) v = 1;
        else if (Math.abs(u / 46 + (row & 1) * 0.5 - Math.round(u / 46 + (row & 1) * 0.5)) < 0.03) v = 1;
        else if (noise3(row, Math.round(u / 46 + (row & 1) * 0.5), 5) > 0.8) v = 3;
      } else if (!ceil) {
        // wall courses converge on the vanishing point
        const k = dy / Math.max(0.05, dx);
        const row = Math.floor(k * 4 + 20);
        if (Math.abs(k * 4 + 20 - row) < 0.07) v = 0;
        else if (noise3(row, Math.floor(Math.log(Math.max(0.05, dx)) * 7 + (row & 1) * 0.5), 3) > 0.82) v = 2;
      }
      // a dim warm pool where a far torch burns: the only warm thing behind the hands
      const pool = Math.hypot((x - cx) / 40, (y - HORIZON_Y - 4) / 26);
      let c = N[Math.max(0, Math.min(4, v))]!;
      if (pool < 0.45) c = PAL.rust[2]!;
      else if (pool < 0.75) c = PAL.rust[1]!;
      else if (pool < 1.05 && ((x + y) & 1) === 0) c = PAL.rust[0]!;
      b.data[y * FP_W + x] = c;
    }
  }
  plateCache = b;
  return b.clone();
}

function frame(ap: HeroAppearance, o: HeroViewOptions): PixelBuffer {
  const b = backdrop();
  const v = renderHeroView(ap, o);
  blitHeroView(b, v, -Math.round(v.camera.dx * 0.25), Math.round(v.camera.dy * 0.25));
  return b;
}

const MAIN = new Set<string>(MAIN_HAND_BASES);
const heroWith = (item: SampleItem | string, extra: SampleHero = {}): SampleHero => {
  const base = typeof item === 'string' ? item : item.base;
  return MAIN.has(base) ? { main: item, off: null, ...extra } : { main: null, off: item, ...extra };
};

const entries: GalleryEntry[] = [];
const viewmodels = 'viewmodels';
const animations = 'animations';

/** A strip of half frames (the half the thing is held in), captioned. */
function halves(id: string, group: string, cells: { label: string; hero: SampleHero; side: 'main' | 'off' | 'full'; opts?: Partial<HeroViewOptions> }[], label: string, animated = false): void {
  const widths = cells.map((c) => (c.side === 'full' ? FP_W : FP_W / 2));
  const w = widths.reduce((a, b) => a + b, 0);
  entries.push({
    group,
    id,
    w,
    h: FP_H,
    scale: 2,
    animated,
    label,
    draw(ctx, t) {
      const out = new PixelBuffer(w, FP_H);
      let x = 0;
      cells.forEach((c, i) => {
        const f = frame(sampleAppearance(c.hero), { anim: 'idle', tMs: animated ? t : 0, ...c.opts });
        const sx = c.side === 'main' ? FP_W / 2 : 0;
        out.blit(f.crop(sx, 0, widths[i]!, FP_H), x, 0);
        drawText(out, c.label.toUpperCase(), x + 3, 3, PAL.bone[4]!);
        if (i > 0) out.vline(x, 0, FP_H - 1, PAL.stone[0]!);
        x += widths[i]!;
      });
      putBuffer(ctx, out);
    },
  });
}

// ---- every base: the plain item, then how it changes ------------------------------------------------------------

const ELEMENT_AFFIX: Record<string, string> = { fire: 'smouldering', frost: 'rimebound', shock: 'storm_touched', holy: 'hallowed', void: 'void_touched', blood: 'sanguine' };
const relicOf = (base: string): string | undefined => RELICS.find((r) => r.baseId === base && MODELS[r.baseId])?.id;

for (const base of [...MAIN_HAND_BASES, ...OFF_HAND_BASES]) {
  const side = MAIN.has(base) ? 'main' : 'off';
  const two = MODELS[base]?.second !== undefined;
  const relic = relicOf(base);
  const cells: Parameters<typeof halves>[2] = [
    { label: 'common', hero: heroWith(base), side: two ? 'full' : side },
    { label: 'magic serrated', hero: heroWith({ base, rarity: 'magic', affixes: ['serrated'] }), side },
    { label: 'rare + flame rune', hero: heroWith({ base, rarity: 'rare', affixes: ['hallowed', 'of_slaughter'], sockets: ['rune_flame'] }), side },
    { label: 'cursed', hero: heroWith({ base, rarity: 'cursed', affixes: ['of_rot'] }), side },
    relic ? { label: `relic ${relic.replace(/_/g, ' ')}`, hero: heroWith({ base, relic }), side } : { label: 'rare frost oil', hero: heroWith({ base, rarity: 'rare', affixes: ['rimebound'], oil: 'frost_resin', sockets: ['rune_frost', null] }), side },
  ];
  halves(base, viewmodels, cells, `${base}: common · magic (serrated, bloodied) · rare (engraved, gem, flame rune) · cursed · ${relic ? 'relic' : 'rare with frost oil'}`);
}

// ---- uniques: every relic that sits on a weapon / off-hand base ------------------------------------------------------

const heldRelics = RELICS.filter((r) => MODELS[r.baseId]);
for (let i = 0; i < heldRelics.length; i += 6) {
  const row = heldRelics.slice(i, i + 6);
  halves(
    `uniques_${i / 6 + 1}`,
    viewmodels,
    row.map((r) => ({ label: r.id.replace(/_/g, ' '), hero: heroWith({ base: r.baseId, relic: r.id }), side: MODELS[r.baseId]?.second !== undefined ? ('full' as const) : MAIN.has(r.baseId) ? ('main' as const) : ('off' as const) })),
    `uniques: ${row.map((r) => r.name).join(' · ')}`,
    true,
  );
}

// ---- arms ---------------------------------------------------------------------------------------------------------

for (const origin of ORIGINS) {
  entries.push({ group: viewmodels, id: `loadout_${origin}`, w: FP_W, h: FP_H, scale: 2, animated: true, label: `${origin}: starting kit, idle`, draw: (ctx, t) => putBuffer(ctx, frame(sampleAppearance({ origin }), { anim: 'idle', tMs: t })) });
}
halves(
  'sleeves_by_chest',
  viewmodels,
  ['tattered_robe', 'leather_jerkin', 'chainmail', 'hunter_coat', 'plate_cuirass', 'occult_vestments'].map((chest) => ({ label: chest.replace(/_/g, ' '), hero: { origin: 'hunter' as const, main: 'longsword', off: null, chest, hands: null }, side: 'main' as const })),
  'sleeve by equipped chest armour (bare hunter hands)',
);
halves(
  'sleeves_by_origin',
  viewmodels,
  ORIGINS.map((origin) => ({ label: `${origin} (no chest)`, hero: { origin, main: 'longsword', off: null, chest: null, hands: null }, side: 'main' as const })),
  'sleeve and hands by origin when nothing is equipped',
);
halves(
  'gloves_by_hands',
  viewmodels,
  [
    { label: 'bare', hero: { origin: 'occultist' as const, main: 'mace', off: null, hands: null }, side: 'main' as const },
    { label: 'leather gloves', hero: { main: 'mace', off: null, hands: 'leather_gloves' }, side: 'main' as const },
    { label: 'chain gauntlets', hero: { main: 'mace', off: null, hands: 'chain_gauntlets', chest: 'chainmail' }, side: 'main' as const },
    { label: 'plate gauntlets', hero: { main: 'mace', off: null, hands: 'plate_gauntlets', chest: 'plate_cuirass' }, side: 'main' as const },
    { label: 'rare plate', hero: { main: 'mace', off: null, hands: { base: 'plate_gauntlets', rarity: 'rare' }, chest: { base: 'plate_cuirass', rarity: 'rare' } }, side: 'main' as const },
    { label: 'relic plate', hero: { main: 'mace', off: null, hands: { base: 'plate_gauntlets', rarity: 'rare' }, chest: { base: 'plate_cuirass', relic: 'ironheart_cuirass' } }, side: 'main' as const },
  ],
  'gloves by equipped hands armour; trims by rarity',
);
halves(
  'uniques_armour',
  viewmodels,
  [
    { label: 'rat kings mantle', hero: { origin: 'gravedigger' as const, main: 'hatchet', off: null, chest: { base: 'tattered_robe', relic: 'rat_kings_mantle' }, hands: null }, side: 'main' as const },
    { label: 'the stitched saint', hero: { origin: 'templar' as const, main: 'mace', off: null, chest: { base: 'chainmail', relic: 'the_stitched_saint' } }, side: 'main' as const },
    { label: 'the wardens ribs', hero: { origin: 'hunter' as const, main: 'hatchet', off: null, chest: { base: 'leather_jerkin', relic: 'the_wardens_ribs' } }, side: 'main' as const },
    { label: 'robes of the unwritten', hero: { origin: 'occultist' as const, off: null, chest: { base: 'occult_vestments', relic: 'robes_of_the_unwritten' } }, side: 'main' as const },
    { label: 'surgeons last gloves', hero: { origin: 'hunter' as const, main: 'stiletto', off: null, hands: { base: 'leather_gloves', relic: 'the_surgeons_last_gloves' } }, side: 'main' as const },
    { label: 'fist of the penitent', hero: { origin: 'templar' as const, main: 'mace', off: null, chest: 'plate_cuirass', hands: { base: 'plate_gauntlets', relic: 'fist_of_the_penitent' } }, side: 'main' as const },
  ],
  'unique armour on the arm: sleeves and gloves of their own',
);
halves(
  'limb_states',
  viewmodels,
  [
    { label: 'intact', hero: { origin: 'templar' as const, off: null }, side: 'main' as const },
    { label: 'mangled', hero: { origin: 'templar' as const, off: null, armMain: 'mangled' as const }, side: 'main' as const },
    { label: 'bandaged', hero: { origin: 'templar' as const, off: null, armMain: 'bandaged' as const }, side: 'main' as const },
    { label: 'stump', hero: { origin: 'templar' as const, off: null, armMain: 'stump' as const }, side: 'main' as const },
    { label: 'stump bandaged', hero: { origin: 'templar' as const, off: null, armMain: 'stump_bandaged' as const }, side: 'main' as const },
    { label: 'off hand stump', hero: { origin: 'templar' as const, armOff: 'stump' as const }, side: 'off' as const },
    { label: 'hook hand', hero: { origin: 'hunter' as const, off: null, armMain: 'prosthetic' as const, prosthetic: 'hook_hand' as const }, side: 'main' as const },
    { label: 'hook, empty', hero: { origin: 'hunter' as const, main: null, off: null, armMain: 'prosthetic' as const, prosthetic: 'hook_hand' as const }, side: 'main' as const },
    { label: 'clockwork arm', hero: { origin: 'templar' as const, off: null, armMain: 'prosthetic' as const, prosthetic: 'clockwork_arm' as const }, side: 'main' as const },
  ],
  'arm states (the weapon is dropped when the arm cannot hold it)',
  true,
);
halves(
  'enchants',
  viewmodels,
  FP_ELEMENTS.map((el) => ({
    label: el,
    hero: heroWith(
      el === 'curse'
        ? { base: 'longsword', rarity: 'cursed' }
        : { base: 'longsword', rarity: 'rare', affixes: ELEMENT_AFFIX[el] ? [ELEMENT_AFFIX[el]!] : [], oil: el === 'fire' ? 'fire_oil' : el === 'holy' ? 'holy_water' : el === 'frost' ? 'frost_resin' : undefined, sockets: el === 'shock' ? ['rune_storm'] : el === 'blood' ? ['rune_blood'] : el === 'void' ? ['rune_void'] : undefined },
      el === 'poison' ? { ctx: { combatant: { statuses: [], buffs: [{ name: 'Poison coating', bonus: {}, turnsLeft: 3, positive: true }], hp: 10, maxHp: 10 } } } : {},
    ),
    side: 'main' as const,
  })),
  'weapon enchants: glow in the engraving, aura, particles (fire, frost, shock, blood, holy, poison, void, curse)',
  true,
);
halves(
  'light_sources',
  viewmodels,
  [
    { label: 'torch', hero: heroWith('torch'), side: 'off' as const },
    { label: 'torch, light 0', hero: heroWith('torch', { ctx: { light: 0 } }), side: 'off' as const, opts: { light: 0 } },
    { label: 'lantern', hero: heroWith('lantern'), side: 'off' as const },
    { label: 'lantern, light 0', hero: heroWith('lantern', { ctx: { light: 0 } }), side: 'off' as const, opts: { light: 0 } },
    { label: 'drowned saint', hero: heroWith({ base: 'lantern', relic: 'lantern_of_the_drowned_saint' }), side: 'off' as const },
    { label: 'belt lantern', hero: { origin: 'gravedigger' as const }, side: 'off' as const },
    { label: 'censer', hero: heroWith('holy_censer'), side: 'off' as const },
  ],
  'light sources: lit and at light meter 0',
  true,
);

// ---- the fighting stance at the game's frame (640 × 360, HUD deck from y 290): lanes stay clear ---------------------

const GAME_W = 640;
const GAME_H = 360;
const DECK_Y = 290;
function gameFrame(ap: HeroAppearance, o: HeroViewOptions): PixelBuffer {
  const b = new PixelBuffer(GAME_W, GAME_H).clear(N[1]!);
  for (let y = 172; y < GAME_H; y++) b.hline(0, GAME_W - 1, y, y % 3 ? N[1]! : N[2]!);
  b.fillEllipse(GAME_W / 2 - 34, 152, 68, 40, PAL.rust[1]!);
  // enemy lanes (between the dotted lines) and the line the idle weapon stays under
  for (let y = 0; y < DECK_Y; y += 4) {
    b.set(150, y, PAL.stone[5]!);
    b.set(470, y, PAL.stone[5]!);
  }
  for (let x = 0; x < GAME_W; x += 4) b.set(x, 230, PAL.stone[5]!);
  blitHeroView(b, renderHeroView(ap, { ...o, frameW: GAME_W, frameH: GAME_H, horizonY: 172, stance: 'fight', floor: DECK_Y }));
  b.fillRect(0, DECK_Y, GAME_W, GAME_H - DECK_Y, PAL.stone[2]!);
  b.hline(0, GAME_W - 1, DECK_Y, PAL.stone[5]!);
  drawText(b, 'HUD DECK', 6, DECK_Y + 6, PAL.stone[6]!);
  return b;
}
for (const origin of ORIGINS) {
  entries.push({ group: viewmodels, id: `fight_stance_${origin}`, w: GAME_W, h: GAME_H, scale: 2, animated: true, label: `${origin}: low guard in a fight at the game frame (640×360, deck at y 290): hands in the corners, enemy lanes (dotted) clear`, draw: (ctx, t) => putBuffer(ctx, gameFrame(sampleAppearance({ origin }), { anim: 'idle', tMs: t })) });
}
for (const [id, anim, hero] of [
  ['fight_slash_templar', 'slash', { origin: 'templar' }],
  ['fight_cast_occultist', 'cast', { origin: 'occultist' }],
  ['fight_block_templar', 'block', { origin: 'templar' }],
  ['fight_smash_gravedigger', 'smash', { origin: 'gravedigger' }],
] as const) {
  const fs = anim === 'cast' ? [0, 3, 5, 6, 7, 9] : [0, 1, 2, 3, 5, 7];
  entries.push({
    group: animations,
    id: `${id}_strip`,
    w: GAME_W * 3,
    h: GAME_H * 2,
    scale: 1,
    label: `${anim} from the low guard at the game frame: frames ${fs.join(', ')}`,
    draw(ctx) {
      const out = new PixelBuffer(GAME_W * 3, GAME_H * 2);
      fs.forEach((f, i) => {
        out.blit(gameFrame(sampleAppearance(hero), { anim, tMs: f * 100 }), (i % 3) * GAME_W, Math.floor(i / 3) * GAME_H);
        drawText(out, String(f), (i % 3) * GAME_W + 4, Math.floor(i / 3) * GAME_H + 4, PAL.bone[4]!);
      });
      putBuffer(ctx, out);
    },
  });
}

// ---- animations: a frame strip and a playing loop each ------------------------------------------------------------

interface AnimDemo {
  id: string;
  anim: ViewAnimId;
  hero: SampleHero;
  note: string;
  prop?: PropKind;
}

const DEMOS: AnimDemo[] = [
  { id: 'idle_templar', anim: 'idle', hero: { origin: 'templar' }, note: 'breath sway, 40 cels' },
  { id: 'idle_afflicted', anim: 'idle', hero: { origin: 'hunter', stress: 170, affliction: 'fearful' }, note: 'the same with a 2 px tremor (mind: fearful)' },
  { id: 'walk', anim: 'walk', hero: { origin: 'hunter' }, note: 'step bob' },
  { id: 'slash_longsword', anim: 'slash', hero: { origin: 'templar' }, note: 'strike on frame 1 (smear), hold, long recovery' },
  { id: 'slash_cleaver', anim: 'slash', hero: { origin: 'hunter' }, note: 'saw cleaver' },
  { id: 'slash_hatchet', anim: 'slash', hero: { main: 'hatchet', off: 'wooden_buckler' }, note: 'hatchet' },
  { id: 'slash_zweihander', anim: 'slash', hero: { main: { base: 'zweihander', rarity: 'rare', oil: 'fire_oil' } }, note: 'two-handed cleave, burning blade' },
  { id: 'thrust_spear', anim: 'thrust', hero: { main: 'spear', off: 'wooden_buckler' }, note: 'lunge along the shaft' },
  { id: 'thrust_stiletto', anim: 'thrust', hero: { main: 'stiletto', off: null }, note: 'stab' },
  { id: 'smash_mace', anim: 'smash', hero: { main: 'mace', off: 'kite_shield' }, note: 'overhead: up out of frame, down on frame 2' },
  { id: 'smash_warhammer', anim: 'smash', hero: { main: 'warhammer' }, note: 'two-handed overhead' },
  { id: 'smash_shovel', anim: 'smash', hero: { origin: 'gravedigger' }, note: 'gravedigger shovel' },
  { id: 'shoot_pistol', anim: 'shoot', hero: { origin: 'hunter' }, note: 'flash on frame 0 (room light ~160 ms), recoil' },
  { id: 'shoot_blunderbuss', anim: 'shoot', hero: { main: 'hatchet', off: 'blunderbuss' }, note: 'blunderbuss' },
  { id: 'reload_pistol', anim: 'reload', hero: { origin: 'hunter' }, note: 'muzzle up, ram, cock' },
  { id: 'cast_grimoire', anim: 'cast', hero: { origin: 'occultist' }, note: 'pages light, orb gathers, release on frame 6' },
  { id: 'cast_censer', anim: 'cast', hero: { main: 'mace', off: 'holy_censer' }, note: 'censer swings wide and flares' },
  { id: 'cast_bare_hand', anim: 'cast', hero: { main: 'longsword', off: null }, note: 'talon gesture, orb in the palm, thrown open' },
  { id: 'drink_vial', anim: 'drink', hero: { origin: 'templar', off: null }, note: 'blood vial to the mouth, level drains' },
  { id: 'bandage', anim: 'bandage', hero: { main: null, off: null }, note: 'linen wound round the off forearm' },
  { id: 'pray', anim: 'pray', hero: { origin: 'templar', main: null, off: null }, note: 'palms together, light between them' },
  { id: 'block_buckler', anim: 'block', hero: { main: 'longsword', off: 'wooden_buckler' }, note: 'raise, take the blow on frame 2 (spark)' },
  { id: 'block_kite', anim: 'block', hero: { origin: 'templar' }, note: 'kite shield' },
  { id: 'block_weapon', anim: 'block', hero: { main: 'bastard_sword' }, note: 'blade laid across' },
  { id: 'parry', anim: 'parry', hero: { main: 'longsword', off: null }, note: 'beat with the blade, spark' },
  { id: 'dodge', anim: 'dodge', hero: { origin: 'hunter' }, note: 'hands and view sweep aside' },
  { id: 'use_scroll', anim: 'use_item', hero: { origin: 'occultist', off: null }, note: 'scroll', prop: 'scroll' },
  { id: 'use_bomb', anim: 'use_item', hero: { origin: 'hunter', off: null }, note: 'fire bomb', prop: 'bomb' },
  { id: 'throw_knife', anim: 'throw', hero: { main: null, off: null }, note: 'overarm, release on frame 2', prop: 'knife' },
  { id: 'flinch', anim: 'flinch', hero: { origin: 'templar' }, note: 'hit taken' },
  { id: 'punch', anim: 'punch', hero: { main: null, off: null }, note: 'improvised: jab with the free fist' },
  { id: 'stump_bash', anim: 'stump_bash', hero: { origin: 'templar', armMain: 'stump_bandaged', off: null }, note: 'improvised: the bandaged stump as a club' },
  { id: 'stump_bash_raw', anim: 'stump_bash', hero: { origin: 'hunter', armMain: 'stump', armOff: 'stump' }, note: 'raw stumps, blood sprays' },
  { id: 'kick', anim: 'kick', hero: { origin: 'hunter', armMain: 'stump', armOff: 'stump_bandaged' }, note: 'improvised: a boot from under the frame' },
  { id: 'headbutt', anim: 'headbutt', hero: { origin: 'templar', armMain: 'stump', armOff: 'stump' }, note: 'improvised: the brow comes down' },
  { id: 'bite', anim: 'bite', hero: { origin: 'gravedigger', armMain: 'stump', armOff: 'stump' }, note: 'improvised: jaws' },
  { id: 'raise_torch', anim: 'raise_light', hero: { origin: 'templar', off: 'torch' }, note: 'light raised' },
  { id: 'death', anim: 'death', hero: { origin: 'templar' }, note: 'arms fall away' },
];
void VIEW_ANIM_IDS;

for (const d of DEMOS) {
  const info = VIEW_ANIMS[d.anim];
  const n = d.anim === 'idle' ? 8 : info.frames;
  const step = d.anim === 'idle' ? 500 : 100;
  const cols = Math.min(n, 7);
  const rows = Math.ceil(n / cols);
  const opts = (t: number): HeroViewOptions => ({ anim: d.anim, tMs: t, prop: d.prop });
  entries.push({
    group: animations,
    id: `${d.id}_strip`,
    w: cols * FP_W,
    h: rows * FP_H,
    scale: 1,
    label: `${d.anim} · ${d.note} · ${n} frames at 10 fps${info.impactMs !== null ? ` · impact at ${info.impactMs} ms` : ''}`,
    draw(ctx) {
      const out = new PixelBuffer(cols * FP_W, rows * FP_H);
      const ap = sampleAppearance(d.hero);
      for (let i = 0; i < n; i++) {
        const f = frame(ap, opts(i * step));
        const x = (i % cols) * FP_W;
        const y = Math.floor(i / cols) * FP_H;
        out.blit(f, x, y);
        const hit = info.impactMs !== null && i * step === info.impactMs;
        drawText(out, `${i}${hit ? ' IMPACT' : ''}`, x + 3, y + 3, hit ? PAL.blood[6]! : PAL.bone[4]!);
        if (i % cols) out.vline(x, y, y + FP_H - 1, PAL.stone[0]!);
      }
      putBuffer(ctx, out);
    },
  });
  entries.push({
    group: animations,
    id: d.id,
    w: FP_W,
    h: FP_H,
    scale: 2,
    animated: true,
    label: `${d.anim} loop · ${d.note}`,
    draw(ctx, t) {
      const pause = info.loop ? 0 : 500;
      const period = info.durationMs + pause;
      putBuffer(ctx, frame(sampleAppearance(d.hero), opts(info.loop ? t : Math.min(t % period, info.durationMs - 1))));
    },
  });
}

export const fpCatalogEntries = entries;
