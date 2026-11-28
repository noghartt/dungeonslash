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
import { itemArt } from './art/items';
import { contactSheet, type SheetItem } from './art/sheet';
import { skillArt, spellArt } from './art/skills';
import { attributeIconArt, mindIconArt, statusArt, uiIconArt, woundArt, SMALL_IDS, type UiName } from './art/small';
import { treeNodeArt } from './art/tree';
import { bodyArt, type BodyArtInput, type PartLook } from './art/body';
import { mockHud, mockInventory, mockTooltip, skinSheet } from './skin/mock';

const once = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

function entry(group: string, id: string, label: string, build: () => PixelBuffer, scale = 2): GalleryEntry {
  const get = once(build);
  const buf = get();
  return { id, group, w: buf.w, h: buf.h, scale, label, draw: (ctx) => putBuffer(ctx, get()) };
}

const short = (id: string, n = 12): string => id.replace(/^(scroll|tome)_/, '').slice(0, n);

function itemsSheet(ids: readonly string[], rarity: Rarity = 'common'): PixelBuffer {
  return contactSheet(
    ids.map((id) => ({ label: short(id), art: itemArt(id as ItemBaseId, rarity) })),
    { width: 640, cells: 1 },
  );
}

const slice = (from: string, to?: string): string[] => {
  const a = ITEM_BASES.indexOf(from as ItemBaseId);
  const b = to ? ITEM_BASES.indexOf(to as ItemBaseId) + 1 : ITEM_BASES.length;
  return ITEM_BASES.slice(a, b) as string[];
};

function raritySheet(): PixelBuffer {
  const ids = ['longsword', 'kite_shield', 'blood_ruby_ring', 'scroll_pyre', 'plate_cuirass', 'ruby'];
  const items: SheetItem[] = [];
  for (const id of ids) for (const r of RARITIES) items.push({ label: `${r}`, art: itemArt(id, r) });
  return contactSheet(items, { width: 640, cells: 1 });
}

function relicSheet(): PixelBuffer {
  return contactSheet(
    RELICS.map((r) => ({ label: r.id.replace(/^the_/, '').slice(0, 14), art: itemArt(r.baseId, 'relic', r.id) })),
    { width: 640, cells: 1 },
  );
}

function readabilitySheet(): PixelBuffer {
  const ids = ['bandage', 'tourniquet', 'antiseptic', 'smelling_salts', 'blood_vial', 'laudanum', 'antidote', 'ration', 'lethe_water', 'return_bell', 'fire_oil', 'holy_water', 'frost_resin', 'fire_bomb', 'ruby', 'sapphire', 'onyx', 'crypt_key', 'glass_eye', 'eldritch_eye', 'iron_band', 'silver_ring', 'rosary', 'coin_purse'];
  return contactSheet(ids.map((id) => ({ label: short(id, 10), art: itemArt(id) })), { width: 640, twice: true, gap: 4 });
}

function skillsSheet(): PixelBuffer {
  return contactSheet(HERO_SKILLS.map((id) => ({ label: id.slice(0, 9), art: skillArt(id) })), { width: 640, twice: true, gap: 4 });
}

function enemySkillsSheet(): PixelBuffer {
  return contactSheet(ENEMY_SKILL_DEFS.map((d) => ({ label: d.id.replace('enemy_', '').slice(0, 8), art: skillArt(d.id) })), { width: 640, gap: 3 });
}

function spellsSheet(): PixelBuffer {
  return contactSheet(SPELLS.map((id) => ({ label: id.slice(0, 9), art: spellArt(id) })), { width: 640, twice: true, gap: 4 });
}

function statusSheet(): PixelBuffer {
  return contactSheet(
    [...STATUSES.map((id) => ({ label: id.slice(0, 7), art: statusArt(id) })), ...WOUNDS.map((id) => ({ label: id.slice(0, 7), art: woundArt(id) }))],
    { width: 640, twice: true, gap: 4 },
  );
}

function mindSheet(): PixelBuffer {
  return contactSheet([...AFFLICTIONS, ...VIRTUES, ...TRAUMAS].map((id) => ({ label: id.slice(0, 7), art: mindIconArt(id) })), { width: 640, twice: true, gap: 4 });
}

function uiSheet(): PixelBuffer {
  return contactSheet(
    [
      ...ATTRIBUTES.map((id) => ({ label: id, art: attributeIconArt(id) })),
      ...(Object.keys(SMALL_IDS.ui) as UiName[]).map((id) => ({ label: id.slice(0, 7), art: uiIconArt(id) })),
    ],
    { width: 640, twice: true, gap: 4 },
  );
}

function treeSheet(): PixelBuffer {
  const items: SheetItem[] = [];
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
    if (kind === 'notable') {
      const seen = new Set<string>();
      nodes = nodes.filter((n) => (seen.has(n.cluster ?? n.id) ? false : (seen.add(n.cluster ?? n.id), true)));
    }
    for (const n of nodes) {
      const size = kind === 'small' ? 12 : kind === 'keystone' ? 28 : 20;
      for (const s of ['locked', 'available', 'allocated'] as const) items.push({ label: s === 'locked' ? n.id.slice(0, 9) : '', art: treeNodeArt(n, s, size) });
    }
  }
  return contactSheet(items, { width: 640, gap: 3, twice: true });
}

const ALL_OK: Record<BodyPartId, PartLook> = { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' };

function bodySheet(large: boolean): PixelBuffer {
  const base: BodyArtInput = { w: large ? 96 : 48, h: large ? 192 : 96, looks: ALL_OK, eyes: ['intact', 'intact'] };
  const variants: [string, Partial<BodyArtInput>][] = [
    ['healthy', {}],
    ['wounded', { looks: { head: 'hurt', torso: 'critical', armL: 'hurt', armR: 'ok', legL: 'mangled', legR: 'ok' }, eyes: ['injured', 'intact'], wounds: [{ type: 'fracture', part: 'armL' }] }],
    ['death\'s door', { looks: { head: 'critical', torso: 'deathsDoor', armL: 'severed', armR: 'mangled', legL: 'ok', legR: 'severed' }, eyes: ['lost', 'intact'], deathsDoor: true }],
    ['prosthetics', { looks: { ...ALL_OK, armL: 'prosthetic', armR: 'prosthetic', legL: 'prosthetic', legR: 'prosthetic' }, prosthetics: { armL: 'clockwork_arm', armR: 'hook_hand', legL: 'iron_leg', legR: 'peg_leg', eyeL: 'eldritch_eye' }, eyes: ['intact', 'prosthetic'], wounds: [{ type: 'infection', part: 'torso' }, { type: 'concussion', part: 'head' }] }],
  ];
  const items = variants.map(([label, v]) => ({ label, art: bodyArt({ ...base, ...v }) }));
  return contactSheet(items, { width: large ? 640 : 320, gap: 8 });
}

function legend(): PixelBuffer {
  const g = new PixelBuffer(200, 18).clear(st(1));
  drawText(g, 'ICONS: CONTACT SHEETS PER FAMILY', 4, 3, bn(6));
  drawText(g, 'ITEMS SIT IN IRON 24 PX CELLS', 4, 10, bn(4));
  return g;
}

export const galleryEntries: GalleryEntry[] = [
  entry('icons', 'legend', 'icon families', legend),
  entry('icons', 'items_weapons', 'main-hand and off-hand weapons (tip up, grip down)', () => itemsSheet([...slice('rusted_shortsword', 'lantern')])),
  entry('icons', 'items_armor', 'helmets, chest, hands, legs, feet', () => itemsSheet(slice('leather_hood', 'iron_sabatons'))),
  entry('icons', 'items_gear', 'jewellery, belts, backpacks, the secure pouch, containers', () => itemsSheet(slice('rosary', 'relic_case'))),
  entry('icons', 'items_consumables', 'medicine, vials, oils, ammo, bombs, runes', () => itemsSheet([...slice('bandage', 'throwing_knives'), ...slice('rune_flame', 'rune_void')])),
  entry('icons', 'items_scrolls', 'scrolls: seal + ribbon colour = school, sigil = spell', () => itemsSheet(ITEM_BASES.filter((id) => id.startsWith('scroll_')))),
  entry('icons', 'items_tomes', 'tomes: cover colour = school, embossed sigil = spell', () => itemsSheet(ITEM_BASES.filter((id) => id.startsWith('tome_')))),
  entry('icons', 'items_misc', 'key, valuables, prosthetics', () => itemsSheet(slice('crypt_key'))),
  entry('icons', 'items_rarity', 'rarity cue: common / magic teal glow / rare gold glow + iron corners / cursed violet + drip / relic copper + bone corners', raritySheet),
  entry('icons', 'items_relics', 'the 16 relics: unique variants of their bases', relicSheet),
  entry('icons', 'items_1x_2x', '1x1 items at 1x and 2x (readability)', readabilitySheet, 2),
  entry('icons', 'skills_hero', 'hero skills: iron plate, accent = damage type (1x and 2x)', skillsSheet),
  entry('icons', 'skills_enemy', 'enemy skills: blood-iron plate, picked by keyword / animation', enemySkillsSheet),
  entry('icons', 'spells', 'spells: round seal in the school colour, sigil + pictogram (1x and 2x)', spellsSheet),
  entry('icons', 'status_wound', '12 px statuses and wounds (1x and 2x)', statusSheet, 3),
  entry('icons', 'mind', 'afflictions (jagged blood disc), virtues (gold rays), traumas (violet / teal discs)', mindSheet, 3),
  entry('icons', 'attributes_ui', 'attributes and UI symbols', uiSheet, 3),
  entry('icons', 'tree_nodes', 'tree nodes: small / start / notable / keystone x locked / available / allocated', treeSheet, 2),
  entry('icons', 'body_diagram', 'body diagram 48x96: healthy, wounded, Death\'s Door + severed, prosthetics', () => bodySheet(false), 3),
  entry('icons', 'body_diagram_large', 'body diagram 96x192 (character screen)', () => bodySheet(true), 2),
  entry('ui', 'skin_sheet', 'skin: panels, tooltips, buttons, tabs, header, bars, cells, plates, ghosts, dividers, seals, cursors', skinSheet, 2),
  entry('ui', 'mock_inventory', 'mock: the vault (stash grid, drag footprint, rarity cues, equipment plates and ghosts, buttons)', mockInventory, 2),
  entry('ui', 'mock_tooltip', 'mock: rare item tooltip', () => mockTooltip('rare'), 3),
  entry('ui', 'mock_tooltip_relic', 'mock: relic item tooltip', () => mockTooltip('relic'), 3),
  entry('ui', 'mock_hud', 'mock: battle HUD deck (body diagram, bars with stress notch, statuses, belt, scrolls, skills, light meter, controls)', mockHud, 2),
];
