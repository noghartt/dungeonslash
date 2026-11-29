// Item icon generator for the first-person HUD and the inventory overlay. Every icon is drawn at its real grid size
// (24 px per cell, W×H from docs/systems/items.md), light from the upper left, 1 px ink outline around the
// silhouette, palette colours only. See ../items/finish for the forge finishes and inspect engraving pass.
import type { ItemBaseId } from '../../../data/ids';
import { ITEM_BASE_DEFS } from '../../../data/items';
import { curio } from '../items/curios';
import { fitMargin, itemArtRaw } from '../../icons/art/items';
import { finishItem, inspectItem, type ItemArtOptions } from '../items/finish';
export type { ItemArtOptions } from '../items/finish';

import { PixelBuffer, ellipsePixels } from '../../pixel/buffer';
import { cachedBuffer } from '../../pixel/cache';
import { bayer4 } from '../../pixel/dither';
import { MAT, tone, type Material } from '../../pixel/materials';
import { INK, PAL } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { noise3 } from '../../pixel/prng';
import { BL, BN, FL, GO, RU, S, ST, TE, VI, ballFill, blade, clamp, facing, rot90, vramp } from './paint';

/** One inventory cell in pixels. */
export const CELL = 24;

export type Rarity = 'common' | 'magic' | 'rare' | 'cursed' | 'relic';

/** Grid sizes (cells, W×H, unrotated) of every item this generator draws; from docs/systems/items.md. */
const HUD_SAMPLES = {
  rusted_shortsword: [1, 3],
  longsword: [1, 4],
  stiletto: [1, 2],
  serrated_cleaver: [1, 3],
  mace: [1, 3],
  hatchet: [1, 2],
  gravedigger_shovel: [1, 5],
  flintlock_pistol: [2, 1],
  lantern: [1, 2],
  torch: [1, 2],
  wooden_buckler: [2, 2],
  grimoire_catalyst: [2, 2],
  iron_sallet: [2, 2],
  bone_crown: [2, 1],
  hunter_coat: [2, 3],
  chain_gauntlets: [2, 2],
  leather_greaves: [2, 2],
  hunter_boots: [2, 2],
  rosary: [1, 1],
  medallion_of_saints: [1, 1],
  blood_medallion: [1, 1],
  iron_band: [1, 1],
  blood_ruby_ring: [1, 1],
  silver_ring: [1, 1],
  leather_belt: [2, 1],
  rucksack: [3, 3],
  reliquary_pouch: [1, 2],
  bandage: [1, 1],
  tourniquet: [1, 1],
  blood_vial: [1, 1],
  greater_blood_vial: [1, 1],
  laudanum: [1, 1],
  holy_water: [1, 1],
  antidote: [1, 1],
  ration: [1, 1],
  torch_bundle: [1, 2],
  fire_bomb: [1, 1],
  throwing_knives: [1, 1],
  quicksilver_bullets: [1, 1],
  rune_blood: [1, 1],
  scroll_pyre: [1, 2],
  tome_pyre: [2, 2],
  crypt_key: [1, 1],
  gold_coins: [1, 1],
  silver_chalice: [1, 2],
  ruby: [1, 1],
  saint_finger_bone: [1, 1],
  cursed_idol: [1, 2],
  oil_painting: [3, 2],
} as const satisfies Record<string, readonly [number, number]>;

type SampleId = keyof typeof HUD_SAMPLES;
export type HudItemId = ItemBaseId;
/** Original HUD demonstration plate; the items catalog covers the full registry. */
export const HUD_ITEM_IDS = Object.keys(HUD_SAMPLES) as SampleId[];
export const ITEM_SIZES = Object.fromEntries(ITEM_BASE_DEFS.map(d => [d.id, [d.size.w, d.size.h] as const])) as Record<ItemBaseId, readonly [number, number]>;

/** Display names (title case is rendered upper case by the 3×5 font). */
export const ITEM_NAMES: Record<HudItemId, string> = {
  ...Object.fromEntries(ITEM_BASE_DEFS.map(d => [d.id, d.name])) as Record<HudItemId, string>,
  rusted_shortsword: 'Rusted Shortsword', longsword: 'Longsword', stiletto: 'Stiletto', serrated_cleaver: 'Serrated Cleaver',
  mace: 'Mace', hatchet: 'Hatchet', gravedigger_shovel: "Gravedigger's Shovel", flintlock_pistol: 'Flintlock Pistol',
  lantern: 'Lantern', torch: 'Torch', wooden_buckler: 'Wooden Buckler', grimoire_catalyst: 'Grimoire',
  iron_sallet: 'Iron Sallet', bone_crown: 'Bone Crown', hunter_coat: "Hunter's Coat", chain_gauntlets: 'Chain Gauntlets',
  leather_greaves: 'Leather Greaves', hunter_boots: "Hunter's Boots", rosary: 'Rosary', medallion_of_saints: 'Medallion of Saints',
  blood_medallion: 'Blood Medallion', iron_band: 'Iron Band', blood_ruby_ring: 'Blood Ruby Ring', silver_ring: 'Silver Ring',
  leather_belt: 'Leather Belt', rucksack: 'Rucksack', reliquary_pouch: 'Reliquary Pouch', bandage: 'Bandage',
  tourniquet: 'Tourniquet', blood_vial: 'Blood Vial', greater_blood_vial: 'Greater Blood Vial', laudanum: 'Laudanum',
  holy_water: 'Holy Water', antidote: 'Antidote', ration: 'Ration', torch_bundle: 'Torch Bundle', fire_bomb: 'Fire Bomb',
  throwing_knives: 'Throwing Knives', quicksilver_bullets: 'Quicksilver Bullets', rune_blood: 'Rune of Blood',
  scroll_pyre: 'Scroll of Pyre', tome_pyre: 'Tome of Pyre', crypt_key: 'Crypt Key', gold_coins: 'Gold Coins',
  silver_chalice: 'Silver Chalice', ruby: 'Ruby', saint_finger_bone: "Saint's Finger Bone", cursed_idol: 'Cursed Idol',
  oil_painting: 'Oil Painting',
};

/** Rarity colour roles (ART_DIRECTION §3): text / glow colour, and the frame material that pairs with it. */
export const RARITY_COLOR: Record<Rarity, number> = {
  common: BN[5]!,
  magic: TE[6]!,
  rare: GO[6]!,
  cursed: VI[6]!,
  relic: RU[7]!,
};
/** The dim glow tone of a rarity (inner cell tint). */
export const RARITY_GLOW: Record<Rarity, readonly [number, number]> = {
  common: [S[2]!, S[3]!],
  magic: [TE[1]!, TE[3]!],
  rare: [GO[1]!, GO[3]!],
  cursed: [VI[1]!, VI[3]!],
  relic: [RU[2]!, RU[5]!],
};

export function itemSize(id: HudItemId, rotated = false): { w: number; h: number } {
  const [w, h] = ITEM_SIZES[id];
  return rotated ? { w: h, h: w } : { w, h };
}

// ---- drawers -------------------------------------------------------------------------------------------------

type Drawer = (g: PixelBuffer) => void;

const wood = (x: number, y: number, s: number): number => tone(MAT.wood, s, x, y);
const grain = (x: number, y: number, base: number): number => {
  const n = noise3(x >> 1, y * 3, 41);
  return n < 0.12 ? RU[base - 1]! : n > 0.92 ? RU[base + 1]! : RU[base]!;
};

/** Wrapped leather grip: alternating bands. */
function grip(g: PixelBuffer, cx: number, y0: number, y1: number, hw: number): void {
  for (let y = y0; y <= y1; y++) {
    const band = (y - y0) % 3;
    for (let x = cx - hw; x <= cx + hw; x++) {
      const lit = x < cx ? 1 : x === cx ? 0 : -1;
      g.set(x, y, band === 2 ? RU[1]! : RU[2 + (lit > 0 ? 2 : lit === 0 ? 1 : 0)]!);
    }
  }
}

function pommel(g: PixelBuffer, cx: number, cy: number, r: number, m: Material = MAT.gold): void {
  g.fillCircle(cx, cy, r, ballFill(m, cx, cy, r));
}

function crossguard(g: PixelBuffer, cx: number, y: number, hw: number, h = 3): void {
  g.fillRect(cx - hw, y, hw * 2 + 1, h, (x, yy) => (yy === y ? ST[7]! : x < cx ? ST[5]! : ST[4]!));
  g.hline(cx - hw, cx + hw, y + h - 1, ST[2]!);
  g.set(cx - hw, y, ST[8]!);
  g.fillRect(cx - hw - 1, y - 1, 2, h + 1, (x, yy) => (yy < y + 1 ? GO[4]! : GO[2]!));
  g.fillRect(cx + hw, y - 1, 2, h + 1, (x, yy) => (yy < y + 1 ? GO[3]! : GO[1]!));
}

function bloodDrops(g: PixelBuffer, pts: readonly (readonly [number, number])[], undead = false): void {
  pts.forEach(([x, y], i) => g.set(x, y, undead ? BL[i % 2 ? 2 : 3]! : BL[i % 3 === 0 ? 6 : i % 3 === 1 ? 4 : 3]!));
}

const DRAW: Record<SampleId, Drawer> = {
  longsword(g) {
    blade(g, 12, 3, 64, 3, 9, { fuller: true });
    g.set(11, 26, ST[8]!);
    g.set(11, 40, ST[8]!);
    bloodDrops(g, [[13, 14], [14, 16], [13, 17], [12, 20]]);
    crossguard(g, 12, 65, 8);
    grip(g, 12, 69, 84, 1);
    pommel(g, 12, 88, 3);
    g.set(11, 87, GO[7]!);
  },
  rusted_shortsword(g) {
    blade(g, 12, 3, 44, 3, 7, { rust: 0.35 });
    // nicks in the edge
    for (const y of [15, 22, 33]) g.set(15, y, 0);
    g.fillRect(4, 45, 17, 3, (x, y) => (y === 45 ? RU[5]! : x < 12 ? RU[4]! : RU[3]!));
    g.hline(4, 20, 47, RU[2]!);
    grip(g, 12, 48, 61, 1);
    pommel(g, 12, 65, 3, MAT.rustyIron);
  },
  stiletto(g) {
    blade(g, 12, 3, 28, 1, 6);
    g.fillRect(7, 29, 11, 2, (x) => (x < 12 ? ST[6]! : ST[4]!));
    g.hline(7, 17, 30, ST[2]!);
    g.fillRect(6, 28, 2, 3, ST[3]!);
    g.fillRect(17, 28, 2, 3, ST[3]!);
    grip(g, 12, 31, 40, 1);
    g.fillCircle(12, 43, 2, ballFill(MAT.steel, 12, 43, 2));
    g.set(12, 43, ST[1]!);
  },
  serrated_cleaver(g) {
    // a wide butcher's blade with a saw back; old blood in the teeth
    const top = 4;
    const bot = 42;
    for (let y = top; y <= bot; y++) {
      const l = 6 + (y < top + 4 ? top + 4 - y : 0);
      const r = 17;
      for (let x = l; x <= r; x++) {
        let c = x === l ? ST[7]! : x < 10 ? ST[6]! : x < 14 ? ST[5]! : ST[4]!;
        if (x >= 15 && (y + x) % 3 === 0) c = ST[3]!;
        g.set(x, y, c);
      }
      if (y % 3 === 0) g.set(18, y, ST[3]!);
      if (y % 3 === 1) g.set(18, y, ST[2]!);
    }
    for (let y = top + 6; y < bot - 2; y++) if (noise3(y, 3, 7) < 0.4) g.set(17 + (y % 2), y, BL[y % 4 === 0 ? 5 : 3]!);
    bloodDrops(g, [[8, 30], [9, 31], [8, 33], [10, 36], [9, 37]]);
    g.vline(8, 12, 40, ST[7]!);
    g.fillRect(9, 43, 9, 3, (x) => (x < 13 ? ST[5]! : ST[3]!));
    grip(g, 12, 46, 62, 1);
    g.fillRect(11, 63, 3, 4, ST[4]!);
    g.set(11, 63, ST[6]!);
  },
  mace(g) {
    // flanged iron head on a wooden haft
    g.fillRect(11, 20, 3, 46, (x, y) => (x === 11 ? RU[5]! : x === 12 ? grain(x, y, 4) : RU[2]!));
    // seven flanges seen from the side: outer ones as blades, the middle one face-on
    g.fillPolygon([[12, 2], [19, 7], [20, 15], [12, 21], [4, 15], [5, 7]], (x, y) => tone(MAT.darkSteel, facing(x, y, 10, 8, 9), x, y));
    for (const [x, c] of [[6, ST[6]!], [9, ST[7]!], [12, ST[5]!], [15, ST[4]!], [18, ST[3]!]] as const) {
      g.line(x, 5 + Math.abs(x - 12) * 0.3, x, 18 - Math.abs(x - 12) * 0.3, c);
      g.line(x + 1, 5 + Math.abs(x - 12) * 0.3, x + 1, 18 - Math.abs(x - 12) * 0.3, ST[1]!);
    }
    g.fillRect(11, 1, 3, 3, (x) => (x === 11 ? ST[7]! : ST[4]!));
    g.set(9, 6, ST[8]!);
    g.fillRect(10, 19, 5, 3, (x) => (x < 12 ? ST[5]! : ST[3]!));
    g.fillRect(10, 58, 5, 2, ST[3]!);
    grip(g, 12, 60, 66, 1);
    pommel(g, 12, 68, 2, MAT.steel);
  },
  hatchet(g) {
    g.fillRect(11, 8, 3, 36, (x, y) => (x === 11 ? RU[5]! : x === 12 ? grain(x, y, 4) : RU[2]!));
    const head: [number, number][] = [[10, 6], [15, 6], [15, 11], [10, 12], [6, 17], [3, 19], [2, 9], [5, 8]];
    g.fillPolygon(head, (x, y) => (x <= 3 ? ST[7]! : tone(MAT.steel, facing(x, y, 8, 11, 7) - 0.2)));
    g.vline(3, 9, 18, ST[8]!);
    g.fillRect(16, 7, 3, 4, ST[3]!);
    bloodDrops(g, [[4, 17], [5, 15], [3, 13]]);
    g.hline(11, 13, 38, RU[1]!);
    g.hline(11, 13, 40, RU[1]!);
  },
  gravedigger_shovel(g) {
    // D-grip
    g.strokeRect(7, 3, 11, 9, RU[4]!);
    g.hline(8, 16, 3, RU[5]!);
    g.hline(8, 16, 11, RU[2]!);
    g.vline(17, 4, 10, RU[2]!);
    g.fillRect(11, 12, 3, 4, RU[3]!);
    // the long ash haft
    g.fillRect(11, 14, 3, 66, (x, y) => (x === 11 ? RU[5]! : x === 12 ? grain(x, y, 4) : RU[2]!));
    // iron collar with rivets
    g.fillRect(9, 76, 7, 9, (x, y) => (x < 12 ? ST[5]! : ST[3]!));
    g.set(10, 78, ST[7]!);
    g.set(10, 82, ST[7]!);
    // the spade: worn iron with a rolled top, grave dirt caked at the bottom
    const spade: [number, number][] = [[4, 85], [20, 85], [20, 106], [17, 113], [12, 117], [7, 113], [4, 106]];
    g.fillPolygon(spade, (x, y) => {
      const s = facing(x, y, 10, 92, 12);
      let c = tone(MAT.steel, s * 0.9 - 0.15, x, y);
      const dirt = (y - 98) / 18 + (noise3(x, y, 5) - 0.5) * 0.5;
      if (dirt > 0.35) c = dirt > 0.8 ? RU[1]! : RU[2 + ((x + y) % 2)]!;
      if (noise3(x >> 1, y >> 1, 9) < 0.08) c = RU[4]!;
      return c;
    });
    g.hline(4, 20, 85, ST[7]!);
    g.hline(5, 19, 86, ST[4]!);
    g.vline(4, 86, 105, ST[6]!);
    g.vline(12, 87, 110, ST[3]!);
    // a knuckle bone stuck in the dirt
    g.set(15, 109, BN[5]!);
    g.set(16, 109, BN[6]!);
    g.set(16, 110, BN[4]!);
  },
  flintlock_pistol(g) {
    // barrel (muzzle left)
    g.fillRect(3, 6, 30, 4, (x, y) => (y === 6 ? ST[7]! : y === 7 ? ST[6]! : y === 8 ? ST[4]! : ST[2]!));
    g.fillRect(2, 5, 3, 6, (x, y) => (y < 7 ? ST[6]! : ST[3]!));
    g.set(2, 8, INK);
    g.fillRect(9, 5, 2, 1, ST[7]!);
    // walnut stock with a long forestock under the barrel and a curved butt
    g.fillRect(12, 10, 22, 3, (x, y) => wood(x, y, y === 10 ? 0.6 : -0.2));
    const butt: [number, number][] = [[30, 7], [38, 6], [45, 12], [46, 18], [41, 20], [35, 15], [30, 13]];
    g.fillPolygon(butt, (x, y) => (noise3(x, y, 3) < 0.1 ? RU[2]! : wood(x, y, facing(x, y, 36, 9, 8))));
    // brass butt cap
    g.line(41, 20, 46, 18, GO[3]!);
    g.line(45, 12, 46, 17, GO[4]!);
    // lock plate, hammer and frizzen
    g.fillRect(27, 8, 7, 4, (x, y) => (y === 8 ? ST[7]! : ST[5]!));
    g.set(28, 9, ST[8]!);
    g.fillRect(29, 4, 2, 4, ST[6]!);
    g.set(28, 3, ST[7]!);
    g.set(29, 3, ST[6]!);
    g.fillRect(25, 5, 2, 3, ST[4]!);
    // trigger and guard
    g.vline(31, 13, 15, ST[6]!);
    g.line(28, 13, 28, 16, GO[3]!);
    g.line(28, 16, 34, 16, GO[3]!);
    g.set(34, 15, GO[4]!);
    // silver inlay
    g.set(40, 11, ST[8]!);
    g.set(41, 12, ST[7]!);
  },
  lantern(g) {
    // bail and cap
    g.strokeEllipse(8, 1, 9, 8, ST[5]!);
    g.fillRect(8, 6, 9, 4, (x, y) => (y === 6 ? ST[6]! : x < 12 ? ST[4]! : ST[3]!));
    g.fillPolygon([[6, 10], [18, 10], [20, 13], [4, 13]], (x, y) => (y === 10 ? ST[6]! : x < 12 ? ST[5]! : ST[3]!));
    // glass with the flame (emissive look)
    g.fillRect(6, 13, 13, 22, (x, y) => {
      const d = Math.hypot((x - 12) / 4, (y - 24) / 7);
      if (d < 0.45) return y < 22 ? GO[7]! : GO[6]!;
      if (d < 0.8) return GO[5]!;
      if (d < 1.15) return bayer4(x, y) < 0.5 ? GO[4]! : GO[3]!;
      return x < 9 ? GO[3]! : GO[2]!;
    });
    g.fillPolygon([[12, 17], [14, 22], [12, 26], [10, 22]], GO[7]!);
    // iron cage bars
    for (const x of [5, 12, 19]) g.vline(x, 13, 35, x === 5 ? ST[6]! : x === 12 ? ST[3]! : ST[2]!);
    g.hline(5, 19, 24, ST[3]!);
    g.set(7, 15, BN[7]!);
    g.set(7, 16, BN[6]!);
    // base
    g.fillPolygon([[4, 35], [20, 35], [18, 40], [6, 40]], (x, y) => (y === 35 ? ST[6]! : x < 12 ? ST[4]! : ST[2]!));
    g.hline(7, 17, 41, ST[2]!);
  },
  torch(g) {
    // pitch-soaked rags on a stick, burning
    g.fillRect(11, 18, 3, 27, (x, y) => (x === 11 ? RU[5]! : x === 12 ? grain(x, y, 3) : RU[1]!));
    g.fillPolygon([[8, 14], [16, 14], [15, 22], [9, 22]], (x, y) => ((y + (x >> 1)) % 3 === 0 ? S[1]! : x < 12 ? RU[2]! : RU[1]!));
    g.hline(8, 16, 17, S[2]!);
    g.hline(9, 15, 20, S[2]!);
    // flame tongues
    const fl = (x: number, y: number): number => {
      const d = Math.hypot((x - 12) / 4.5, (y - 10) / 7);
      return d < 0.35 ? GO[7]! : d < 0.6 ? GO[6]! : d < 0.85 ? GO[5]! : GO[3]!;
    };
    g.fillPolygon([[7, 15], [8, 8], [10, 10], [11, 2], [13, 7], [15, 4], [16, 9], [17, 15]], fl);
    g.set(15, 1, GO[4]!);
    g.set(8, 5, GO[3]!);
  },
  wooden_buckler(g) {
    g.fillCircle(24, 24, 20, (x, y) => {
      const plank = Math.floor((x - 4) / 7);
      const s = facing(x, y, 24, 24, 20) * 0.6;
      let c = wood(x, y, s + (plank % 2 ? -0.25 : 0.1));
      if ((x - 4) % 7 === 0) c = RU[1]!;
      return c;
    });
    g.strokeEllipse(4, 4, 41, 41, (x, y) => tone(MAT.darkSteel, facing(x, y, 24, 24, 20)));
    g.strokeEllipse(5, 5, 39, 39, (x, y) => tone(MAT.darkSteel, facing(x, y, 24, 24, 20) - 0.3));
    g.fillCircle(24, 24, 6, ballFill(MAT.steel, 24, 24, 6));
    g.set(22, 22, ST[8]!);
    for (const [x, y] of [[24, 8], [24, 40], [8, 24], [40, 24]] as const) {
      g.set(x, y, ST[7]!);
      g.set(x + 1, y + 1, ST[2]!);
    }
    // gouges and blood
    g.line(14, 12, 19, 18, RU[1]!);
    g.line(31, 30, 35, 33, RU[1]!);
    bloodDrops(g, [[30, 34], [31, 35], [29, 36], [33, 31]]);
  },
  grimoire_catalyst(g) {
    book(g, 'violet', 'eye');
  },
  tome_pyre(g) {
    book(g, 'blood', 'flame');
  },
  iron_sallet(g) {
    // sallet with a long tail and a visor slit, three-quarter view facing left
    const shell: [number, number][] = [[12, 10], [20, 5], [30, 5], [37, 9], [40, 17], [44, 30], [43, 34], [32, 33], [10, 33], [8, 25], [9, 15]];
    g.fillPolygon(shell, (x, y) => tone(MAT.steel, facing(x, y, 20, 12, 18) * 1.1, x, y));
    g.fillRect(9, 22, 26, 3, (x) => (x < 32 ? INK : 0));
    g.hline(9, 31, 21, ST[7]!);
    g.hline(9, 31, 25, ST[3]!);
    // a ridge
    g.line(21, 5, 13, 12, ST[8]!);
    g.line(22, 6, 37, 11, ST[7]!);
    // brow rivets
    for (const x of [14, 20, 26]) g.set(x, 18, ST[8]!);
    // bevor below
    g.fillPolygon([[10, 34], [30, 34], [28, 41], [14, 41]], (x, y) => tone(MAT.darkSteel, facing(x, y, 14, 34, 10), x, y));
    g.hline(11, 29, 34, ST[2]!);
    // rust and a dent
    for (const [x, y] of [[33, 28], [34, 29], [36, 30], [12, 30], [27, 13]] as const) g.set(x, y, RU[4]!);
    g.set(30, 15, ST[2]!);
    g.set(31, 15, ST[8]!);
    // red plume stub
    g.fillRect(24, 3, 4, 3, (x) => (x < 26 ? BL[5]! : BL[3]!));
  },
  bone_crown(g) {
    // a band of vertebrae with finger bones and teeth as points
    g.fillRect(4, 13, 40, 7, (x, y) => ((x - 4) % 5 === 0 ? BN[2]! : y === 13 ? BN[6]! : y < 17 ? BN[5]! : BN[3]!));
    for (let i = 0; i < 7; i++) {
      const x = 6 + i * 6;
      const h = i === 3 ? 11 : i % 2 ? 6 : 8;
      g.fillRect(x, 13 - h, 3, h, (xx, y) => (xx === x ? BN[6]! : xx === x + 1 ? BN[5]! : BN[3]!));
      g.set(x + 1, 13 - h - 1, BN[i === 3 ? 7 : 5]!);
      g.set(x, 13 - Math.floor(h / 2), BN[2]!);
    }
    // a violet void gem in the brow
    g.fillRect(22, 15, 4, 3, (x, y) => (y === 15 ? VI[6]! : x < 24 ? VI[4]! : VI[2]!));
    g.set(22, 15, VI[6]!);
  },
  hunter_coat(g) {
    // a long leather greatcoat with a short cape, lapels and brass buttons; tattered hem
    const body: [number, number][] = [[12, 6], [19, 4], [29, 4], [36, 6], [42, 18], [41, 42], [39, 68], [9, 68], [7, 42], [6, 18]];
    g.fillPolygon(body, (x, y) => {
      const s = facing(x, y, 18, 20, 22) * 0.9;
      return tone(MAT.darkLeather, s, x, y);
    });
    // tattered hem
    for (let x = 9; x <= 39; x++) {
      const cut = Math.floor(noise3(x >> 1, 0, 13) * 5);
      for (let y = 68 - cut; y <= 68; y++) g.set(x, y, 0);
    }
    // cape over the shoulders
    g.fillPolygon([[8, 10], [19, 5], [29, 5], [40, 10], [43, 24], [36, 27], [24, 22], [12, 27], [5, 24]], (x, y) => tone(MAT.leather, facing(x, y, 16, 10, 16), x, y));
    // collar and lapels
    g.fillPolygon([[18, 2], [24, 7], [30, 2], [33, 7], [24, 14], [15, 7]], (x, y) => (y < 5 ? RU[4]! : RU[3]!));
    g.fillPolygon([[21, 14], [24, 22], [27, 14], [24, 40]], (x) => (x < 24 ? BN[4]! : BN[3]!));
    g.vline(24, 22, 66, RU[0]!);
    // buttons
    for (let y = 28; y <= 58; y += 7) {
      g.set(26, y, GO[5]!);
      g.set(27, y, GO[3]!);
    }
    // belt with buckle
    g.fillRect(8, 44, 33, 3, (x, y) => (y === 44 ? RU[3]! : RU[1]!));
    g.fillRect(22, 43, 5, 5, GO[3]!);
    g.fillRect(23, 44, 3, 3, RU[1]!);
    g.set(22, 43, GO[5]!);
    // blood on the hem
    bloodDrops(g, [[12, 60], [13, 61], [12, 63], [33, 57], [34, 59]]);
  },
  chain_gauntlets(g) {
    gauntlet(g, 4, 0, false);
    gauntlet(g, 22, 2, true);
  },
  leather_greaves(g) {
    for (const [ox, far] of [[6, false], [26, true]] as const) {
      g.fillPolygon(
        [[ox, 4], [ox + 16, 4], [ox + 14, 30], [ox + 15, 42], [ox + 1, 42], [ox + 2, 30]],
        (x, y) => tone(MAT.leather, facing(x, y, ox + 4, 14, 14) - (far ? 0.4 : 0), x, y),
      );
      // knee cop
      g.fillEllipse(ox + 3, 12, 11, 10, (x, y) => tone(MAT.steel, facing(x, y, ox + 7, 15, 6) - (far ? 0.3 : 0)));
      for (const y of [8, 24, 34]) g.hline(ox + 2, ox + 14, y, RU[1]!);
      for (const y of [8, 24, 34]) g.set(ox + 13, y, GO[4]!);
    }
  },
  hunter_boots(g) {
    for (const [ox, far] of [[2, true], [22, false]] as const) {
      const sh = far ? -0.35 : 0;
      g.fillPolygon(
        [[ox + 6, 3], [ox + 18, 3], [ox + 18, 32], [ox + 22, 36], [ox + 23, 42], [ox + 1, 42], [ox + 2, 34], [ox + 6, 30]],
        (x, y) => tone(MAT.darkLeather, facing(x, y, ox + 9, 12, 14) + sh, x, y),
      );
      // folded cuff
      g.fillRect(ox + 5, 3, 15, 5, (x, y) => (y === 3 ? RU[4]! : x < ox + 12 ? RU[3]! : RU[2]!));
      // buckled straps
      for (const y of [14, 22]) {
        g.hline(ox + 6, ox + 18, y, RU[0]!);
        g.set(ox + 16, y, ST[6]!);
      }
      // sole and heel
      g.hline(ox + 1, ox + 23, 42, S[1]!);
      g.fillRect(ox + 2, 40, 6, 2, S[2]!);
      g.set(ox + 20, 36, RU[4]!);
    }
  },
  rosary(g) {
    // a loop of bone beads and a tarnished silver cross
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 - Math.PI / 2;
      const x = Math.round(12 + Math.cos(a) * 7);
      const y = Math.round(9 + Math.sin(a) * 6);
      if (i === 4) continue;
      g.fillRect(x, y, 2, 2, BN[4]!);
      g.set(x, y, BN[6]!);
    }
    g.vline(12, 15, 16, ST[5]!);
    g.fillRect(11, 17, 3, 6, (x) => (x === 11 ? ST[7]! : x === 12 ? ST[6]! : ST[4]!));
    g.fillRect(9, 18, 7, 2, (x) => (x < 12 ? ST[7]! : ST[4]!));
    g.set(12, 18, GO[5]!);
  },
  medallion_of_saints(g) {
    g.line(5, 2, 11, 7, ST[5]!);
    g.line(19, 2, 13, 7, ST[4]!);
    g.fillCircle(12, 13, 7, ballFill(MAT.steel, 12, 13, 7));
    g.strokeEllipse(5, 6, 15, 15, (x, y) => (facing(x, y, 12, 13, 7) > 0 ? GO[5]! : GO[3]!));
    // a haloed saint in relief
    g.strokeEllipse(9, 8, 7, 6, GO[6]!);
    g.fillRect(11, 10, 3, 3, ST[7]!);
    g.fillRect(10, 13, 5, 5, (x) => (x < 12 ? ST[6]! : ST[4]!));
    g.set(12, 11, ST[2]!);
  },
  blood_medallion(g) {
    g.line(5, 2, 10, 7, GO[3]!);
    g.line(19, 2, 14, 7, GO[2]!);
    g.fillPolygon([[12, 5], [19, 12], [12, 21], [5, 12]], (x, y) => tone(MAT.gold, facing(x, y, 10, 10, 7), x, y));
    g.fillPolygon([[12, 8], [16, 12], [12, 17], [8, 12]], (x, y) => {
      const s = facing(x, y, 11, 11, 4);
      return s > 0.5 ? BL[7]! : s > 0 ? BL[5]! : s > -0.5 ? BL[3]! : BL[2]!;
    });
    g.set(11, 10, BN[7]!);
  },
  iron_band(g) {
    ring(g, { ramp: 'steel', base: 3, shadow: 1, light: 2, specular: true }, undefined);
  },
  silver_ring(g) {
    ring(g, MAT.steel, 'teal');
  },
  blood_ruby_ring(g) {
    ring(g, { ramp: 'gold', base: 4, shadow: 2, light: 2, specular: true }, 'blood');
  },
  leather_belt(g) {
    g.fillRect(1, 9, 46, 6, (x, y) => (y === 9 ? RU[4]! : y === 14 ? RU[1]! : (x + y) % 9 === 0 ? RU[2]! : RU[3]!));
    for (let x = 4; x < 46; x += 3) g.set(x, 10, RU[2]!);
    // iron buckle
    g.strokeRect(5, 7, 7, 10, ST[6]!);
    g.vline(11, 8, 16, ST[3]!);
    g.hline(5, 11, 16, ST[3]!);
    g.hline(5, 12, 12, ST[7]!);
    // two pouches and a ring with a hanging vial
    for (const [x, w] of [[18, 9], [31, 8]] as const) {
      g.fillRect(x, 12, w, 9, (xx, y) => tone(MAT.leather, facing(xx, y, x + 2, 13, 6), xx, y));
      g.hline(x, x + w - 1, 14, RU[1]!);
      g.set(x + (w >> 1), 15, ST[6]!);
    }
    g.strokeEllipse(41, 13, 4, 4, ST[5]!);
  },
  rucksack(g) {
    // a big canvas-and-leather pack: flap, buckles, a rolled blanket on top, a hanging tin cup and a shovel-scarred side
    g.fillRect(14, 6, 44, 10, (x, y) => ((x + (y >> 1)) % 6 === 0 ? S[3]! : tone(MAT.cloth, clamp((10 - y) / 5, -1, 1), x, y)));
    g.fillEllipse(12, 5, 6, 12, S[4]!);
    g.fillEllipse(54, 5, 6, 12, S[2]!);
    for (const x of [22, 46]) g.vline(x, 5, 16, RU[1]!);
    const body: [number, number][] = [[10, 16], [62, 16], [66, 30], [65, 64], [60, 69], [12, 69], [7, 64], [6, 30]];
    g.fillPolygon(body, (x, y) => tone(MAT.leather, facing(x, y, 24, 26, 30) * 0.9, x, y));
    // flap
    g.fillPolygon([[10, 16], [62, 16], [61, 38], [52, 43], [20, 43], [11, 38]], (x, y) => tone(MAT.leather, facing(x, y, 24, 18, 26) + 0.3, x, y));
    g.hline(12, 60, 39, RU[1]!);
    for (let x = 14; x < 60; x += 4) g.set(x, 41, RU[2]!);
    // straps and buckles
    for (const x of [24, 48]) {
      g.fillRect(x - 2, 30, 5, 30, (xx) => (xx === x - 2 ? RU[3]! : RU[1]!));
      g.strokeRect(x - 3, 44, 7, 6, ST[6]!);
      g.hline(x - 3, x + 3, 49, ST[3]!);
    }
    // side pocket
    g.fillRect(8, 48, 10, 16, (x, y) => tone(MAT.leather, facing(x, y, 9, 50, 6) - 0.3, x, y));
    g.hline(8, 17, 48, RU[4]!);
    // tin cup
    g.fillRect(56, 50, 8, 9, (x, y) => tone(MAT.steel, facing(x, y, 57, 52, 5), x, y));
    g.strokeEllipse(63, 52, 4, 5, ST[4]!);
    // a bone charm on a thong
    g.line(36, 43, 36, 50, RU[2]!);
    g.fillRect(35, 50, 3, 4, BN[5]!);
    g.set(35, 50, BN[7]!);
    // blood and grime
    bloodDrops(g, [[40, 58], [41, 60], [42, 59], [15, 30]]);
  },
  reliquary_pouch(g) {
    g.fillPolygon([[5, 14], [19, 14], [21, 36], [17, 44], [7, 44], [3, 36]], (x, y) => tone(MAT.bloodCloth, facing(x, y, 9, 20, 14), x, y));
    // drawstring neck
    g.fillRect(6, 9, 12, 5, (x, y) => (y === 9 ? BL[4]! : BL[2]!));
    g.hline(6, 17, 13, GO[3]!);
    g.line(17, 12, 21, 6, GO[3]!);
    g.set(21, 5, GO[5]!);
    // gilt cross embroidery and a finger bone sewn on
    g.vline(12, 20, 34, GO[4]!);
    g.hline(9, 15, 25, GO[4]!);
    g.set(12, 20, GO[6]!);
    g.fillRect(7, 37, 2, 4, BN[5]!);
    g.set(7, 37, BN[7]!);
  },
  bandage(g) {
    // a roll of linen with a bloodied loose tail
    g.fillCircle(11, 12, 7, ballFill(MAT.bone, 11, 12, 7, 0.2));
    g.strokeEllipse(7, 8, 9, 9, BN[3]!);
    g.fillCircle(11, 12, 2, BN[2]!);
    g.fillPolygon([[15, 15], [21, 17], [20, 21], [14, 19]], (x, y) => (noise3(x, y, 2) < 0.45 ? BL[4]! : BN[4]!));
    bloodDrops(g, [[16, 18], [18, 19], [8, 16], [9, 17]]);
  },
  tourniquet(g) {
    // a looped leather strap with an iron buckle and a wooden windlass rod through it
    g.fillEllipse(3, 6, 18, 14, (x, y) => tone(MAT.leather, facing(x, y, 9, 10, 8) + 0.3, x, y));
    ellipsePixels(6, 9, 12, 8, false, (x, y) => g.set(x, y, 0));
    g.fillRect(4, 16, 8, 3, (x, y) => (y === 16 ? RU[4]! : RU[2]!));
    g.strokeRect(12, 14, 5, 6, ST[6]!);
    g.vline(16, 15, 19, ST[3]!);
    g.line(2, 21, 21, 3, RU[5]!);
    g.line(3, 21, 21, 4, RU[2]!);
    g.set(21, 3, RU[6]!);
    bloodDrops(g, [[5, 12], [6, 13], [5, 14], [18, 9]]);
  },
  blood_vial(g) {
    vial(g, 'blood', false);
  },
  greater_blood_vial(g) {
    vial(g, 'blood', true);
  },
  laudanum(g) {
    vial(g, 'rust', false);
  },
  holy_water(g) {
    vial(g, 'teal', false);
  },
  antidote(g) {
    vial(g, 'sick', false);
  },
  ration(g) {
    // hard bread and a strip of dried meat, tied in twine
    g.fillEllipse(3, 7, 15, 11, (x, y) => tone({ ramp: 'rust', base: 5, shadow: 2, light: 1 }, facing(x, y, 9, 10, 7), x, y));
    for (const x of [7, 10, 13]) g.line(x, 9, x + 2, 11, RU[3]!);
    g.fillPolygon([[10, 14], [21, 11], [22, 15], [11, 19]], (x, y) => ((x + y) % 4 === 0 ? FL[3]! : y < 14 ? BL[4]! : BL[3]!));
    g.line(4, 16, 19, 9, BN[5]!);
    g.set(12, 12, BN[6]!);
  },
  torch_bundle(g) {
    for (const [ox, sh] of [[8, -0.4], [15, -0.2], [11, 0]] as const) {
      g.fillRect(ox, 10, 3, 34, (x, y) => (x === ox ? tone(MAT.wood, 0.6 + sh, x, y) : x === ox + 1 ? grain(x, y, 3) : RU[1]!));
      g.fillRect(ox - 1, 4, 5, 8, (x, y) => ((y + x) % 3 === 0 ? S[1]! : x < ox + 2 ? RU[2]! : RU[1]!));
    }
    g.fillRect(7, 26, 12, 3, (x, y) => (y === 26 ? BN[5]! : BN[3]!));
    g.set(19, 27, BN[4]!);
    g.set(20, 28, BN[3]!);
  },
  fire_bomb(g) {
    g.fillCircle(11, 14, 7, ballFill({ ramp: 'steel', base: 3, shadow: 1, light: 2, specular: true }, 11, 14, 7));
    g.fillRect(9, 4, 5, 4, (x) => (x < 11 ? RU[4]! : RU[2]!));
    g.line(13, 4, 17, 1, BN[4]!);
    g.set(18, 1, GO[7]!);
    g.set(19, 0, GO[5]!);
    g.set(17, 0, GO[4]!);
    // oil inside the glass
    g.fillRect(6, 15, 11, 5, (x, y) => (y === 15 ? GO[5]! : x < 10 ? GO[4]! : GO[3]!));
    g.set(8, 11, ST[8]!);
  },
  throwing_knives(g) {
    for (const [a, dx] of [[-0.45, 0], [0, 0], [0.45, 0]] as const) {
      const k = new PixelBuffer(9, 22);
      blade(k, 4, 1, 11, 1, 4);
      k.fillRect(2, 12, 5, 1, ST[4]!);
      k.fillRect(3, 13, 3, 7, (x, y) => ((y - 13) % 2 ? RU[1]! : RU[3]!));
      k.set(4, 20, ST[5]!);
      g.blitRotated(k, 4, 20, 12 + dx, 21, a);
    }
  },
  quicksilver_bullets(g) {
    // a paper cartridge and a heap of quicksilver-dipped balls
    g.fillRect(3, 4, 7, 12, (x, y) => (x === 3 ? BN[6]! : x < 7 ? BN[5]! : BN[3]!));
    g.hline(3, 9, 7, BN[2]!);
    g.fillRect(4, 1, 5, 3, ST[4]!);
    for (const [x, y] of [[13, 15], [17, 15], [15, 12], [11, 18], [15, 18], [19, 18], [8, 18]] as const) {
      g.fillCircle(x, y, 2, ballFill(MAT.steel, x, y, 2, 0.2));
      g.set(x - 1, y - 1, ST[8]!);
    }
  },
  rune_blood(g) {
    g.fillPolygon([[6, 3], [18, 4], [20, 19], [12, 21], [4, 18]], (x, y) => tone(MAT.stone, facing(x, y, 9, 7, 10), x, y));
    // carved rune, wet with blood
    g.line(12, 6, 12, 17, BL[5]!);
    g.line(12, 8, 8, 12, BL[5]!);
    g.line(12, 8, 16, 12, BL[5]!);
    g.line(9, 16, 15, 16, BL[4]!);
    g.set(12, 6, BL[7]!);
    g.set(13, 18, BL[3]!);
    g.set(13, 19, BL[2]!);
  },
  scroll_pyre(g) {
    // a vertical rolled parchment with a wax seal and a burnt edge
    g.fillRect(6, 7, 12, 34, (x, y) => {
      if (x === 17 && noise3(x, y, 3) < 0.3) return RU[3]!;
      const v = (x < 9 ? 6 : x < 15 ? 5 : 4) + (noise3(x >> 1, y >> 1, 4) < 0.15 ? -1 : 0);
      return BN[v]!;
    });
    for (let y = 11; y < 36; y += 3) g.hline(8, 14 - (y % 2), y, BN[3]!);
    for (const y of [4, 40]) {
      g.fillRect(4, y, 16, 4, (x, yy) => (yy === y ? BN[6]! : x < 8 ? BN[5]! : x > 16 ? BN[3]! : BN[4]!));
      g.set(3, y + 1, BN[3]!);
      g.set(20, y + 1, BN[2]!);
    }
    g.fillCircle(12, 30, 3, (x, y) => (facing(x, y, 12, 30, 3) > 0.3 ? BL[6]! : facing(x, y, 12, 30, 3) > -0.3 ? BL[5]! : BL[3]!));
    g.set(12, 30, GO[5]!);
    g.line(13, 33, 15, 38, BL[4]!);
  },
  crypt_key(g) {
    // big iron key with a skull bow
    g.fillCircle(7, 8, 5, ballFill(MAT.bone, 7, 8, 5));
    g.fillRect(5, 7, 2, 2, INK);
    g.fillRect(8, 7, 2, 2, INK);
    g.set(7, 10, S[2]!);
    g.hline(5, 9, 12, BN[3]!);
    g.fillRect(11, 7, 10, 3, (x, y) => (y === 7 ? ST[6]! : y === 8 ? ST[4]! : ST[2]!));
    g.fillRect(16, 10, 2, 6, (x) => (x === 16 ? ST[5]! : ST[3]!));
    g.fillRect(19, 10, 2, 4, (x) => (x === 19 ? ST[5]! : ST[3]!));
    g.set(13, 8, RU[4]!);
    g.set(18, 7, RU[3]!);
  },
  gold_coins(g) {
    // a stack and a few loose coins
    for (let i = 0; i < 6; i++) {
      const y = 17 - i * 2;
      g.fillEllipse(3, y, 11, 5, (x, yy) => (yy === y ? GO[6]! : x < 7 ? GO[4]! : GO[3]!));
      g.hline(4, 12, y + 4, GO[1]!);
    }
    g.fillEllipse(3, 5, 11, 5, (x, y) => (x + y < 13 ? GO[6]! : GO[5]!));
    g.set(6, 6, GO[7]!);
    g.fillEllipse(13, 14, 9, 5, (x, y) => (y === 14 ? GO[6]! : GO[4]!));
    g.fillEllipse(14, 17, 8, 5, (x, y) => (y === 17 ? GO[5]! : GO[3]!));
    g.set(16, 18, GO[7]!);
    g.set(8, 7, GO[3]!);
  },
  silver_chalice(g) {
    g.fillPolygon([[4, 6], [20, 6], [18, 16], [14, 21], [10, 21], [6, 16]], (x, y) => tone(MAT.steel, facing(x, y, 9, 10, 9), x, y));
    g.fillEllipse(4, 4, 17, 5, (x, y) => (y < 6 ? ST[7]! : ST[2]!));
    g.fillEllipse(6, 5, 13, 3, BL[3]!);
    g.set(9, 5, BL[6]!);
    g.fillRect(11, 21, 3, 14, (x) => (x === 11 ? ST[7]! : x === 12 ? ST[5]! : ST[3]!));
    g.fillEllipse(9, 25, 7, 4, (x) => (x < 12 ? ST[6]! : ST[4]!));
    g.fillPolygon([[5, 41], [19, 41], [15, 35], [9, 35]], (x, y) => tone(MAT.steel, facing(x, y, 10, 36, 6), x, y));
    g.hline(5, 19, 42, ST[2]!);
    // gems on the cup
    g.set(9, 12, BL[6]!);
    g.set(12, 13, TE[6]!);
    g.set(15, 12, BL[6]!);
    g.set(7, 9, ST[8]!);
  },
  ruby(g) {
    g.fillPolygon([[8, 4], [16, 4], [21, 10], [12, 21], [3, 10]], (x, y) => {
      const s = facing(x, y, 10, 8, 8);
      return s > 0.6 ? BL[7]! : s > 0.15 ? BL[6]! : s > -0.35 ? BL[4]! : BL[2]!;
    });
    g.hline(4, 20, 10, BL[3]!);
    g.line(8, 4, 6, 10, BL[7]!);
    g.line(16, 4, 18, 10, BL[3]!);
    g.line(6, 10, 12, 21, BL[5]!);
    g.set(9, 6, BN[7]!);
  },
  saint_finger_bone(g) {
    // three phalanges, a gilt band and a scrap of relic cloth
    g.fillPolygon([[3, 15], [9, 13], [9, 18], [3, 19]], (x, y) => tone(MAT.bloodCloth, facing(x, y, 5, 15, 4), x, y));
    g.capsule(9, 15, 13, 13, 2, 2, (s) => tone(MAT.bone, s));
    g.capsule(14, 12.5, 17, 10, 1.8, 1.8, (s) => tone(MAT.bone, s));
    g.capsule(18, 9.5, 20, 7, 1.5, 1.2, (s) => tone(MAT.bone, s));
    g.set(13, 13, BN[3]!);
    g.set(17, 10, BN[3]!);
    g.fillRect(10, 13, 2, 5, (x) => (x === 10 ? GO[6]! : GO[3]!));
  },
  cursed_idol(g) {
    // a squat, many-eyed stone figure, violet-black, eyes glowing
    g.fillEllipse(5, 6, 14, 14, (x, y) => tone({ ramp: 'violet', base: 2, shadow: 1, light: 1 }, facing(x, y, 10, 10, 7), x, y));
    g.fillPolygon([[4, 18], [20, 18], [22, 40], [2, 40]], (x, y) => tone({ ramp: 'violet', base: 2, shadow: 1, light: 1, soft: true }, facing(x, y, 9, 22, 12), x, y));
    g.hline(2, 22, 41, VI[0]!);
    for (const [x, y] of [[9, 11], [14, 11], [11, 14], [8, 26], [15, 30]] as const) {
      g.set(x, y, TE[7]!);
      g.set(x + 1, y, TE[5]!);
    }
    g.hline(9, 15, 17, VI[0]!);
    // tentacled arms
    g.line(4, 22, 2, 32, VI[3]!);
    g.line(20, 22, 22, 31, VI[1]!);
    g.line(8, 33, 16, 33, VI[1]!);
  },
  oil_painting(g) {
    // a gilt frame around a dark portrait of a pale lady
    g.fillRect(2, 2, 68, 44, (x, y) => {
      const edge = Math.min(x - 2, y - 2, 69 - x, 45 - y);
      const s = x - 2 < 5 || y - 2 < 5 ? 0.6 : -0.4;
      if (edge < 1) return GO[3]!;
      if (edge < 6) return tone(MAT.gold, s + ((x + y) % 4 === 0 ? -0.6 : 0), x, y);
      if (edge < 7) return GO[1]!;
      return vramp('stone', 3, 1, 8, 40)(x, y);
    });
    // the sitter
    g.fillEllipse(29, 12, 14, 17, (x, y) => tone(MAT.flesh, facing(x, y, 34, 16, 8) + 0.3, x, y));
    g.fillPolygon([[18, 39], [26, 28], [46, 28], [54, 39]], (x, y) => tone(MAT.bloodCloth, facing(x, y, 30, 30, 14), x, y));
    g.fillEllipse(26, 8, 20, 9, (x, y) => (y < 11 ? S[1]! : S[2]!));
    g.fillRect(27, 12, 3, 14, S[1]!);
    g.fillRect(42, 12, 3, 16, S[1]!);
    // hollow, staring eyes and a bleeding mouth (something is wrong with this portrait)
    g.set(33, 18, INK);
    g.set(38, 18, INK);
    g.hline(34, 37, 24, BL[3]!);
    g.vline(36, 25, 28, BL[5]!);
    // crack in the varnish and a plaque
    g.line(52, 9, 57, 20, S[4]!);
    g.fillRect(31, 40, 10, 3, (x) => (x < 36 ? GO[5]! : GO[3]!));
  },
};

function book(g: PixelBuffer, coverRamp: 'violet' | 'blood', sigil: 'eye' | 'flame'): void {
  const C = PAL[coverRamp];
  // page block (right and bottom), then the cover
  g.fillRect(9, 6, 34, 37, (x, y) => (y % 2 ? BN[4]! : BN[5]!));
  g.fillRect(5, 3, 35, 38, (x, y) => {
    const s = facing(x, y, 14, 12, 26);
    const base = s > 0.45 ? 4 : s > -0.2 ? 3 : 2;
    return C[base + (noise3(x >> 1, y >> 1, 6) < 0.08 ? -1 : 0)]!;
  });
  // spine ridges
  g.vline(6, 3, 40, C[5]!);
  for (const y of [9, 20, 31]) g.hline(5, 9, y, C[1]!);
  // iron corners and clasp
  for (const [x, y] of [[36, 3], [36, 37], [5, 3], [5, 37]] as const) g.fillRect(x, y, 4, 4, (xx, yy) => (xx + yy < x + y + 2 ? ST[6]! : ST[3]!));
  g.fillRect(38, 18, 6, 6, (x, y) => (y === 18 ? ST[7]! : ST[4]!));
  g.set(42, 20, ST[1]!);
  // sigil
  if (sigil === 'eye') {
    g.fillEllipse(15, 15, 17, 9, GO[4]!);
    g.fillEllipse(16, 16, 15, 7, BN[6]!);
    g.fillCircle(23, 19, 3, VI[5]!);
    g.fillCircle(23, 19, 1, INK);
    g.set(22, 18, BN[7]!);
    for (const [x, y] of [[23, 11], [17, 13], [29, 13], [23, 27], [17, 25], [29, 25]] as const) g.set(x, y, GO[5]!);
  } else {
    g.fillPolygon([[23, 9], [27, 16], [29, 13], [30, 22], [26, 30], [20, 30], [16, 22], [18, 15], [20, 18]], (x, y) => (y > 24 ? GO[3]! : y > 18 ? GO[5]! : GO[6]!));
    g.fillPolygon([[23, 17], [26, 24], [23, 29], [20, 24]], GO[7]!);
    g.strokeRect(13, 7, 20, 26, GO[3]!);
  }
}

function gauntlet(g: PixelBuffer, ox: number, oy: number, far: boolean): void {
  const sh = far ? -0.35 : 0;
  const mail = (x: number, y: number, s: number): number => {
    const ring = (x + (y % 2)) % 2 === 0;
    return tone(MAT.steel, s + sh + (ring ? 0.25 : -0.45), x, y);
  };
  // cuff
  g.fillRect(ox + 4, oy + 4, 14, 14, (x, y) => mail(x, y, facing(x, y, ox + 8, oy + 8, 9)));
  g.fillRect(ox + 3, oy + 2, 16, 4, (x, y) => tone(MAT.leather, (y === oy + 2 ? 0.8 : 0) + sh, x, y));
  // hand and fingers (pointing down)
  g.fillRect(ox + 4, oy + 18, 15, 10, (x, y) => mail(x, y, facing(x, y, ox + 8, oy + 20, 8)));
  for (let i = 0; i < 4; i++) {
    const fx = ox + 4 + i * 4;
    const len = i === 1 || i === 2 ? 14 : 11;
    g.fillRect(fx, oy + 28, 3, len, (x, y) => (y % 3 === 0 ? ST[2]! : x === fx ? ST[6 + (far ? -1 : 0)]! : ST[4 + (far ? -1 : 0)]!));
  }
  // thumb
  g.fillRect(ox + 1, oy + 20, 3, 8, (x, y) => (y % 3 === 0 ? ST[2]! : ST[5]!));
  // plate knuckles
  g.fillRect(ox + 4, oy + 26, 15, 2, (x) => (x < ox + 10 ? ST[7]! : ST[5]!));
}

function ring(g: PixelBuffer, m: Material, gem: 'blood' | 'teal' | undefined): void {
  g.fillEllipse(3, 7, 18, 14, (x, y) => tone(m, facing(x, y, 9, 10, 8) * 1.2, x, y));
  // the hole, and the inside of the far band seen through it (lit from below-right)
  ellipsePixels(6, 10, 12, 8, false, (x, y) => g.set(x, y, 0));
  ellipsePixels(6, 10, 12, 8, false, (x, y) => {
    if (y <= 11) g.set(x, y, tone(m, -0.3 - (x < 12 ? 0.4 : 0), x, y));
  });
  if (gem) {
    const R = PAL[gem];
    g.fillRect(9, 3, 7, 6, (x, y) => tone(m, facing(x, y, 10, 4, 4), x, y));
    g.fillPolygon([[12, 2], [15, 5], [12, 8], [9, 5]], (x, y) => {
      const s = facing(x, y, 11, 4, 3);
      return s > 0.4 ? R[7]! : s > -0.2 ? R[5]! : R[3]!;
    });
    g.set(11, 4, BN[7]!);
  } else {
    // engraved notches
    for (const x of [7, 11, 15]) g.set(x, 8, ST[1]!);
  }
}

function vial(g: PixelBuffer, liquid: 'blood' | 'rust' | 'teal' | 'sick', greater: boolean): void {
  const L = PAL[liquid];
  // cork and neck
  g.fillRect(9, 1, 6, 4, (x, y) => (y === 1 ? RU[6]! : x < 12 ? RU[5]! : RU[3]!));
  g.fillRect(10, 5, 4, 4, (x) => (x === 10 ? ST[7]! : ST[4]!));
  const r = greater ? 8 : 7;
  const cy = greater ? 15 : 16;
  g.fillCircle(12, cy, r, (x, y) => {
    const s = facing(x, y, 12, cy, r);
    const lvl = cy - r * 0.35;
    if (y < lvl) return s > 0.4 ? ST[6]! : ST[3]!;
    return s > 0.55 ? L[6]! : s > 0 ? L[5]! : s > -0.5 ? L[4]! : L[2]!;
  });
  // glass rim, glint
  g.set(8, cy - 3, ST[8]!);
  g.set(8, cy - 2, ST[7]!);
  g.set(7, cy, L[7]!);
  g.hline(10, 14, cy + r - 1, L[1]!);
  if (greater) {
    g.fillRect(9, 7, 6, 2, GO[4]!);
    g.set(9, 7, GO[6]!);
  }
  // a paper label
  g.fillRect(14, cy - 1, 4, 4, (x, y) => (y === cy - 1 ? BN[6]! : BN[4]!));
}

/** The icon of an item at its real grid size (24·W × 24·H), outlined. Cached. */
export function itemIconBuffer(id: HudItemId, rotated = false): PixelBuffer {
  return forged(id, { rotated });
}

function forged(id: ItemBaseId, opts: ItemArtOptions): PixelBuffer {
  const key = `fp/forge/${id}/${opts.relicId ?? ''}/${opts.rarity ?? (opts.relicId ? 'relic' : 'common')}/${opts.affix ?? ''}/${opts.condition ?? ''}`;
  const base = cachedBuffer(key, () => {
    if (opts.relicId || !(id in DRAW)) return finishItem(fitMargin(curio(id) ?? itemArtRaw(id, opts.relicId)), id, opts);
    const { w, h } = itemSize(id);
    const g = new PixelBuffer(w * CELL, h * CELL);
    DRAW[id as SampleId](g);
    // keep the 1 px clear margin: the outline lands inside the cell
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (x <= 1 || y <= 1 || x >= g.w - 2 || y >= g.h - 2) g.set(x, y, 0);
    return finishItem(outline(g), id, opts);
  });
  return opts.rotated ? cachedBuffer(`${key}/r`, () => rot90(base)) : base;
}

/** Draw an item icon with its top-left at (x, y) (it covers itemSize(id, rotated) cells). */
export function drawItemIcon(id: ItemBaseId, opts?: ItemArtOptions): PixelBuffer;
export function drawItemIcon(buf: PixelBuffer, itemId: HudItemId, x: number, y: number, rotated?: boolean): void;
export function drawItemIcon(a: PixelBuffer | ItemBaseId, b: HudItemId | ItemArtOptions = {}, x = 0, y = 0, rotated = false): PixelBuffer | void {
  if (typeof a === 'string') return forged(a, b as ItemArtOptions);
  a.blit(forged(b as HudItemId, { rotated }), x, y);
}

export function drawItemInspect(id: ItemBaseId, opts: ItemArtOptions = {}): PixelBuffer {
  return inspectItem(forged(id, { ...opts, rotated: false }), !!opts.rotated, id, opts);
}

/**
 * A grid cell background for an item: dark stone well with a 1 px bevel; a rarity glow (inner line + dithered
 * tint near the frame) when the rarity is above common.
 */
export function drawItemWell(buf: PixelBuffer, x: number, y: number, w: number, h: number, rarity?: Rarity): void {
  const glow = rarity && rarity !== 'common' ? RARITY_GLOW[rarity] : undefined;
  buf.fillRect(x, y, w, h, (px, py) => {
    const d = Math.min(px - x, py - y, x + w - 1 - px, y + h - 1 - py);
    if (glow) {
      if (d === 0) return glow[1];
      if (d === 1) return glow[0];
      if (d <= 3 && (d === 2 ? 0.5 : 0.25) > bayer4(px, py)) return glow[0];
    }
    return (px + py) % 2 === 0 && d > 0 && noise3(px, py, 31) < 0.05 ? S[3]! : S[2]!;
  });
  if (!glow) {
    buf.hline(x, x + w - 1, y, S[1]!);
    buf.vline(x, y, y + h - 1, S[1]!);
    buf.hline(x, x + w - 1, y + h - 1, S[4]!);
    buf.vline(x + w - 1, y, y + h - 1, S[4]!);
  } else {
    buf.strokeRect(x, y, w, h, RARITY_COLOR[rarity!]);
  }
}
