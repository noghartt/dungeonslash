/**
 * The painted screens of the v2 pack behind their procedural selves (ADR 0036): title, village, level-map desk,
 * loading niche, shop interiors. Driven by small stills painted in code (Node cannot decode the shipped PNGs —
 * which is why every other test sees the procedural art whatever lies in `assets/v2`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, PALETTE_U32, isOnPalette, u32ToHex } from '../../pixel/palette';
import { cutLoopSheet, loadV2Scenes, provideV2Loop, setV2Scenes, type V2SceneDef } from '../../v2/scenes';
import { setV2Decoder } from '../../v2/loader';
import { EMPTY_PACK } from '../../v2/pack';
import { provideV2Images, setArtSet, setV2Pack, v2Status } from '../../v2/store';
import { INTERIOR_H, INTERIOR_W, renderInterior, renderInteriorLegacy } from '../interiors';
import { ROOM_H, ROOM_W } from '../stage';
import { renderTitle, renderTitleLegacy } from '../title';
import { gravenholdArt, renderVillage, renderVillageLegacy, villageHit, villageLayout, villageLayoutLegacy } from '../village';
import { curlRect, driftNoise, gutter, stepRect, stepTables, veil, waverRect, zoneBytes } from './fx';
import { interiorV2, loadingArtV2, mapArtV2 } from './scenes';
import { renderTitleV2, resetTitleV2 } from './title';
import { VILLAGE_ORDER, VILLAGE_ORDER_COMPLETE, villageV2 } from './village';

afterEach(() => {
  setArtSet('v2');
  setV2Scenes(undefined);
  setV2Pack(undefined);
  resetTitleV2();
});

const same = (a: PixelBuffer, b: PixelBuffer): boolean => a.w === b.w && a.h === b.h && a.data.every((v, i) => v === b.data[i]);
const onPalette = (g: PixelBuffer): boolean => g.data.every((c) => isOnPalette(c));
const scenes = (...defs: V2SceneDef[]): void => setV2Scenes({ scenes: new Map(defs.map((d) => [d.id, d])), problems: [] });

/** A night of two tones with a moon, a town of gold windows and a band of mist: every pixel a palette colour. */
function paintedNight(): PixelBuffer {
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  for (let y = 0; y < ROOM_H; y++) for (let x = 0; x < ROOM_W; x++) g.data[y * ROOM_W + x] = y < 200 ? ((x >> 3) + (y >> 3)) % 2 ? PAL.violet[2]! : PAL.violet[1]! : PAL.night[3]!;
  g.fillCircle(480, 80, 40, PAL.blood[5]!);
  for (let i = 0; i < 12; i++) g.fillRect(300 + i * 20, 260, 3, 4, PAL.gold[6]!);
  return g;
}

const MASK_COLORS: readonly number[] = [PAL.blood[4]!, PAL.rust[6]!, PAL.gold[4]!, PAL.sick[6]!, PAL.violet[5]!, PAL.teal[5]!, PAL.steel[5]!, PAL.night[6]!];
/** Eight houses in a row (the two back ones stand taller behind their neighbours), one mask colour each. */
function paintedStreet(skip?: BuildingId): { base: PixelBuffer; ids: PixelBuffer; def: V2SceneDef } {
  const base = paintedNight();
  const ids = new PixelBuffer(ROOM_W, ROOM_H);
  const colors: Record<string, number> = {};
  VILLAGE_ORDER.forEach((id, k) => {
    colors[`ids.${id}`] = MASK_COLORS[k]!;
    if (id === skip) return;
    const back = id === 'chapel' || id === 'scriptorium';
    const x = back ? (id === 'chapel' ? 150 : 400) : 20 + (k - 2) * 100;
    const top = back ? 60 : 180;
    const w = back ? 60 : 90;
    base.fillRect(x, top, w, 300 - top, PAL.stone[4]!);
    base.fillRect(x + 10, top + 20, 6, 10, PAL.gold[6]!);
    // front houses are painted later (VILLAGE_ORDER is back to front): they win the pixels they share
    ids.fillRect(x, top, w, 300 - top, MASK_COLORS[k]!);
  });
  const def: V2SceneDef = { id: 'village', images: { base: 'scenes/village/base.png', ids: 'scenes/village/ids.png' }, marks: { torch: [[30, 250, 9, 14]], forge: [[430, 250, 30, 30]], smoke: [[160, 30, 20, 30]], lights: [[30, 200, 6, 10]], puddles: [[0, 302, 640, 20]], 'door.gate': [[62, 299]] }, colors };
  return { base, ids, def };
}

describe('v2 fx: life on the palette', () => {
  it('steps every palette colour along its own ramp and never off the palette', () => {
    const t = stepTables();
    for (let i = 0; i < PALETTE_U32.length; i++) for (const table of [t.down, t.up, t.upCool, t.downWarm, t.upRed, t.downRed, t.upWarm]) expect(isOnPalette(table[i]!), u32ToHex(PALETTE_U32[i]!)).toBe(true);
    const at = (c: number): number => PALETTE_U32.indexOf(c);
    expect(t.down[at(PAL.stone[4]!)]).toBe(PAL.stone[3]);
    expect(t.up[at(PAL.stone[4]!)]).toBe(PAL.stone[5]);
    expect(t.down[at(PAL.stone[0]!)]).toBe(PAL.stone[0]);
    // an accent walks the ramp it continues: ember falls into gold, crimson into blood, frost into night
    expect(t.down[at(PAL.ember[0]!)]).toBe(PAL.gold[3]);
    expect(t.down[at(PAL.crimson[0]!)]).toBe(PAL.blood[4]);
    expect(t.down[at(PAL.frost[0]!)]).toBe(PAL.night[6]);
    // the filtered tables leave the other ramps alone
    expect(t.upCool[at(PAL.gold[5]!)]).toBe(PAL.gold[5]);
    expect(t.upCool[at(PAL.night[3]!)]).toBe(PAL.night[4]);
    expect(t.downWarm[at(PAL.gold[5]!)]).toBe(PAL.gold[4]);
    expect(t.downWarm[at(PAL.stone[5]!)]).toBe(PAL.stone[5]);
    expect(t.upRed[at(PAL.blood[3]!)]).toBe(PAL.blood[4]);
    expect(t.upRed[at(PAL.violet[3]!)]).toBe(PAL.violet[3]);
  });

  it('a veil touches only its zone, drifts with time, wraps without a seam and stays on the palette', () => {
    const noise = driftNoise(64, 16, 12, 5, 3);
    expect(Math.min(...noise)).toBe(0);
    expect(Math.max(...noise)).toBe(255);
    const base = new PixelBuffer(64, 16).fillRect(0, 0, 64, 16, PAL.violet[3]!);
    const zone = new Uint8Array(64 * 16).fill(1);
    for (let i = 0; i < 64 * 8; i++) zone[i] = 0;
    const at = (shift: number): PixelBuffer => {
      const g = base.clone();
      veil(g, zone, 1, [0, 16], [{ noise, w: 64, h: 16, shift, y0: 0, weight: 1 }], 0.5, 0.8, stepTables().down, stepTables().down);
      return g;
    };
    const a = at(0);
    expect(onPalette(a)).toBe(true);
    for (let i = 0; i < 64 * 8; i++) expect(a.data[i]).toBe(PAL.violet[3]);
    expect(a.data.some((c) => c === PAL.violet[2])).toBe(true);
    expect(a.data.some((c) => c === PAL.violet[3] && true)).toBe(true);
    expect(same(a, at(0))).toBe(true);
    expect(same(a, at(7))).toBe(false);
    expect(same(a, at(64 * 3))).toBe(true); // one period later it is the same field
    expect(same(a, at(-64))).toBe(true);
  });

  it('wavering, curling and guttering only move the painting’s own pixels inside their rects', () => {
    const src = new PixelBuffer(20, 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) src.set(x, y, x < 10 ? PAL.gold[6]! : PAL.rust[2]!);
    const colours = new Set([PAL.gold[6]!, PAL.rust[2]!, PAL.gold[5]!]);
    for (const fx of [waverRect, curlRect]) {
      let moved = false;
      for (let t = 0; t < 2000; t += 100) {
        const g = src.clone();
        fx(g, src, 4, 2, 12, 14, t, 3, 2);
        for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if (x < 4 || x >= 16 || y < 2 || y >= 16) expect(g.get(x, y)).toBe(src.get(x, y));
        expect(g.data.every((c) => colours.has(c))).toBe(true);
        moved ||= !same(g, src);
      }
      expect(moved).toBe(true);
    }
    let dimmed = 0;
    for (let t = 0; t < 20000; t += 170) {
      const g = src.clone();
      gutter(g, [[0, 0, 4, 4]], t, 1, 0.2);
      if (g.get(1, 1) === PAL.gold[5]) dimmed++;
      expect(g.get(12, 12)).toBe(PAL.rust[2]);
    }
    expect(dimmed).toBeGreaterThan(5);
    expect(dimmed).toBeLessThan(80);
    const g = src.clone();
    stepRect(g, -5, -5, 8, 8, stepTables().down);
    expect(g.get(0, 0)).toBe(PAL.gold[5]);
    expect(g.get(3, 3)).toBe(PAL.gold[6]);
    expect(zoneBytes(src, [PAL.rust[2], undefined, PAL.gold[6]])[0]).toBe(3);
  });

  it('a rect far larger than the frame, or off it, costs only its part on the frame (a mark is data)', () => {
    const src = new PixelBuffer(20, 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) src.set(x, y, (x + y) % 2 ? PAL.gold[6]! : PAL.rust[2]!);
    const t0 = Date.now();
    for (const fx of [waverRect, curlRect]) {
      for (const [x, y, w, h] of [[0, 0, 8, 1e9], [0, 0, 1e9, 8], [-1e9, -1e9, 2e9, 2e9], [-40, 3, 50, 5], [25, 25, 1e6, 1e6]] as const) {
        const g = src.clone();
        fx(g, src, x, y, w, h, 700, 2, 3);
        expect(g.data.every((c) => c === PAL.gold[6] || c === PAL.rust[2])).toBe(true);
      }
    }
    gutter(src.clone(), [[0, 0, 1e9, 1e9]], 0, 1, 1);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe('v2 title', () => {
  it('is the procedural title until the still is there, and again under the legacy set', () => {
    expect(renderTitleV2(0)).toBeUndefined();
    expect(same(renderTitle(500), renderTitleLegacy(500))).toBe(true);
    scenes({ id: 'title', images: { base: 'scenes/title/base.png' }, marks: {}, colors: {} });
    expect(renderTitleV2(0)).toBeUndefined(); // named, not decoded
    provideV2Images([['scenes/title/base.png', paintedNight()]]);
    expect(renderTitleV2(0)).toBeDefined();
    expect(same(renderTitle(500), renderTitleLegacy(500))).toBe(false);
    setArtSet('legacy');
    expect(renderTitleV2(0)).toBeUndefined();
    expect(same(renderTitle(500), renderTitleLegacy(500))).toBe(true);
  }, 30000);

  it('a still of another size is refused (legacy title) and the debug hook says why', () => {
    scenes({ id: 'title', images: { base: 'scenes/title/base.png' }, marks: {}, colors: {} });
    provideV2Images([['scenes/title/base.png', new PixelBuffer(320, 180)]]);
    expect(renderTitleV2(0)).toBeUndefined();
    expect(v2Status().problems.join()).toMatch(/scenes\/title\/base\.png: 320×180, the scene needs 640×360/);
  });

  it('moves: veils over its zones, guttering windows, the rose, ash — deterministic in t, on the palette, the still untouched', () => {
    const base = paintedNight();
    const zones = new PixelBuffer(ROOM_W, ROOM_H);
    zones.fillRect(0, 0, ROOM_W, 200, PAL.blood[4]!);
    zones.fillRect(0, 200, ROOM_W, 160, PAL.night[6]!);
    const before = base.clone();
    scenes({ id: 'title', images: { base: 'scenes/title/base.png', zones: 'scenes/title/zones.png' }, marks: { lights: Array.from({ length: 12 }, (_, i) => [300 + i * 20, 260, 3, 4]), rose: [[470, 70, 20, 20]] }, colors: { sky: PAL.blood[4]!, mist: PAL.night[6]! } });
    provideV2Images([['scenes/title/base.png', base], ['scenes/title/zones.png', zones]]);
    const a = renderTitleV2(1000)!.clone();
    const b = renderTitleV2(1000)!.clone();
    const c = renderTitleV2(9000)!.clone();
    expect(same(a, b)).toBe(true);
    expect(same(a, c)).toBe(false);
    expect(onPalette(a) && onPalette(c)).toBe(true);
    expect(same(base, before)).toBe(true);
    // cloud shadow fell on the sky and on the moon; the mist lightened the valley
    const changed = (g: PixelBuffer, from: number, to: number): boolean => g.data.some((v, i) => base.data[i] === from && v === to);
    expect(changed(a, PAL.violet[2]!, PAL.violet[1]!)).toBe(true);
    expect(changed(a, PAL.blood[5]!, PAL.blood[4]!) || changed(c, PAL.blood[5]!, PAL.blood[4]!)).toBe(true);
    expect(changed(a, PAL.night[3]!, PAL.night[4]!)).toBe(true);
    // over a few seconds some window gutters and the rose breathes
    let gutters = false;
    let rose = false;
    for (let t = 0; t < 12000; t += 170) {
      const g = renderTitleV2(t)!;
      gutters ||= g.get(301, 261) === PAL.gold[5];
      rose ||= g.get(480, 80) === PAL.blood[6];
    }
    expect(gutters && rose).toBe(true);
  });

  it('plays the loop from its first frame whenever it arrives, in step with scene time', () => {
    const base = paintedNight();
    const loop = { files: ['a.png'], frames: 2, perFile: 2, fps: 6, frameW: ROOM_W, frameH: ROOM_H, x: 0, y: 0 };
    scenes({ id: 'title', images: { base: 'scenes/title/base.png' }, loop, marks: {}, colors: {} });
    provideV2Images([['scenes/title/base.png', base]]);
    const still = renderTitleV2(5000)!.clone();
    // two frames: one bone pixel at (10, 300) in the first, at (11, 300) in the second (ash never falls there twice)
    const sheet = new PixelBuffer(ROOM_W * 2, ROOM_H);
    sheet.set(10, 300, PAL.bone[7]!);
    sheet.set(ROOM_W + 11, 300, PAL.bone[7]!);
    const frames = cutLoopSheet(sheet, loop, 2);
    if (typeof frames === 'string') throw new Error(frames);
    provideV2Loop('title', frames);
    expect(still.get(10, 300)).not.toBe(PAL.bone[7]);
    expect(renderTitleV2(7000)!.get(10, 300)).toBe(PAL.bone[7]); // arrived at 7000: frame 0
    expect(renderTitleV2(7000 + 170)!.get(11, 300)).toBe(PAL.bone[7]); // one sixth of a second later: frame 1
    expect(renderTitleV2(7000 + 340)!.get(10, 300)).toBe(PAL.bone[7]); // and round again
  });
});

describe('v2 village', () => {
  it('reads the mask in the order of the procedural village, which holds every building of the sim', () => {
    expect(VILLAGE_ORDER_COMPLETE).toBe(true);
    expect(villageLayoutLegacy().buildings.map((b) => b.id)).toEqual([...VILLAGE_ORDER]);
  }, 30000);

  it('is the procedural village — art, hit areas and layout together — until its still AND a whole mask are there', () => {
    const legacy = villageLayout();
    expect(villageV2()).toBeUndefined();
    const { base, ids, def } = paintedStreet('smithy');
    scenes(def);
    provideV2Images([['scenes/village/base.png', base]]);
    expect(villageV2()).toBeUndefined(); // no mask yet
    provideV2Images([['scenes/village/ids.png', ids]]);
    // a mask without the smithy: nothing of the village is v2, and the debug hook says why
    expect(villageV2()).toBeUndefined();
    expect(villageLayout()).toEqual(legacy);
    expect(v2Status().problems.join()).toMatch(/scenes\/village\/ids\.png: the mask holds no "smithy"/);
    expect(same(renderVillage(300), renderVillageLegacy(300))).toBe(true);
  }, 30000);

  it('finds the eight buildings per pixel: hit areas, rects, polygons, doors, labels; front wins', () => {
    const legacyGate = villageLayoutLegacy().buildings.find((b) => b.id === 'gate')!;
    const { base, ids, def } = paintedStreet();
    scenes(def);
    provideV2Images([['scenes/village/base.png', base], ['scenes/village/ids.png', ids]]);
    const v = villageV2()!;
    expect(v.buildings.map((b) => b.id)).toEqual([...VILLAGE_ORDER]);
    const layout = villageLayout();
    expect(layout).toBe(villageLayout()); // stable while the art is
    expect(layout.buildings.map((b) => b.id).sort()).toEqual([...BUILDINGS].sort());
    const gate = layout.buildings.find((b) => b.id === 'gate')!;
    expect(gate.rect).toEqual({ x: 20, y: 180, w: 90, h: 120 });
    expect(gate.rect).not.toEqual(legacyGate.rect);
    expect(gate.name).toBe(legacyGate.name);
    expect(gate.door).toEqual({ x: 62, y: 299 }); // from the marks
    const market = layout.buildings.find((b) => b.id === 'market')!;
    expect(market.door).toEqual({ x: market.rect.x + 45, y: market.rect.y + market.rect.h - 1 }); // default: the foot
    expect(market.label.y).toBe(market.rect.y - 8);
    for (const b of layout.buildings) {
      expect(b.polygon.length).toBeGreaterThanOrEqual(4);
      expect(villageHit(b.rect.x + 2, b.rect.y + 2)).toBe(b.id);
    }
    expect(villageHit(5, 5)).toBeNull();
    expect(villageHit(-1, 400)).toBeNull();
    // the chapel stands behind the surgeon / apothecary: where they overlap, the front house wins the pixel
    const chapel = layout.buildings.find((b) => b.id === 'chapel')!;
    expect(chapel.rect.y).toBe(60);
    expect(villageHit(155, 200)).not.toBe('chapel');
    expect(villageHit(155, 100)).toBe('chapel');
    // the scene's adapter follows the art: its rects are the painting's now
    const art = gravenholdArt();
    expect(art.rects.gate).toEqual({ id: 'gate', x: 20, y: 180, w: 90, h: 120, labelX: gate.label.x, labelY: gate.label.y });
    expect(art.rects).toBe(art.rects);
    expect(art.hit(22, 182)).toBe('gate');
    setArtSet('legacy');
    expect(art.rects.gate.x).toBe(legacyGate.rect.x);
    expect(villageLayout().buildings.find((b) => b.id === 'gate')!.rect).toEqual(legacyGate.rect);
  }, 30000);

  it('draws the painting alive: deterministic in t, on the palette, the still untouched; hover rims the silhouette in gold', () => {
    const { base, ids, def } = paintedStreet();
    const before = base.clone();
    scenes(def);
    provideV2Images([['scenes/village/base.png', base], ['scenes/village/ids.png', ids]]);
    const v = villageV2()!;
    const a = v.render(1000).clone();
    expect(same(a, v.render(1000))).toBe(true);
    expect(same(a, v.render(4000).clone())).toBe(false);
    expect(onPalette(a)).toBe(true);
    expect(same(base, before)).toBe(true);
    const hover = v.render(1000, 'market').clone();
    const market = v.buildings.find((b) => b.id === 'market')!;
    let rim = 0;
    let outside = 0;
    for (let i = 0; i < a.data.length; i++) {
      if (a.data[i] === hover.data[i]) continue;
      const x = i % ROOM_W;
      const y = (i / ROOM_W) | 0;
      if (x < market.rect.x || x >= market.rect.x + market.rect.w || y < market.rect.y || y >= market.rect.y + market.rect.h) outside++;
      else if (hover.data[i] === PAL.gold[4]) rim++;
    }
    expect(outside).toBe(0);
    expect(rim).toBeGreaterThan(2 * (market.rect.w + market.rect.h) - 8);
    // its window burns a step brighter
    expect(hover.get(market.rect.x + 12, market.rect.y + 24)).toBe(PAL.gold[7]);
    // the adapter draws the same frame into the scene's buffer
    const target = new PixelBuffer(ROOM_W, ROOM_H);
    gravenholdArt().draw(target, 1000, 'market');
    expect(same(target, hover)).toBe(true);
    expect(same(renderVillage(1000, { hover: 'market' }), hover)).toBe(true);
  });
});

describe('v2 village: marks that are wrong', () => {
  it('a torch of [0, 0, 8, 1e20] (past the parser: a tool, a test) is drawn clipped and never hangs the frame', () => {
    const { base, ids, def } = paintedStreet();
    scenes({ ...def, marks: { ...def.marks, torch: [[0, 0, 8, 1e20]], forge: [[-1e9, 5, 2e9, 30]], smoke: [[3, 3, 1e12, 1e12]], puddles: [[-50, 300, 1e15, 1e15]], lamp: [[630, 350, 1e9, 1e9]] } });
    provideV2Images([['scenes/village/base.png', base], ['scenes/village/ids.png', ids]]);
    const v = villageV2()!;
    const t0 = Date.now();
    const a = v.render(1000).clone();
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(onPalette(a)).toBe(true);
  });
});

describe('v2 loading niche: pending only while it is really on its way', () => {
  it('a still never asked for, or given up, is the procedural niche; while loading the wall stays dark; then the painting', async () => {
    const niche = new PixelBuffer(240, 204).fillRect(0, 0, 240, 204, PAL.stone[3]!);
    scenes({ id: 'loading', images: { niche: 'scenes/loading/niche.png' }, marks: { wick: [[119, 139]] }, colors: {} });
    setV2Pack({ ...EMPTY_PACK, images: new Map([['scenes/loading/niche.png', 'u-niche']]) });
    let release!: (ok: boolean) => void;
    setV2Decoder((url) => new Promise((resolve, reject) => (release = (ok) => (ok ? resolve(niche) : reject(new Error(`${url} broke`))))));
    // booted under the legacy set and switched to v2 in a dungeon: nothing ever asked for the niche
    expect(loadingArtV2(240, 204)).toBeUndefined();
    // the switch asks for it (app/warm.ts artSetJob): while it is decoding the wall stays dark
    const done = loadV2Scenes(['loading']);
    await Promise.resolve();
    expect(loadingArtV2(240, 204)).toBe('pending');
    release(true);
    await done;
    expect(loadingArtV2(240, 204)).toMatchObject({ niche, wick: { x: 119, y: 139 } });
    // a still that failed is the procedural niche again, not a dark wall
    setV2Pack({ ...EMPTY_PACK, images: new Map([['scenes/loading/niche.png', 'u-niche']]) });
    const failing = loadV2Scenes(['loading']);
    await Promise.resolve();
    expect(loadingArtV2(240, 204)).toBe('pending');
    release(false);
    await failing;
    expect(loadingArtV2(240, 204)).toBeUndefined();
    setV2Decoder(null);
  });
});

describe('v2 desk, niche and interiors', () => {
  it('the level map gets the painted desk, the vellum only at the chart’s size, and its wicks', () => {
    expect(mapArtV2(624, 220)).toBeUndefined();
    const desk = new PixelBuffer(640, 360).fillRect(0, 0, 640, 360, PAL.rust[2]!);
    const vellum = new PixelBuffer(624, 220).fillRect(2, 2, 620, 216, PAL.bone[5]!);
    scenes({ id: 'map', images: { desk: 'scenes/map/desk.png', vellum: 'scenes/map/vellum.png' }, marks: { candle: [[259, 268], [273, 296], [5]] }, colors: {} });
    provideV2Images([['scenes/map/desk.png', desk]]);
    expect(mapArtV2(624, 220)).toMatchObject({ desk, candles: [[259, 268], [273, 296]] });
    expect(mapArtV2(624, 220)!.vellum).toBeUndefined();
    provideV2Images([['scenes/map/vellum.png', vellum]]);
    const art = mapArtV2(624, 220)!;
    expect(art.vellum).toBe(vellum);
    expect(mapArtV2(624, 220)).toBe(art); // the scene keys its chart on it
    expect(mapArtV2(600, 200)!.vellum).toBeUndefined(); // another chart size: the drawn parchment on the painted desk
    setArtSet('legacy');
    expect(mapArtV2(624, 220)).toBeUndefined();
  });

  it('the loading screen gets the painted niche with its wick, of the panel’s size only', () => {
    expect(loadingArtV2(240, 204)).toBeUndefined(); // (no decoder: never "pending" under Node)
    const niche = new PixelBuffer(240, 204).fillRect(0, 0, 240, 204, PAL.stone[4]!);
    scenes({ id: 'loading', images: { niche: 'scenes/loading/niche.png' }, marks: { wick: [[119, 139]] }, colors: {} });
    provideV2Images([['scenes/loading/niche.png', niche]]);
    expect(loadingArtV2(240, 204)).toEqual({ niche, wick: { x: 119, y: 139 } });
    expect(loadingArtV2(200, 204)).toBeUndefined();
    setArtSet('legacy');
    expect(loadingArtV2(240, 204)).toBeUndefined();
  });

  it('a shop is the painted room when the pack has it, the procedural one else — per building', () => {
    const room = new PixelBuffer(INTERIOR_W, INTERIOR_H).fillRect(0, 0, INTERIOR_W, INTERIOR_H, PAL.rust[2]!);
    room.fillRect(100, 80, 3, 4, PAL.gold[7]!);
    room.fillRect(20, 80, 30, 30, PAL.ember[1]!);
    const before = room.clone();
    scenes({ id: 'interiors', images: { smithy: 'scenes/interiors/smithy.png', market: 'scenes/interiors/market.png' }, marks: { 'lights.smithy': [[100, 80, 3, 4]], 'fire.smithy': [[20, 80, 30, 30]] }, colors: {} });
    provideV2Images([['scenes/interiors/smithy.png', room]]);
    expect(interiorV2('market', 0, INTERIOR_W, INTERIOR_H)).toBeUndefined();
    expect(same(renderInterior('market', 200), renderInteriorLegacy('market', 200))).toBe(true);
    const a = renderInterior('smithy', 200);
    expect(same(a, renderInteriorLegacy('smithy', 200))).toBe(false);
    expect(same(a, renderInterior('smithy', 200))).toBe(true);
    expect(onPalette(a)).toBe(true);
    expect(same(room, before)).toBe(true);
    let flicker = false;
    for (let t = 0; t < 6000 && !flicker; t += 140) flicker = renderInterior('smithy', t).get(101, 81) === PAL.gold[6];
    expect(flicker).toBe(true);
    setArtSet('legacy');
    expect(same(renderInterior('smithy', 200), renderInteriorLegacy('smithy', 200))).toBe(true);
  }, 30000);
});
