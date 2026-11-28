import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AFFLICTIONS, ATTRIBUTES, HERO_SKILLS, ITEM_BASES, RARITIES, SPELLS, STATUSES, TRAUMAS, VIRTUES, WOUNDS,
} from '../../data/ids';
import { getItemBase } from '../../data/items';
import { healthyBody } from '../../sim/defaults';
import type { TreeNodeDef } from '../../sim/types';
import {
  CELL, SMALL, attributeIcon, bodyDiagram, bodyPartLook, clearIconCache, glyphOf, itemIcon, itemIconSize, mindIcon,
  setIconCanvasFactory, skillIcon, spellIcon, statusIcon, treeNodeIcon, treeNodeSize, uiIcon, woundIcon,
} from './index';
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
  'plus', 'minus', 'info', 'sort', 'trash', 'bag', 'sword', 'shield', 'scroll', 'level', 'xp', 'depth', 'hunger', 'bell',
];

const node = (kind: TreeNodeDef['kind'], id = 'n1'): TreeNodeDef => ({
  id, kind, name: kind === 'keystone' ? 'Blood Magic' : 'Strength', description: '', x: 0, y: 0, links: [],
  bonus: { modifiers: [{ target: 'STR', kind: 'flat', value: 5 }] },
  ...(kind === 'keystone' ? { keystone: 'blood_magic' as const } : {}),
});

describe('icon seam (placeholders)', () => {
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
      ['skill enemy', skillIcon('enemy_ghoul_claw'), CELL, CELL],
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
      expect(painted(icon), `${name} is blank`).toBeGreaterThan(8);
      expect(colors(icon).size, `${name} is one flat colour`).toBeGreaterThan(1);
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

    const first = [...fake(itemIcon('kite_shield')).pixels];
    clearIconCache();
    expect(fake(itemIcon('kite_shield')).pixels).toEqual(first);
    // different ids look different
    expect(fake(itemIcon('ruby')).pixels).not.toEqual(fake(itemIcon('onyx')).pixels);
    expect(fake(uiIcon('arrow_left')).pixels).not.toEqual(fake(uiIcon('arrow_right')).pixels);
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

  it('body diagram: 48 × 96, one look per part state, cached by what it shows', () => {
    const body = healthyBody(100);
    const healthy = bodyDiagram(body);
    expect([healthy.width, healthy.height]).toEqual([48, 96]);
    expect(fake(healthy).outOfBounds).toBe(0);
    expect(bodyDiagram(healthyBody(100))).toBe(healthy); // same picture, other object
    expect(BODY_COLORS(healthy)).toContain('#6f9a52');

    const hurt = healthyBody(100);
    hurt.parts.torso.hp = 18; // 50 %
    hurt.parts.head.hp = 2;
    expect(bodyPartLook(hurt, 'torso', 100)).toBe('hurt');
    expect(bodyPartLook(hurt, 'head', 100)).toBe('critical');
    expect(bodyPartLook(hurt, 'torso')).toBe('ok'); // without the maximum only structure is known
    expect(bodyDiagram(hurt)).toBe(healthy);
    const hurtIcon = bodyDiagram(hurt, { maxHp: 100 });
    expect(hurtIcon).not.toBe(healthy);
    expect(BODY_COLORS(hurtIcon)).toEqual(expect.arrayContaining(['#c8a149', '#c2562f']));

    const maimed = healthyBody(100);
    maimed.parts.armL = { hp: 0, condition: 'mangled' };
    maimed.parts.legR = { hp: 0, condition: 'severed' };
    maimed.parts.legL = { hp: 0, condition: 'severed' };
    maimed.prosthetics.legL = 'peg_leg';
    maimed.eyes.eyeR = 'lost';
    expect(BODY_PARTS_LOOK(maimed)).toEqual({ head: 'ok', torso: 'ok', armL: 'mangled', armR: 'ok', legL: 'prosthetic', legR: 'severed' });
    const maimedIcon = bodyDiagram(maimed);
    expect(BODY_COLORS(maimedIcon)).toEqual(expect.arrayContaining(['#7a1218', '#5f8a96', '#2a2530']));
    expect(fake(maimedIcon).pixels).not.toEqual(fake(healthy).pixels);
    const oneEye = healthyBody(100);
    oneEye.eyes.eyeL = 'injured';
    expect(fake(bodyDiagram(oneEye)).pixels).not.toEqual(fake(healthy).pixels);

    const small = bodyDiagram(body, { w: 24, h: 48 });
    expect([small.width, small.height]).toEqual([24, 48]);
    expect(fake(small).outOfBounds).toBe(0);
    expect(painted(small)).toBeGreaterThan(200);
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

function BODY_COLORS(icon: HTMLCanvasElement): string[] {
  return [...colors(icon)];
}
function BODY_PARTS_LOOK(body: ReturnType<typeof healthyBody>): Record<string, string> {
  return Object.fromEntries((['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const).map((p) => [p, bodyPartLook(body, p)]));
}
