// Gallery entries of the icon art (`gallery.html#icons`) and the UI skin (`gallery.html#ui`).
// Every sheet is built from the same DOM-free generators the seam (./index.ts) and the skin (src/ui/art) use.

import type { GalleryEntry } from '../pixel/gallery-types';
import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import { drawText } from '../pixel/font';
import {
  AFFLICTIONS, ATTRIBUTES, HERO_SKILLS, ITEM_BASES, RARITIES, SPELLS, STATUSES, TRAUMAS, VIRTUES, WOUNDS,
  type BodyPartId, type ItemBaseId, type Rarity,
} from '../../data/ids';
import { RELICS } from '../../data/items';
import { ENEMY_SKILL_DEFS } from '../../data/enemies';
import { TREE_NODES } from '../../data/tree';
import { bn, st } from './art/kit';
import { itemArt, itemArtSize } from './art/items';
import { lazySheet, type LazySheetItem } from './art/sheet';
import { skillArt, spellArt } from './art/skills';
import { attributeIconArt, mindIconArt, statusArt, uiIconArt, woundArt, SMALL_IDS, type UiName } from './art/small';
import { treeNodeArt } from './art/tree';
import { bodyArt, type BodyArtInput, type PartLook } from './art/body';
import { drawFrame, mockHud, mockInventory, mockTooltip, skinSheet } from './skin/mock';
import { loadV2Icons, v2IconAny, v2IconPack } from '../v2/icons';
import { v2ImageAny } from '../v2/store';

// Assets v2 (ADR 0036): the icon and skin atlases are decoded before this module finishes loading (top-level
// await, as the `v2` gallery group does), so the sheets below show finished art. Under Node nothing decodes and
// the await resolves at once: the v2 sheets are simply absent.
await loadV2Icons();

const once = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

interface Sheet {
  w: number;
  h: number;
  draw: () => PixelBuffer;
}

/** A gallery entry whose pixels are only made when the gallery draws it (sizes are known up front). */
function entry(group: string, id: string, label: string, sheet: Sheet, scale = 2): GalleryEntry {
  const get = once(sheet.draw);
  return { id, group, w: sheet.w, h: sheet.h, scale, label, draw: (ctx) => putBuffer(ctx, get()) };
}

/** A fixed-size picture drawn on demand. */
const fixed = (w: number, h: number, draw: () => PixelBuffer): Sheet => ({ w, h, draw });

const short = (id: string, n = 12): string => id.replace(/^(scroll|tome)_/, '').slice(0, n);

const itemEntry = (id: string, rarity: Rarity = 'common', relicId?: string, label = short(id)): LazySheetItem => ({
  label,
  ...itemArtSize(id),
  art: () => itemArt(id as ItemBaseId, rarity, relicId),
});

const iconEntry = (label: string, size: number, art: () => PixelBuffer): LazySheetItem => ({ label, w: size, h: size, art });

function itemsSheet(ids: readonly string[]): Sheet {
  return lazySheet(ids.map((id) => itemEntry(id)), { width: 640, cells: 1 });
}

const slice = (from: string, to?: string): string[] => {
  const a = ITEM_BASES.indexOf(from as ItemBaseId);
  const b = to ? ITEM_BASES.indexOf(to as ItemBaseId) + 1 : ITEM_BASES.length;
  return ITEM_BASES.slice(a, b) as string[];
};

function raritySheet(): Sheet {
  const ids = ['longsword', 'kite_shield', 'blood_ruby_ring', 'scroll_pyre', 'plate_cuirass', 'ruby'];
  return lazySheet(ids.flatMap((id) => RARITIES.map((r) => itemEntry(id, r, undefined, r))), { width: 640, cells: 1 });
}

function relicSheet(): Sheet {
  return lazySheet(RELICS.map((r) => itemEntry(r.baseId, 'relic', r.id, r.id.replace(/^the_/, '').slice(0, 14))), { width: 640, cells: 1 });
}

function readabilitySheet(): Sheet {
  const ids = ['bandage', 'tourniquet', 'antiseptic', 'smelling_salts', 'blood_vial', 'laudanum', 'antidote', 'ration', 'lethe_water', 'return_bell', 'fire_oil', 'holy_water', 'frost_resin', 'fire_bomb', 'ruby', 'sapphire', 'onyx', 'crypt_key', 'glass_eye', 'eldritch_eye', 'iron_band', 'silver_ring', 'rosary', 'coin_purse'];
  return lazySheet(ids.map((id) => itemEntry(id, 'common', undefined, short(id, 10))), { width: 640, twice: true, gap: 4 });
}

const skillsSheet = (): Sheet => lazySheet(HERO_SKILLS.map((id) => iconEntry(id.slice(0, 9), 24, () => skillArt(id))), { width: 640, twice: true, gap: 4 });
const enemySkillsSheet = (): Sheet => lazySheet(ENEMY_SKILL_DEFS.map((d) => iconEntry(d.id.replace('enemy_', '').slice(0, 8), 24, () => skillArt(d.id))), { width: 640, gap: 3 });
const spellsSheet = (): Sheet => lazySheet(SPELLS.map((id) => iconEntry(id.slice(0, 9), 24, () => spellArt(id))), { width: 640, twice: true, gap: 4 });

const statusSheet = (): Sheet =>
  lazySheet(
    [...STATUSES.map((id) => iconEntry(id.slice(0, 7), 12, () => statusArt(id))), ...WOUNDS.map((id) => iconEntry(id.slice(0, 7), 12, () => woundArt(id)))],
    { width: 640, twice: true, gap: 4 },
  );
const mindSheet = (): Sheet => lazySheet([...AFFLICTIONS, ...VIRTUES, ...TRAUMAS].map((id) => iconEntry(id.slice(0, 7), 12, () => mindIconArt(id))), { width: 640, twice: true, gap: 4 });
const uiSheet = (): Sheet =>
  lazySheet(
    [
      ...ATTRIBUTES.map((id) => iconEntry(id, 12, () => attributeIconArt(id))),
      ...(Object.keys(SMALL_IDS.ui) as UiName[]).map((id) => iconEntry(id.slice(0, 7), 12, () => uiIconArt(id))),
    ],
    { width: 640, twice: true, gap: 4 },
  );

function treeSheet(): Sheet {
  const items: LazySheetItem[] = [];
  const kinds = ['small', 'start', 'notable', 'keystone'] as const;
  for (const kind of kinds) {
    let nodes = TREE_NODES.filter((n) => n.kind === kind);
    if (kind === 'small') {
      const seen = new Set<string>();
      nodes = nodes.filter((n) => {
        const t = n.bonus.modifiers?.[0]?.target ?? '';
        const fam = /^resist/.test(t) ? 'resist' : t;
        if (seen.has(fam)) return false;
        seen.add(fam);
        return true;
      });
    }
    for (const n of nodes) {
      const size = kind === 'small' ? 12 : kind === 'keystone' ? 28 : 20;
      for (const s of ['locked', 'available', 'allocated'] as const) items.push(iconEntry(s === 'locked' ? n.id.slice(0, 9) : '', size, () => treeNodeArt(n, s, size)));
    }
  }
  return lazySheet(items, { width: 640, gap: 3, twice: true });
}

const ALL_OK: Record<BodyPartId, PartLook> = { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' };

function bodySheet(large: boolean): Sheet {
  const w = large ? 96 : 48;
  const h = large ? 192 : 96;
  const base: BodyArtInput = { w, h, looks: ALL_OK, eyes: ['intact', 'intact'] };
  const variants: [string, Partial<BodyArtInput>][] = [
    ['healthy', {}],
    ['wounded', { looks: { head: 'hurt', torso: 'critical', armL: 'hurt', armR: 'ok', legL: 'mangled', legR: 'ok' }, eyes: ['injured', 'intact'], wounds: [{ type: 'fracture', part: 'armL' }] }],
    ["death's door", { looks: { head: 'critical', torso: 'deathsDoor', armL: 'severed', armR: 'mangled', legL: 'ok', legR: 'severed' }, eyes: ['lost', 'intact'], deathsDoor: true }],
    ['prosthetics', { looks: { ...ALL_OK, armL: 'prosthetic', armR: 'prosthetic', legL: 'prosthetic', legR: 'prosthetic' }, prosthetics: { armL: 'clockwork_arm', armR: 'hook_hand', legL: 'iron_leg', legR: 'peg_leg', eyeL: 'eldritch_eye' }, eyes: ['intact', 'prosthetic'], wounds: [{ type: 'infection', part: 'torso' }, { type: 'concussion', part: 'head' }] }],
  ];
  return lazySheet(variants.map(([label, v]) => ({ label, w, h, art: () => bodyArt({ ...base, ...v }) })), { width: large ? 640 : 320, gap: 8 });
}

function legend(): PixelBuffer {
  const g = new PixelBuffer(200, 18).clear(st(1));
  drawText(g, 'ICONS: CONTACT SHEETS PER FAMILY', 4, 3, bn(6));
  drawText(g, 'ITEMS SIT IN IRON 24 PX CELLS', 4, 10, bn(4));
  return g;
}

// ---- assets v2: the pack's pictures, family by family, and its skin ------------------------------------------------

const v2Pack = v2IconPack();

/** Every picture of a key prefix that is decoded, labelled by its id. */
function v2IconSheet(prefix: string, o: { twice?: boolean; cells?: number; gap?: number } = {}): Sheet | null {
  const items: LazySheetItem[] = [];
  for (const [key, r] of v2Pack.icons) {
    if (!key.startsWith(prefix) || !v2IconAny(key)) continue;
    items.push({ label: short(key.slice(key.indexOf('/') + 1), r.w >= 48 ? 12 : 9), w: r.w, h: r.h, art: () => v2IconAny(key) ?? new PixelBuffer(r.w, r.h) });
  }
  return items.length ? lazySheet(items, { width: 640, ...o }) : null;
}

/** The pack's skin: every frame laid out at a size it is used at, every image tiled a few times. */
function v2SkinSheet(): Sheet | null {
  const cut = (r: { sheet: string; x: number; y: number; w: number; h: number }): PixelBuffer | undefined => v2ImageAny(r.sheet)?.crop(r.x, r.y, r.w, r.h);
  const frames = [...v2Pack.frames].filter(([, f]) => cut(f));
  const images = [...v2Pack.images].filter(([, r]) => cut(r));
  if (frames.length + images.length === 0) return null;
  return fixed(640, 400, () => {
    const g = new PixelBuffer(640, 400).clear(st(1));
    let x = 4;
    let y = 4;
    let rowH = 0;
    const place = (w: number, h: number): [number, number] => {
      if (x + w > 636) {
        x = 4;
        y += rowH + 4;
        rowH = 0;
      }
      const at: [number, number] = [x, y];
      x += w + 4;
      rowH = Math.max(rowH, h);
      return at;
    };
    for (const [name, f] of frames) {
      const [w, h] = name.startsWith('panel') || name === 'modal' ? [96, 56] : name.startsWith('tooltip') ? [72, 36] : name.startsWith('slot') ? [40, 40] : name === 'header' ? [110, 22] : name === 'bar' ? [60, 9] : [58, 18];
      const [px, py] = place(w, h);
      drawFrame(g, { buf: cut(f)!, t: f.t, r: f.r, b: f.b, l: f.l, fill: f.fill, repeat: f.repeat, pad: f.pad }, px, py, w, h);
    }
    for (const [name, r] of images) {
      const buf = cut(r)!;
      const across = name.startsWith('bar-') && name !== 'bar-notch' ? 6 : name.startsWith('divider') && !name.endsWith('cap') ? 3 : name.startsWith('cell') ? 2 : 1;
      const down = name.startsWith('cell') ? 2 : name.startsWith('scroll') ? 3 : 1;
      const [px, py] = place(buf.w * across, buf.h * down);
      for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) g.blit(buf, px + i * buf.w, py + j * buf.h);
    }
    return g;
  });
}

const v2Entries: GalleryEntry[] = (
  [
    ['icons', 'v2_items', 'assets v2: every item base at its inventory size (the rarity cue stays engine-drawn)', v2IconSheet('item/', { cells: 1 }), 2],
    ['icons', 'v2_relics', 'assets v2: the relics, each a variant of its base', v2IconSheet('relic/', { cells: 1 }), 2],
    ['icons', 'v2_skills', 'assets v2: hero skills (iron frame) and the enemy skill families (blood-iron frame), 1x and 2x', v2IconSheet('skill/', { twice: true, gap: 4 }), 2],
    ['icons', 'v2_spells', 'assets v2: spell seals, rim = school (1x and 2x)', v2IconSheet('spell/', { twice: true, gap: 4 }), 2],
    ['icons', 'v2_status_wound', 'assets v2: 12 px statuses and wounds, hand-pixelled (1x and 2x)', (() => {
      const a = [...v2Pack.icons.keys()].filter((k) => (k.startsWith('status/') || k.startsWith('wound/')) && v2IconAny(k));
      return a.length ? lazySheet(a.map((k) => iconEntry(k.slice(k.indexOf('/') + 1, k.indexOf('/') + 8), 12, () => v2IconAny(k) ?? new PixelBuffer(12, 12))), { width: 640, twice: true, gap: 4 }) : null;
    })(), 3],
    ['ui', 'v2_skin', 'assets v2: the skin atlas laid out — window frames, slots, tooltips, buttons, tabs, cells, seals, bars, ghosts', v2SkinSheet(), 2],
  ] as const
).flatMap(([group, id, label, sheet, scale]) => (sheet ? [entry(group, id, label, sheet, scale)] : []));

export const galleryEntries: GalleryEntry[] = [
  entry('icons', 'legend', 'icon families', fixed(200, 18, legend)),
  entry('icons', 'items_weapons', 'main-hand and off-hand weapons (tip up, grip down)', itemsSheet(slice('rusted_shortsword', 'lantern'))),
  entry('icons', 'items_armor', 'helmets, chest, hands, legs, feet', itemsSheet(slice('leather_hood', 'iron_sabatons'))),
  entry('icons', 'items_gear', 'jewellery, belts, backpacks, the secure pouch, containers', itemsSheet(slice('rosary', 'relic_case'))),
  entry('icons', 'items_consumables', 'medicine, vials, oils, ammo, bombs, runes', itemsSheet([...slice('bandage', 'throwing_knives'), ...slice('rune_flame', 'rune_void')])),
  entry('icons', 'items_scrolls', 'scrolls: seal + ribbon colour = school, sigil = spell', itemsSheet(ITEM_BASES.filter((id) => id.startsWith('scroll_')))),
  entry('icons', 'items_tomes', 'tomes: cover colour = school, embossed sigil = spell', itemsSheet(ITEM_BASES.filter((id) => id.startsWith('tome_')))),
  entry('icons', 'items_misc', 'key, valuables, prosthetics', itemsSheet(slice('crypt_key'))),
  entry('icons', 'items_rarity', 'rarity cue: common / magic teal glow / rare gold glow + iron corners / cursed violet + drip / relic copper + bone corners', raritySheet()),
  entry('icons', 'items_relics', 'the 16 relics: unique variants of their bases', relicSheet()),
  entry('icons', 'items_1x_2x', '1x1 items at 1x and 2x (readability)', readabilitySheet(), 2),
  entry('icons', 'skills_hero', 'hero skills: iron plate, accent = damage type (1x and 2x)', skillsSheet()),
  entry('icons', 'skills_enemy', 'enemy skills: blood-iron plate, picked by keyword / animation', enemySkillsSheet()),
  entry('icons', 'spells', 'spells: round seal in the school colour, sigil + pictogram (1x and 2x)', spellsSheet()),
  entry('icons', 'status_wound', '12 px statuses and wounds (1x and 2x)', statusSheet(), 3),
  entry('icons', 'mind', 'afflictions (jagged blood disc), virtues (gold rays), traumas (violet / teal discs)', mindSheet(), 3),
  entry('icons', 'attributes_ui', 'attributes and UI symbols', uiSheet(), 3),
  entry('icons', 'tree_nodes', 'tree nodes: small / start / notable / keystone x locked / available / allocated', treeSheet(), 2),
  entry('icons', 'body_diagram', 'body diagram 48x96: healthy, wounded, Death\'s Door + severed, prosthetics', bodySheet(false), 3),
  entry('icons', 'body_diagram_large', 'body diagram 96x192 (character screen)', bodySheet(true), 2),
  entry('ui', 'skin_sheet', 'skin: panels, tooltips, buttons, tabs, header, bars, cells, plates, ghosts, dividers, seals, cursors', fixed(640, 400, skinSheet), 2),
  entry('ui', 'mock_inventory', 'mock: the vault (stash grid, drag footprint, rarity cues, equipment plates and ghosts, buttons)', fixed(360, 230, mockInventory), 2),
  entry('ui', 'mock_tooltip', 'mock: rare item tooltip', fixed(168, 120, () => mockTooltip('rare')), 3),
  entry('ui', 'mock_tooltip_relic', 'mock: relic item tooltip', fixed(168, 120, () => mockTooltip('relic')), 3),
  entry('ui', 'mock_hud', 'mock: battle HUD deck (body diagram, bars with stress notch, statuses, belt, scrolls, skills, light meter, controls)', fixed(640, 120, mockHud), 2),
  ...v2Entries,
];
