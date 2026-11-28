// Catalog group `hud`: the exploration / battle HUD and the inventory overlay over a placeholder corridor, and the
// item icon sheet.

import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import { PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y, HUMAN_HEIGHT, RANK_DIST, RANK_LANE } from '../types';
import { drawBattleHud, type BattleHud } from './battle';
import { drawInventoryOverlay, type InventoryOverlay } from './inventory';
import { corridorBackdrop } from './backdrop';
import { drawExplorationHud, type ExplorationHud, type Minimap } from './exploration';
import { CELL, HUD_ITEM_IDS, drawItemIcon, drawItemWell, itemSize, type Rarity } from './items';

/** Every icon in its well, shelf-packed; rarities cycle so the glow frames show. */
export function itemIconSheet(): PixelBuffer {
  const W = 392;
  const pad = 4;
  const order = [...HUD_ITEM_IDS].sort((a, b) => itemSize(b).h - itemSize(a).h || itemSize(b).w - itemSize(a).w);
  const rar: Rarity[] = ['common', 'magic', 'rare', 'cursed', 'relic'];
  // layout pass
  const pos: { id: (typeof order)[number]; x: number; y: number }[] = [];
  let x = pad;
  let y = 12;
  let rowH = 0;
  for (const id of order) {
    const { w, h } = itemSize(id);
    if (x + w * CELL > W - pad) {
      x = pad;
      y += rowH + pad;
      rowH = 0;
    }
    pos.push({ id, x, y });
    x += w * CELL + pad;
    rowH = Math.max(rowH, h * CELL);
  }
  const H = y + rowH + pad;
  const g = new PixelBuffer(W, H).clear(PAL.stone[1]!);
  drawText(g, 'ITEM ICONS · 24 PX PER CELL · RARITY GLOW BY SLOT', pad, 3, PAL.bone[5]!);
  pos.forEach(({ id, x: px, y: py }, i) => {
    const { w, h } = itemSize(id);
    drawItemWell(g, px, py, w * CELL, h * CELL, rar[i % rar.length]);
    drawItemIcon(g, id, px, py);
  });
  return g;
}

const backdrop = (light: number, enemies = 0): PixelBuffer => corridorBackdrop({ light, enemies });

/** A sample level DAG: 9 rows, the hero three rooms in. */
export const SAMPLE_MINIMAP: Minimap = {
  rows: [
    [{ kind: 'start', next: [0, 1], visited: true }],
    [{ kind: 'combat', next: [0], visited: true }, { kind: 'curio', next: [1, 2] }],
    [{ kind: 'treasure', next: [0, 1], visited: true }, { kind: 'combat', next: [1] }, { kind: 'trap', next: [2] }],
    [{ kind: 'combat', next: [0], visited: true, current: true }, { kind: 'shrine', next: [1, 2] }, { kind: 'combat', next: [2] }],
    [{ kind: 'elite', next: [0] }, { kind: 'rest', next: [0, 1] }, { kind: 'event', next: [1] }],
    [{ kind: 'merchant', next: [0] }, { kind: 'combat', next: [0, 1] }],
    [{ kind: 'rest', next: [0] }, { kind: 'treasure', next: [0] }],
    [{ kind: 'boss' }],
  ],
};

const exploration = (light: number): ExplorationHud => ({
  light,
  depth: 2,
  level: 7,
  rations: light > 50 ? 4 : 1,
  torches: light > 50 ? 2 : 0,
  gold: light > 50 ? 147 : 38,
  compass: 'E',
  minimap: SAMPLE_MINIMAP,
  belt: [{ id: 'blood_vial', count: 3 }, 'bandage', { id: 'fire_bomb', count: 2, rarity: 'magic' }, null],
  offHand: light > 50 ? 'lantern' : 'torch',
});

/** Where an enemy plate anchors for rank r (above the head of a 0.85-unit enemy at RANK_DIST[r]). */
export function plateAnchor(r: number): { x: number; y: number; feet: number; head: number } {
  const sc = FP_FOCAL / RANK_DIST[r]!;
  const x = Math.round(FP_W / 2 + RANK_LANE[r]! * sc);
  const feet = Math.round(HORIZON_Y + EYE_HEIGHT * sc);
  const head = Math.round(feet - HUMAN_HEIGHT * sc);
  return { x, y: head - 4, feet, head };
}

export function sampleBattle(): BattleHud {
  const a = [0, 1, 2].map(plateAnchor);
  return {
    turnOrder: [
      { kind: 'hero', hpFrac: 0.62 },
      { kind: 'skeleton_soldier', hpFrac: 0.35 },
      { kind: 'ghoul', hpFrac: 0.9 },
      { kind: 'crypt_acolyte', hpFrac: 1 },
      { kind: 'hero', hpFrac: 0.62 },
      { kind: 'skeleton_soldier', hpFrac: 0.35 },
      { kind: 'ghoul', hpFrac: 0.9 },
    ],
    plates: [
      {
        ...a[0]!,
        rank: 0,
        name: 'Skeleton Soldier',
        hpFrac: 0.35,
        parts: { head: 'ok', torso: 'hurt', armL: 'severed', armR: 'ok', legL: 'ok', legR: 'mangled' },
        statuses: ['bleed', 'marked', 'stun'],
        intent: 'attack',
        focused: true,
      },
      {
        ...a[1]!,
        rank: 1,
        name: 'Ghoul',
        hpFrac: 0.9,
        parts: { head: 'ok', torso: 'ok', armL: 'hurt', armR: 'ok', legL: 'ok', legR: 'ok' },
        statuses: ['blight'],
        intent: 'defend',
      },
      {
        ...a[2]!,
        rank: 2,
        name: 'Crypt Acolyte',
        hpFrac: 1,
        parts: { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' },
        statuses: ['guard', 'hallowed'],
        intent: 'curse',
      },
    ],
    damageNumbers: [
      { x: a[0]!.x - 10, y: a[0]!.head + 60, value: 27, kind: 'crit', ageMs: 120 },
      { x: a[0]!.x + 34, y: a[0]!.head + 92, value: 4, kind: 'bleed', ageMs: 380 },
      { x: a[1]!.x + 8, y: a[1]!.head + 26, value: 9, kind: 'slash', ageMs: 820 },
    ],
    hero: {
      hp: 34,
      maxHp: 55,
      essence: 12,
      maxEssence: 20,
      stress: 118,
      parts: { head: 'ok', torso: 'hurt', armL: 'ok', armR: 'ok', legL: 'mangled', legR: 'ok' },
      eyes: ['intact', 'injured'],
    },
    belt: [{ id: 'blood_vial', count: 3 }, 'bandage', { id: 'fire_bomb', count: 2, rarity: 'magic' }, { id: 'holy_water', rarity: 'rare' }],
    scrolls: [
      { name: 'Pyre', charges: 2, maxCharges: 3, element: 'fire' },
      { name: 'Grave Chill', charges: 1, maxCharges: 2, element: 'frost', cooldown: 0.5 },
      { name: 'Hemoplague', charges: 0, maxCharges: 2, element: 'blood' },
    ],
    speed: 2,
    log: [
      'The skeleton soldier raises its rusted blade.',
      'Your longsword *shears off* its left arm. Marrow dust and black ichor.',
      'CRIT! You split its pelvis: *27* - the leg hangs by sinew.',
    ],
    light: 64,
    round: 3,
  };
}

function battleFrame(): PixelBuffer {
  const g = backdrop(0.64, 3);
  drawBattleHud(g, sampleBattle());
  return quantize(g);
}

export function sampleInventory(): InventoryOverlay {
  return {
    equipment: {
      head: { id: 'iron_sallet', rarity: 'magic' },
      chest: { id: 'hunter_coat', rarity: 'rare' },
      hands: { id: 'chain_gauntlets' },
      legs: { id: 'leather_greaves' },
      feet: { id: 'hunter_boots', rarity: 'magic' },
      neck: { id: 'rosary', rarity: 'relic' },
      medallion: { id: 'blood_medallion', rarity: 'cursed' },
      ring1: { id: 'iron_band' },
      ring2: { id: 'blood_ruby_ring', rarity: 'rare' },
      mainHand: { id: 'longsword', rarity: 'magic' },
      offHand: { id: 'lantern' },
      belt: { id: 'leather_belt' },
      backpack: { id: 'rucksack' },
      pouch: { id: 'reliquary_pouch' },
    },
    backpack: {
      name: 'Rucksack',
      cols: 5,
      rows: 4,
      items: [
        { id: 'tome_pyre', x: 0, y: 0, rarity: 'rare' },
        { id: 'scroll_pyre', x: 2, y: 0, rarity: 'magic' },
        { id: 'silver_chalice', x: 3, y: 0 },
        { id: 'oil_painting', x: 0, y: 2, rarity: 'relic' },
        { id: 'ration', x: 3, y: 2, count: 3 },
        { id: 'bandage', x: 4, y: 2, count: 2 },
        { id: 'flintlock_pistol', x: 3, y: 3, rarity: 'magic' },
      ],
    },
    pockets: ['crypt_key', { id: 'gold_coins', count: 47 }, { id: 'ruby', rarity: 'rare' }, null],
    belt: [{ id: 'blood_vial', count: 3 }, 'bandage', { id: 'fire_bomb', count: 2, rarity: 'magic' }],
    pouch: {
      cols: 2,
      rows: 2,
      items: [
        { id: 'saint_finger_bone', x: 0, y: 0, rarity: 'relic' },
        { id: 'rune_blood', x: 1, y: 0, rarity: 'rare' },
        { id: 'quicksilver_bullets', x: 0, y: 1, count: 9 },
      ],
    },
    gold: 147,
    armour: 16,
    held: {
      id: 'stiletto',
      rarity: 'rare',
      x: 312,
      y: 30,
      target: { grid: 'backpack', cx: 4, cy: 0, valid: true },
      tooltip: {
        name: 'Honed Stiletto of Embers',
        rarity: 'rare',
        kind: 'Dagger - one hand - 1x2',
        lines: [
          { text: '3-6 pierce damage', tone: 'base' },
          { text: '+8% crit  +10 speed', tone: 'implicit' },
          { text: '+3% critical chance', tone: 'affix' },
          { text: '+9% damage with fire', tone: 'affix' },
          { text: '+2 perception', tone: 'affix' },
          { text: 'Requires AGI 12', tone: 'req' },
          { text: 'Still warm from the last throat.', tone: 'flavor' },
        ],
        value: 128,
      },
    },
  };
}

function inventoryFrame(): PixelBuffer {
  const g = backdrop(0.8);
  drawInventoryOverlay(g, sampleInventory());
  return quantize(g);
}

function explorationFrame(light: number): PixelBuffer {
  const g = backdrop(light / 100);
  drawExplorationHud(g, exploration(light));
  return quantize(g);
}

export const fpCatalogEntries: GalleryEntry[] = [
  {
    id: 'hud_exploration_light100',
    group: 'hud',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'exploration HUD at light 100 (radiant): light plaque + counts, compass + DAG minimap card, slim belt deck',
    draw: (ctx) => putBuffer(ctx, explorationFrame(100)),
  },
  {
    id: 'hud_exploration_light20',
    group: 'hud',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'exploration HUD at light 20 (dark): guttering torch, dark band, edge vignette',
    draw: (ctx) => putBuffer(ctx, explorationFrame(20)),
  },
  {
    id: 'hud_battle',
    group: 'hud',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'battle HUD: turn order strip, rank-scaled enemy plates, damage numbers (crit / bleed / slash), log, hero deck',
    draw: (ctx) => putBuffer(ctx, battleFrame()),
  },
  {
    id: 'hud_inventory_overlay',
    group: 'hud',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'inventory overlay: veiled view, equipment doll, rucksack 5x4, pockets, belt, reliquary pouch, held item + tooltip',
    draw: (ctx) => putBuffer(ctx, inventoryFrame()),
  },
  {
    id: 'item_icons',
    group: 'hud',
    w: 392,
    h: itemIconSheet().h,
    scale: 3,
    label: 'item silhouettes at their grid sizes (docs/systems/items.md), rarity glow frames cycling',
    draw: (ctx) => putBuffer(ctx, quantize(itemIconSheet())),
  },
  {
    id: 'hud_backdrop',
    group: 'hud',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'placeholder corridor the overlays are judged on (not the renderer)',
    draw: (ctx) => putBuffer(ctx, quantize(backdrop(0.9, 3))),
  },
];
