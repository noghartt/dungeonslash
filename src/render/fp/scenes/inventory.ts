// The Dungeonbound-like inventory over the live view: the corridor stays readable through a light veil in the
// middle of the frame, the equipment doll stands on the left, the rucksack / belt / pockets on the right and the
// reliquary pouch at the bottom centre.
//
// `drawInventoryOverlay` (fp/hud) lays its panels edge to edge over the whole frame; here the same panels are drawn
// into an off-screen buffer and re-seated so the centre and the top of the view stay open.

import { PixelBuffer } from '../../pixel/buffer';
import { FP_H, FP_W } from '../types';
import { FOG } from '../core';
import { drawInventoryOverlay, type InventoryOverlay } from '../hud/inventory';
import { CELL } from '../hud/items';
import { veil } from '../hud/paint';
import { stageCorridor } from './corridor';
import type { ComposedScene, FpSceneDef } from './scene';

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
    // a stiletto lifted off the grid, about to drop into the free column
    held: { id: 'stiletto', rarity: 'rare', x: 318, y: 26, target: { grid: 'backpack', cx: 4, cy: 0, valid: true } },
  };
}

/** Where fp/hud lays its panels (hud/inventory.ts) and where this scene seats them: [sx, sy, w, h, dx, dy]. */
function seats(o: InventoryOverlay): readonly (readonly [number, number, number, number, number, number])[] {
  const packW = o.backpack.cols * CELL + 20;
  const packH = o.backpack.rows * CELL + 32;
  const sideW = 4 * (CELL + 3) + 17;
  const pouchH = o.pouch.rows * CELL + 36;
  const right = FP_W - 4 - packW;
  return [
    [4, 4, 196, 262, 4, 4], // equipment doll: stays
    [206, 4, packW, packH, right, 4], // rucksack: to the right edge
    [352, 64, sideW, 56, right + packW - sideW, 8 + packH], // belt under it
    [352, 4, sideW, 56, right + packW - sideW, 68 + packH], // pockets under the belt
    [352, 124, sideW, pouchH, 214, FP_H - 4 - pouchH], // reliquary pouch + purse: bottom centre
  ];
}

const sheets = new WeakMap<InventoryOverlay, PixelBuffer>();

/** The panels of `drawInventoryOverlay` on their own sheet (drawn once per inventory state object). */
function panelSheet(o: InventoryOverlay): PixelBuffer {
  let sheet = sheets.get(o);
  if (!sheet) {
    sheet = new PixelBuffer(FP_W, FP_H);
    drawInventoryOverlay(sheet, o);
    sheets.set(o, sheet);
  }
  return sheet;
}

/**
 * Draw the inventory over `frame`, leaving the centre and top of the view open under a light veil. The panels are
 * cached per `o` object: pass a new object when the inventory changes.
 */
export function drawSeatedInventory(frame: PixelBuffer, o: InventoryOverlay): void {
  veil(frame, 0, 0, FP_W, FP_H, 1, 0.28);
  const sheet = panelSheet(o);
  for (const [sx, sy, w, h, dx, dy] of seats(o)) {
    for (let y = 0; y < h; y++) {
      const srow = (sy + y) * FP_W + sx;
      const drow = (dy + y) * FP_W + dx;
      if (sy + y >= FP_H || dy + y >= FP_H) break;
      for (let x = 0; x < w; x++) if (sx + x < FP_W && dx + x < FP_W) frame.data[drow + x] = sheet.data[srow + x]!;
    }
  }
}

let sample: InventoryOverlay | undefined;

function inventoryOverlay(tMs: number): ComposedScene {
  const st = stageCorridor(100, tMs);
  const inv = (sample ??= sampleInventory());
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame) {
      drawSeatedInventory(frame, inv);
    },
  };
}

export const INVENTORY_SCENES: FpSceneDef[] = [
  { id: 'inventory_overlay', label: 'inventory over the live corridor: doll left, rucksack / belt / pockets right, reliquary pouch below; the view stays readable through a light veil', animated: true, compose: inventoryOverlay },
];
