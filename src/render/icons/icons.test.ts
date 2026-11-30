import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AFFLICTIONS, ATTRIBUTES, HERO_SKILLS, ITEM_BASES, RARITIES, SPELLS, STATUSES, TRAUMAS, VIRTUES, WOUNDS,
} from '../../data/ids';
import { RELICS, getItemBase } from '../../data/items';
import { TREE_NODES } from '../../data/tree';
import { ENEMY_SKILL_DEFS } from '../../data/enemies';
import { INK, PALETTE_HEX, RAMPS } from '../pixel/palette';
import { itemArtRaw } from './art/items';
import { healthyBody } from '../../sim/defaults';
import type { TreeNodeDef } from '../../sim/types';
import {
  CELL, SMALL, attributeIcon, bodyDiagram, bodyPartLook, clearIconCache, glyphOf, iconsVersion, itemIcon, itemIconIsV2, itemIconSize,
  mindIcon, onIconsChange, setIconCanvasFactory, skillIcon, spellIcon, statusIcon, treeNodeIcon, treeNodeSize, uiIcon, woundIcon,
} from './index';
import { PixelBuffer } from '../pixel/buffer';
import { u32ToHex } from '../pixel/palette';
import { skillFamily } from './art/skills';
import { parseIconPack, setV2IconPack } from '../v2/icons';
import { provideV2Images, setArtSet, setV2Pack } from '../v2/store';
import type { UiIconName } from './index';

/** A canvas stand-in that records what was painted, so the placeholders can be checked without a DOM. */
interface FakeCanvas {
  width: number;
  height: number;
  pixels: (string | null)[];
  outOfBounds: number;
}
const made: FakeCanvas[] = [];
function fakeCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas: FakeCanvas = { width: w, height: h, pixels: new Array<string | null>(w * h).fill(null), outOfBounds: 0 };
  const g = {
    fillStyle: '#000',
    clearRect() {
      canvas.pixels.fill(null);
    },
    fillRect(x: number, y: number, rw: number, rh: number) {
      for (let yy = y; yy < y + rh; yy++) {
        for (let xx = x; xx < x + rw; xx++) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !Number.isInteger(xx) || !Number.isInteger(yy)) canvas.outOfBounds++;
          else canvas.pixels[yy * w + xx] = g.fillStyle;
        }
      }
    },
  };
  made.push(canvas);
  return Object.assign(canvas, { getContext: () => g }) as unknown as HTMLCanvasElement;
}
const fake = (c: HTMLCanvasElement): FakeCanvas => c as unknown as FakeCanvas;
const painted = (c: HTMLCanvasElement): number => fake(c).pixels.filter((p) => p !== null).length;
const colors = (c: HTMLCanvasElement): Set<string> => new Set(fake(c).pixels.filter((p): p is string => p !== null));
const at = (c: HTMLCanvasElement, x: number, y: number): string | null => fake(c).pixels[y * c.width + x] ?? null;

beforeAll(() => setIconCanvasFactory(fakeCanvas));
afterAll(() => setIconCanvasFactory(null));
beforeEach(() => {
  clearIconCache();
  made.length = 0;
});

const UI_NAMES: UiIconName[] = [
  'gold', 'light', 'ration', 'torch', 'lock', 'key', 'rotate', 'weight', 'skull', 'heart', 'essence', 'stress', 'eye', 'hand',
  'search', 'flee', 'pause', 'play', 'speed', 'close', 'check', 'warn', 'arrow_up', 'arrow_down', 'arrow_left', 'arrow_right',
  'plus', 'minus', 'info', 'sort', 'trash', 'bag', 'sword', 'shield', 'scroll', 'level', 'xp', 'depth', 'hunger', 'bell', 'github',
];

const node = (kind: TreeNodeDef['kind'], id = 'n1'): TreeNodeDef => ({
  id, kind, name: kind === 'keystone' ? 'Blood Magic' : 'Strength', description: '', x: 0, y: 0, links: [],
  bonus: { modifiers: [{ target: 'STR', kind: 'flat', value: 5 }] },
  ...(kind === 'keystone' ? { keystone: 'blood_magic' as const } : {}),
});

const ON_PALETTE = new Set(PALETTE_HEX.map((h) => h.toLowerCase()));

describe('icon seam', () => {
  it('item icons have the size of the item base in 24 px cells, unrotated', () => {
    expect(CELL).toBe(24);
    for (const id of ITEM_BASES) {
      const size = getItemBase(id).size;
      const icon = itemIcon(id);
      expect([icon.width, icon.height], id).toEqual([size.w * CELL, size.h * CELL]);
      expect(itemIconSize(id)).toEqual({ w: icon.width, h: icon.height });
    }
    const painting = getItemBase('oil_painting').size;
    expect([painting.w, painting.h]).toEqual([3, 2]);
    expect([itemIcon('oil_painting').width, itemIcon('oil_painting').height]).toEqual([72, 48]);
  });

  it('every icon of every family draws inside its canvas and is not blank', () => {
    const all: [string, HTMLCanvasElement, number, number][] = [
      ...ITEM_BASES.map((id): [string, HTMLCanvasElement, number, number] => [`item ${id}`, itemIcon(id), itemIconSize(id).w, itemIconSize(id).h]),
      ...HERO_SKILLS.map((id): [string, HTMLCanvasElement, number, number] => [`skill ${id}`, skillIcon(id), CELL, CELL]),
      ...[...ENEMY_SKILL_DEFS.map((d) => d.id), 'tree_unknown', 'enemy_not_in_data'].map(
        (id): [string, HTMLCanvasElement, number, number] => [`skill ${id}`, skillIcon(id as `enemy_${string}`), CELL, CELL],
      ),
      ...SPELLS.map((id): [string, HTMLCanvasElement, number, number] => [`spell ${id}`, spellIcon(id), CELL, CELL]),
      ...STATUSES.map((id): [string, HTMLCanvasElement, number, number] => [`status ${id}`, statusIcon(id), SMALL, SMALL]),
      ...WOUNDS.map((id): [string, HTMLCanvasElement, number, number] => [`wound ${id}`, woundIcon(id), SMALL, SMALL]),
      ...[...TRAUMAS, ...AFFLICTIONS, ...VIRTUES].map((id): [string, HTMLCanvasElement, number, number] => [`mind ${id}`, mindIcon(id), SMALL, SMALL]),
      ...ATTRIBUTES.map((id): [string, HTMLCanvasElement, number, number] => [`attr ${id}`, attributeIcon(id), SMALL, SMALL]),
      ...UI_NAMES.map((id): [string, HTMLCanvasElement, number, number] => [`ui ${id}`, uiIcon(id), SMALL, SMALL]),
    ];
    for (const [name, icon, w, h] of all) {
      expect([icon.width, icon.height], name).toEqual([w, h]);
      expect(fake(icon).outOfBounds, `${name} paints outside`).toBe(0);
      expect(painted(icon), `${name} is blank`).toBeGreaterThan(Math.min(40, (w * h) / 6));
      expect(colors(icon).size, `${name} is too flat`).toBeGreaterThan(name.startsWith("ui ") ? 1 : 2);
      for (const c of colors(icon)) expect(ON_PALETTE.has(c.toLowerCase()), `${name}: ${c} is off the master palette`).toBe(true);
    }
  });

  it('caches per key, shares canvases and is deterministic', () => {
    const a = itemIcon('longsword');
    expect(itemIcon('longsword')).toBe(a);
    expect(itemIcon('longsword', { rarity: 'common' })).toBe(a);
    const rare = itemIcon('longsword', { rarity: 'rare' });
    expect(rare).not.toBe(a);
    expect(fake(rare).pixels).not.toEqual(fake(a).pixels); // the rarity tints the frame
    expect(skillIcon('slash')).toBe(skillIcon('slash'));
    expect(skillIcon('slash')).not.toBe(statusIcon('bleed'));
    const before = made.length;
    for (const r of RARITIES) itemIcon('ruby', { rarity: r });
    for (const r of RARITIES) itemIcon('ruby', { rarity: r });
    expect(made.length).toBe(before + RARITIES.length);

    for (const r of RARITIES) {
      if (r === 'common') continue;
      expect(fake(itemIcon('ruby', { rarity: r })).pixels, `${r} cue`).not.toEqual(fake(itemIcon('ruby')).pixels);
    }
    const first = [...fake(itemIcon('kite_shield')).pixels];
    clearIconCache();
    expect(fake(itemIcon('kite_shield')).pixels).toEqual(first);
    // different ids look different
    expect(fake(itemIcon('ruby')).pixels).not.toEqual(fake(itemIcon('onyx')).pixels);
    expect(fake(uiIcon('arrow_left')).pixels).not.toEqual(fake(uiIcon('arrow_right')).pixels);
  });

  it('every item keeps its 1 px clear margin at every rarity, and no art is clipped by its canvas', () => {
    for (const id of ITEM_BASES) {
      const raw = itemArtRaw(id);
      // an opaque non-ink pixel on the canvas edge means the drawing ran off the canvas (lost pixels)
      for (let x = 0; x < raw.w; x++) {
        for (const y of [0, raw.h - 1]) expect(raw.get(x, y) === 0 || raw.get(x, y) === INK, `${id} clipped at ${x},${y}`).toBe(true);
      }
      for (let y = 0; y < raw.h; y++) {
        for (const x of [0, raw.w - 1]) expect(raw.get(x, y) === 0 || raw.get(x, y) === INK, `${id} clipped at ${x},${y}`).toBe(true);
      }
      for (const r of RARITIES) {
        const icon = itemIcon(id, { rarity: r });
        const { width: w, height: h } = icon;
        for (let x = 0; x < w; x++) {
          expect(at(icon, x, 0), `${id} ${r} top margin`).toBeNull();
          expect(at(icon, x, h - 1), `${id} ${r} bottom margin`).toBeNull();
        }
        for (let y = 0; y < h; y++) {
          expect(at(icon, 0, y), `${id} ${r} left margin`).toBeNull();
          expect(at(icon, w - 1, y), `${id} ${r} right margin`).toBeNull();
        }
      }
    }
    for (const relic of RELICS) {
      const raw = itemArtRaw(relic.baseId, relic.id);
      const b = raw.bounds()!;
      expect(b.w <= raw.w - 2 && b.h <= raw.h - 2, `${relic.id} too big for its margin`).toBe(true);
    }
  });

  it('relics: every relic id draws a variant of its base at the base size', () => {
    for (const relic of RELICS) {
      const icon = itemIcon(relic.baseId, { rarity: 'relic', relicId: relic.id });
      const size = itemIconSize(relic.baseId);
      expect([icon.width, icon.height], relic.id).toEqual([size.w, size.h]);
      expect(painted(icon), relic.id).toBeGreaterThan(40);
      // cached per relic, and the relicId only matters for relic rarity
      expect(itemIcon(relic.baseId, { rarity: 'relic', relicId: relic.id })).toBe(icon);
      expect(itemIcon(relic.baseId, { rarity: 'rare', relicId: relic.id })).toBe(itemIcon(relic.baseId, { rarity: 'rare' }));
    }
    // a few relics are visibly unique, not just a recolour of the frame
    for (const id of ['aldrics_oath', 'gorefathers_saw', 'crown_of_ten_thousand_eyes', 'ghoulmaw']) {
      const relic = RELICS.find((r) => r.id === id)!;
      expect(fake(itemIcon(relic.baseId, { rarity: 'relic', relicId: id })).pixels, id).not.toEqual(fake(itemIcon(relic.baseId, { rarity: 'relic' })).pixels);
    }
  });

  it('every real tree node draws in all three states', () => {
    for (const n of TREE_NODES) {
      for (const state of ['locked', 'available', 'allocated'] as const) {
        const icon = treeNodeIcon(n, state);
        expect(icon.width, n.id).toBe(treeNodeSize(n.kind));
        expect(painted(icon), `${n.id} ${state}`).toBeGreaterThan(30);
        expect(at(icon, 0, 0), n.id).toBeNull();
      }
    }
  });

  it('tree nodes: size by kind, look by state', () => {
    expect([treeNodeSize('small'), treeNodeSize('notable'), treeNodeSize('start'), treeNodeSize('keystone')]).toEqual([12, 20, 20, 28]);
    for (const kind of ['small', 'notable', 'start', 'keystone'] as const) {
      const icons = (['locked', 'available', 'allocated'] as const).map((state) => treeNodeIcon(node(kind), state));
      for (const icon of icons) {
        expect(icon.width).toBe(treeNodeSize(kind));
        expect(icon.height).toBe(treeNodeSize(kind));
        expect(fake(icon).outOfBounds).toBe(0);
        expect(at(icon, 0, 0)).toBeNull(); // not a square: the corners stay transparent
      }
      expect(fake(icons[0]!).pixels).not.toEqual(fake(icons[1]!).pixels);
      expect(fake(icons[1]!).pixels).not.toEqual(fake(icons[2]!).pixels);
      expect(treeNodeIcon(node(kind), 'locked')).toBe(icons[0]);
    }
  });

  it('body diagram: 48 × 96 and 96 × 192, one look per part state, cached by what it shows', () => {
    const body = healthyBody(100);
    const healthy = bodyDiagram(body);
    expect([healthy.width, healthy.height]).toEqual([48, 96]);
    expect(fake(healthy).outOfBounds).toBe(0);
    expect(bodyDiagram(healthyBody(100))).toBe(healthy); // same picture, other object
    const hex = (ramp: string) => PALETTE_HEX_OF(ramp);
    // healthy = bone parchment, no amber, no fresh red
    expect(BODY_COLORS(healthy).some((c) => hex('bone').includes(c))).toBe(true);
    expect(BODY_COLORS(healthy).some((c) => hex('gold').includes(c))).toBe(false);

    const hurt = healthyBody(100);
    hurt.parts.torso.hp = 18; // 50 %
    hurt.parts.head.hp = 2;
    expect(bodyPartLook(hurt, 'torso', 100)).toBe('hurt');
    expect(bodyPartLook(hurt, 'head', 100)).toBe('critical');
    expect(bodyPartLook(hurt, 'torso')).toBe('ok'); // without the maximum only structure is known
    expect(bodyDiagram(hurt)).toBe(healthy);
    const hurtIcon = bodyDiagram(hurt, { maxHp: 100 });
    expect(hurtIcon).not.toBe(healthy);
    expect(BODY_COLORS(hurtIcon).some((c) => hex('gold').includes(c))).toBe(true); // amber torso
    expect(BODY_COLORS(hurtIcon)).toContain('#a11b1f'); // red head (blood 5)

    const maimed = healthyBody(100);
    maimed.parts.armL = { hp: 0, condition: 'mangled' };
    maimed.parts.legR = { hp: 0, condition: 'severed' };
    maimed.parts.legL = { hp: 0, condition: 'severed' };
    maimed.prosthetics.legL = 'peg_leg';
    maimed.eyes.eyeR = 'lost';
    expect(BODY_PARTS_LOOK(maimed)).toEqual({ head: 'ok', torso: 'ok', armL: 'mangled', armR: 'ok', legL: 'prosthetic', legR: 'severed' });
    const maimedIcon = bodyDiagram(maimed);
    expect(BODY_COLORS(maimedIcon)).toEqual(expect.arrayContaining(['#3e080f', '#e4d9b8'])); // dark meat + bone gash
    expect(BODY_COLORS(maimedIcon).some((c) => hex('rust').includes(c))).toBe(true); // the wooden peg
    expect(fake(maimedIcon).pixels).not.toEqual(fake(healthy).pixels);
    const oneEye = healthyBody(100);
    oneEye.eyes.eyeL = 'injured';
    expect(fake(bodyDiagram(oneEye)).pixels).not.toEqual(fake(healthy).pixels);
    const door = healthyBody(100);
    door.deathsDoor = true;
    expect(fake(bodyDiagram(door)).pixels).not.toEqual(fake(healthy).pixels);
    const fractured = healthyBody(100);
    fractured.wounds.push({ id: 'w1', type: 'fracture', part: 'armR', roomsUntreated: 0, treated: false });
    expect(fake(bodyDiagram(fractured)).pixels).not.toEqual(fake(healthy).pixels);

    for (const [w, h] of [[24, 48], [96, 192]] as const) {
      const icon = bodyDiagram(body, { w, h });
      expect([icon.width, icon.height]).toEqual([w, h]);
      expect(fake(icon).outOfBounds).toBe(0);
      expect(painted(icon)).toBeGreaterThan((w * h) / 6);
      for (const c of colors(icon)) expect(ON_PALETTE.has(c)).toBe(true);
    }
  });

  it('glyphs are short and readable', () => {
    expect(glyphOf('kite_shield')).toBe('KS');
    expect(glyphOf('scroll_ember_volley')).toBe('SEV');
    expect(glyphOf('longsword')).toBe('LON');
    expect(glyphOf('longsword', 2)).toBe('LO');
    expect(glyphOf('eyeInjured', 2)).toBe('EI');
    expect(glyphOf('deathsDoorRecovery')).toBe('DDR');
    expect(glyphOf('STR', 2)).toBe('ST');
    expect(glyphOf('whispers_of_the_void', 3)).toBe('WOT');
    expect(glyphOf('')).toBe('?');
  });
});

function PALETTE_HEX_OF(ramp: string): string[] {
  return (RAMPS as unknown as Record<string, readonly string[]>)[ramp]!.map((h) => h.toLowerCase());
}
function BODY_COLORS(icon: HTMLCanvasElement): string[] {
  return [...colors(icon)];
}
function BODY_PARTS_LOOK(body: ReturnType<typeof healthyBody>): Record<string, string> {
  return Object.fromEntries((['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const).map((p) => [p, bodyPartLook(body, p)]));
}

// Assets v2 (ADR 0036): the seam asks the icon pack first. Nothing is ever decoded under Node, so every test above
// saw the procedural art; here a small pack is put in by hand.
describe('icon seam: the v2 icon pack', () => {
  const X = RAMPS.teal[6];
  const Y = RAMPS.gold[5];
  /** An atlas: a 24 × 24 block of X with a transparent 4 px margin at (0, 0), all Y elsewhere. */
  const atlas = (): PixelBuffer => {
    const buf = new PixelBuffer(96, 48);
    buf.data.fill(0xff000000 | (parseInt(Y.slice(5, 7), 16) << 16) | (parseInt(Y.slice(3, 5), 16) << 8) | parseInt(Y.slice(1, 3), 16));
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) buf.data[y * 96 + x] = x >= 4 && x < 20 && y >= 4 && y < 20 ? (0xff000000 | (parseInt(X.slice(5, 7), 16) << 16) | (parseInt(X.slice(3, 5), 16) << 8) | parseInt(X.slice(1, 3), 16)) >>> 0 : 0;
    return buf;
  };
  const pack = () =>
    parseIconPack(
      {
        sheets: { a: 'a.png' },
        icons: {
          'item/ruby': ['a', 0, 0, 24, 24],
          'item/longsword': ['a', 24, 0, 24, 24], // not the seam's 24 × 96: never shown
          'relic/vicars_covenant': ['a', 48, 0, 24, 24],
          'skill/enemy_bite': ['a', 24, 0, 24, 24],
          'spell/pyre': ['a', 24, 24, 24, 24],
          'status/bleed': ['a', 48, 24, 12, 12],
        },
      },
      undefined,
      (p) => p === 'icons/a.png',
    );
  const tick = (): Promise<void> => Promise.resolve();

  beforeEach(() => {
    setV2Pack(undefined);
    setV2IconPack(pack());
    setArtSet('v2');
    clearIconCache();
  });
  afterAll(() => {
    setV2IconPack(undefined);
    setV2Pack(undefined);
    setArtSet('v2');
  });

  it('shows the pack picture once its atlas is decoded: the SAME canvas, repainted, and the listeners are told', async () => {
    const ruby = itemIcon('ruby');
    const procedural = [...fake(ruby).pixels];
    expect(itemIconIsV2('ruby')).toBe(false);
    let told = 0;
    const off = onIconsChange(() => told++);
    const v0 = iconsVersion();
    provideV2Images([['icons/a.png', atlas()]]);
    expect(iconsVersion()).toBeGreaterThan(v0);
    expect(told).toBe(0); // in a microtask: every cache repaints first
    await tick();
    expect(told).toBe(1);
    expect(itemIcon('ruby')).toBe(ruby);
    expect(itemIconIsV2('ruby')).toBe(true);
    expect(fake(ruby).pixels).not.toEqual(procedural);
    expect(at(ruby, 10, 10)).toBe(u32ToHex(parseInt('ff', 16) << 24 | (parseInt(X.slice(5, 7), 16) << 16) | (parseInt(X.slice(3, 5), 16) << 8) | parseInt(X.slice(1, 3), 16)));
    expect(at(ruby, 0, 0)).toBeNull(); // the transparent margin was cleared, not left from the old art
    expect(colors(ruby).size).toBe(1);

    // the rarity cue is the engine's, on top of the pack's picture
    const rare = itemIcon('ruby', { rarity: 'rare' });
    expect(at(rare, 10, 10)).toBe(at(ruby, 10, 10));
    expect(at(rare, 3, 10)).not.toBeNull(); // the glow hugging the silhouette
    expect(colors(rare).size).toBeGreaterThan(1);

    // back to the classic art: the same canvas again, the old pixels again
    setArtSet('legacy');
    await tick();
    expect(told).toBe(2);
    expect(itemIcon('ruby')).toBe(ruby);
    expect(fake(ruby).pixels).toEqual(procedural);
    expect(itemIconIsV2('ruby')).toBe(false);
    setArtSet('v2');
    expect(at(itemIcon('ruby'), 10, 10)).toBe(at(rare, 10, 10));
    await tick();
    expect(told).toBe(3);
    off();
    setArtSet('legacy');
    await tick();
    expect(told).toBe(3); // not after `off`
  });

  it('a picture of another size is never shown; families without a picture stay procedural', () => {
    const sword = [...fake(itemIcon('longsword')).pixels];
    const slash = [...fake(skillIcon('slash')).pixels];
    provideV2Images([['icons/a.png', atlas()]]);
    expect(itemIconIsV2('longsword')).toBe(false);
    expect([itemIcon('longsword').width, itemIcon('longsword').height]).toEqual([24, 96]);
    expect(fake(itemIcon('longsword')).pixels).toEqual(sword);
    expect(fake(skillIcon('slash')).pixels).toEqual(slash);
    expect(colors(spellIcon('pyre')).size).toBe(1);
    expect(colors(statusIcon('bleed')).size).toBe(1);
    expect(colors(statusIcon('burn')).size).toBeGreaterThan(1);
  });

  it('a relic shows its own picture, or its base\'s when the pack has none; an enemy skill its family\'s', () => {
    provideV2Images([['icons/a.png', atlas()]]);
    const own = itemIcon('blood_ruby_ring', { rarity: 'relic', relicId: 'vicars_covenant' });
    expect(itemIconIsV2('blood_ruby_ring', 'vicars_covenant')).toBe(true);
    expect(itemIconIsV2('blood_ruby_ring')).toBe(false);
    expect(at(own, 12, 12)).toBe(Y.toLowerCase());
    const viaBase = itemIcon('ruby', { rarity: 'relic', relicId: 'no_such_relic' });
    expect(at(viaBase, 10, 10)).toBe(X.toLowerCase());
    expect(skillFamily('enemy_ghoul_bite')).toBe('enemy_bite');
    expect(skillFamily('enemy_rusty_slash')).toBe('enemy_swing_light');
    expect(skillFamily('slash')).toBe('');
    expect(colors(skillIcon('enemy_ghoul_bite')).size).toBe(1);
    expect(colors(skillIcon('enemy_ghoul_claw')).size).toBeGreaterThan(1); // no picture for its family: procedural
  });
});
