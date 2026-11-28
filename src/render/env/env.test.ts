import { describe, expect, it } from 'vitest';
import { PAL, isOnPalette } from '../pixel/palette';
import { PixelBuffer } from '../pixel/buffer';
import { HUD_SAFE as SF_HUD, OSSUARY_LAYOUT, SLOTS as SF_SLOTS } from '../pixel/styleframe/ossuary';
import { BUILDINGS, ROOM_TYPES, type RoomType } from '../../data/ids';
import type { RoomState } from '../../sim/types';
import {
  EVENT_ART,
  HUD_SAFE,
  INTERIOR_H,
  INTERIOR_W,
  SLOTS,
  STAGE,
  createBackdrop,
  layoutLevelMap,
  levelMapHit,
  levelMapView,
  renderLevelMap,
  sampleLevelMap,
  propsForRoom,
  renderInterior,
  renderProp,
  renderRoom,
  villageHit,
  villageLayout,
  type PropSpec,
} from './index';
import { gravenholdArt, renderVillage } from './village';
import type { VillageArtAdapter } from '../scenes/village/types';

const offPalette = (data: Uint32Array) => {
  let n = 0;
  for (const c of data) if (c >>> 24 && !isOnPalette(c)) n++;
  return n;
};

describe('staging', () => {
  it('matches the style frame', () => {
    expect(STAGE.horizon).toBe(OSSUARY_LAYOUT.horizon);
    expect(STAGE.wallY).toBe(OSSUARY_LAYOUT.wallY);
    expect(STAGE.floorY).toBe(OSSUARY_LAYOUT.stageY);
    expect(STAGE.ledgeY).toBe(OSSUARY_LAYOUT.ledgeY);
    expect(STAGE.k).toBe(OSSUARY_LAYOUT.k);
    expect(HUD_SAFE).toEqual(SF_HUD);
    expect(SLOTS).toEqual(SF_SLOTS);
  });
});

describe('room backdrops', () => {
  const types = ROOM_TYPES.filter((t) => t !== 'boss') as RoomType[];
  for (const dungeon of ['ossuary', 'crimson_cathedral'] as const) {
    it(`${dungeon}: every room type builds, stays deterministic and keeps the staging`, { timeout: 60000 }, () => {
      for (const roomType of [...types, 'boss' as const]) {
        const bd = createBackdrop({ dungeon, roomType, variant: 1, seed: 5 });
        const { anchors } = bd;
        expect(anchors.ranks.map((r) => r.x)).toEqual([...SLOTS.ranks]);
        expect(anchors.hero.y).toBe(STAGE.floorY);
        expect(anchors.prop.y).toBeGreaterThan(STAGE.wallY);
        expect(anchors.prop.y).toBeLessThanOrEqual(STAGE.floorY);
        // every room keeps a fire on each side of the stage
        const fires = bd.fixtures.filter((f) => f.kind === 'torch' || f.kind === 'brazier');
        expect(fires.some((f) => f.x < 260)).toBe(true);
        expect(fires.some((f) => f.x > 380)).toBe(true);
        // the albedo is opaque everywhere
        expect(bd.albedo.data.every((c) => c >>> 24 === 255)).toBe(true);
      }
    });
  }

  it('same spec, same pixels; different variants differ', { timeout: 30000 }, () => {
    const a = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 2, seed: 9 }).render(0, { light: 70 });
    const a2 = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 2, seed: 9 }).render(0, { light: 70 });
    expect(Buffer.from(a.data.buffer).equals(Buffer.from(a2.data.buffer))).toBe(true);
    const b = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 3, seed: 9 }).render(0, { light: 70 });
    let diff = 0;
    for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) diff++;
    expect(diff / a.data.length).toBeGreaterThan(0.3);
  });

  it('lit frames are 100 % on-palette at every light level', { timeout: 30000 }, () => {
    const bd = createBackdrop({ dungeon: 'crimson_cathedral', roomType: 'boss', boss: 'red_bride' });
    for (const light of [100, 40, 0]) expect(offPalette(bd.render(1234, { light }).data)).toBe(0);
  });

  it('depths past 6 share the depth-6 art; the default boss follows the real depth', () => {
    const a = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 1, seed: 4, depth: 6 });
    const b = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 1, seed: 4, depth: 9 });
    expect(b).toBe(a);
    expect(createBackdrop({ dungeon: 'ossuary', roomType: 'boss', depth: 7 }).spec.boss).toBe('bone_warden');
    expect(createBackdrop({ dungeon: 'ossuary', roomType: 'boss', depth: 6 }).spec.boss).toBe('choir_of_teeth');
  });

  it('room glow (torch flames, halos) stays behind the actors', () => {
    const bd = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 0, seed: 1 });
    const torch = bd.fixtures.find((f) => f.kind === 'torch')!;
    const actor = new PixelBuffer(30, 40).fillRect(0, 0, 30, 40, PAL.stone[3]!);
    const out = bd.render(0, { light: 100, compose: (f) => f.put(actor, torch.x - 15, torch.y - 20) });
    const flames = new Set([PAL.gold[5], PAL.gold[6], PAL.gold[7], PAL.gold[4], PAL.gold[2]]);
    for (let y = torch.y - 20; y < torch.y + 20; y++) for (let x = torch.x - 15; x < torch.x + 15; x++) expect(flames.has(out.get(x, y))).toBe(false);
  });

  it('the light meter gutters the fixtures', () => {
    const bd = createBackdrop({ dungeon: 'ossuary', roomType: 'combat', variant: 0, seed: 1 });
    const lit = bd.lights(100, 0);
    const dark = bd.lights(0, 0);
    expect(lit.length).toBeGreaterThan(dark.length);
    expect(dark.every((l) => l.radius < 100)).toBe(true);
  });
});

describe('props', () => {
  const specs: PropSpec[] = [
    ...(['closed', 'open', 'locked'] as const).map((state) => ({ kind: 'chest', state }) as PropSpec),
    { kind: 'sarcophagus', state: 'open' },
    ...(['coffin', 'altar', 'bookshelf', 'corpse_pile', 'reliquary'] as const).flatMap((curio) => (['untouched', 'searched'] as const).map((state) => ({ kind: 'curio', curio, state }) as PropSpec)),
    ...(['bone', 'blood', 'idol'] as const).flatMap((shrine) => (['idle', 'pray', 'blood', 'desecrated'] as const).map((state) => ({ kind: 'shrine', shrine, state }) as PropSpec)),
    { kind: 'campfire', state: 'lit' },
    { kind: 'peddler' },
    { kind: 'stall' },
    { kind: 'ladder' },
    ...(['pendulum', 'darts', 'floor', 'spikes', 'hooks'] as const).flatMap((trap) => (['unsprung', 'sprung'] as const).map((state) => ({ kind: 'trap', trap, state }) as PropSpec)),
    ...(['hunter', 'bones', 'cultist', 'dying'] as const).map((corpse) => ({ kind: 'corpse', corpse }) as PropSpec),
    ...EVENT_ART.map((art) => ({ kind: 'event', art }) as PropSpec),
  ];
  it('every prop renders: opaque-or-clear pixels, on-palette, anchored inside its canvas', () => {
    for (const s of specs) {
      const p = renderProp(s, 300);
      expect(p.buf.bounds(), JSON.stringify(s)).toBeDefined();
      expect(p.ox).toBeGreaterThanOrEqual(0);
      expect(p.ox).toBeLessThan(p.buf.w);
      expect(p.oy).toBeLessThan(p.buf.h);
      for (const c of p.buf.data) expect(c >>> 24 === 0 || c >>> 24 === 255).toBe(true);
      expect(offPalette(p.buf.data), JSON.stringify(s)).toBe(0);
    }
  });

  it('maps the sim room state to props', () => {
    const r = <T extends RoomState['detail']>(detail: T) => ({ type: detail.type, detail }) as Pick<RoomState, 'type' | 'detail'>;
    expect(propsForRoom(r({ type: 'treasure', eventId: 'e', locked: true, mimic: false, mimicRevealed: false, opened: false }), 'ossuary')[0]!.spec).toEqual({ kind: 'chest', state: 'locked', style: 'iron' });
    expect(propsForRoom(r({ type: 'treasure', eventId: 'e', locked: false, mimic: true, mimicRevealed: true, opened: false }), 'ossuary')).toEqual([]);
    expect(propsForRoom(r({ type: 'curio', eventId: 'e', curio: 'bookshelf', searched: true }), 'ossuary')[0]!.spec).toEqual({ kind: 'curio', curio: 'bookshelf', state: 'searched' });
    expect(propsForRoom(r({ type: 'trap', eventId: 'e', detected: true, sprung: true }), 'ossuary', 'trap_pendulum')[0]!.spec).toEqual({ kind: 'trap', trap: 'pendulum', state: 'sprung' });
    expect(propsForRoom(r({ type: 'shrine', eventId: 'e', used: 'desecrate' }), 'crimson_cathedral')[0]!.spec).toEqual({ kind: 'shrine', shrine: 'blood', state: 'desecrated' });
    expect(propsForRoom(r({ type: 'rest', eventId: 'e', rested: true }), 'ossuary')[0]!.spec).toEqual({ kind: 'campfire', state: 'embers' });
    expect(propsForRoom(r({ type: 'event', eventId: 'e' }), 'ossuary', 'mirror')[0]!.spec).toEqual({ kind: 'event', art: 'mirror' });
    expect(propsForRoom(r({ type: 'exit', eventId: 'e' }), 'ossuary')[0]!.spec.kind).toBe('ladder');
    expect(propsForRoom(r({ type: 'merchant', shop: {} as never }), 'ossuary').map((p) => p.spec.kind)).toEqual(['stall', 'peddler']);
  });

  it('keeps the canonical art once the prompt is cleared (resolved / looted rooms)', () => {
    const r = <T extends RoomState['detail']>(detail: T) => ({ type: detail.type, detail, prompt: null }) as Pick<RoomState, 'type' | 'detail'> & { prompt: null };
    expect(propsForRoom(r({ type: 'treasure', eventId: 'treasure_sarcophagus', locked: false, mimic: false, mimicRevealed: false, opened: true }), 'ossuary')[0]!.spec).toEqual({ kind: 'sarcophagus', state: 'open' });
    expect(propsForRoom(r({ type: 'trap', eventId: 'trap_pendulum', detected: false, sprung: true }), 'ossuary')[0]!.spec).toEqual({ kind: 'trap', trap: 'pendulum', state: 'sprung' });
    expect(propsForRoom(r({ type: 'shrine', eventId: 'shrine_hooded_idol', used: 'pray' }), 'crimson_cathedral')[0]!.spec).toEqual({ kind: 'shrine', shrine: 'idol', state: 'pray' });
    expect(propsForRoom(r({ type: 'event', eventId: 'weeping_statue' }), 'ossuary')[0]!.spec).toEqual({ kind: 'event', art: 'statue' });
    // an explicit art key still wins
    expect(propsForRoom(r({ type: 'event', eventId: 'weeping_statue' }), 'ossuary', 'mirror')[0]!.spec).toEqual({ kind: 'event', art: 'mirror' });
  });

  it('a room with its props renders on-palette', { timeout: 20000 }, () => {
    const out = renderRoom({ dungeon: 'ossuary', roomType: 'merchant', variant: 3, seed: 2 }, { type: 'merchant', detail: { type: 'merchant', shop: {} as never } }, 500, { light: 60 });
    expect(offPalette(out.data)).toBe(0);
  });
});

describe('village', () => {
  it('has eight clickable buildings, hit-testable at their doors and labels', { timeout: 20000 }, () => {
    const { buildings } = villageLayout();
    expect(buildings.map((b) => b.id).sort()).toEqual([...BUILDINGS].sort());
    for (const b of buildings) {
      expect(b.rect.w).toBeGreaterThan(20);
      expect(b.polygon.length).toBeGreaterThan(3);
      // a good part of its rect is clickable as itself (back-row buildings show their upper storeys)
      let own = 0;
      for (let y = b.rect.y; y < b.rect.y + b.rect.h; y++) for (let x = b.rect.x; x < b.rect.x + b.rect.w; x++) if (villageHit(x, y) === b.id) own++;
      expect(own, b.id).toBeGreaterThan(1500);
      expect(villageHit(b.label.x, b.label.y)).not.toBe(b.id);
    }
    expect(villageHit(5, 5)).toBeNull();
  });

  it('renders on-palette, hover changes only the hovered building', { timeout: 20000 }, () => {
    const a = renderVillage(800);
    const b = renderVillage(800, { hover: 'smithy' });
    expect(offPalette(a.data)).toBe(0);
    let other = 0;
    for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i] && villageHit(i % 640, Math.floor(i / 640)) !== 'smithy') other++;
    expect(other).toBe(0);
  });

  it('plugs into the village scene adapter', () => {
    const art: VillageArtAdapter = gravenholdArt();
    expect(Object.keys(art.rects).sort()).toEqual([...BUILDINGS].sort());
    const r = art.rects.smithy;
    expect(art.hit(r.x + Math.floor(r.w / 2), r.y + r.h - 20)).toBe('smithy');
  });

  it('interiors render for every building', { timeout: 20000 }, () => {
    for (const id of BUILDINGS) {
      const g = renderInterior(id, 100);
      expect([g.w, g.h]).toEqual([INTERIOR_W, INTERIOR_H]);
      expect(offPalette(g.data)).toBe(0);
    }
  });
});

describe('level map', () => {
  it('lays every node inside the chart, left to right, without overlaps, and hit-tests them', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const rows of [9, 10, 12]) {
        const map = sampleLevelMap(seed, rows);
        const { nodes, bounds } = layoutLevelMap(map);
        const list = map.nodes.map((n) => ({ n, p: nodes[n.id]! }));
        for (const { n, p } of list) {
          expect(p.x - p.r).toBeGreaterThanOrEqual(bounds.x);
          expect(p.x + p.r).toBeLessThanOrEqual(bounds.x + bounds.w);
          expect(p.y - p.r).toBeGreaterThanOrEqual(bounds.y);
          expect(p.y + p.r).toBeLessThanOrEqual(bounds.y + bounds.h);
          expect(levelMapHit(map, p.x + 2, p.y - 1)).toBe(n.id);
        }
        for (const a of list) for (const b of list) if (a !== b) expect(Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y)).toBeGreaterThan(a.p.r + b.p.r);
        // rows read left to right, the boss is the rightmost node
        const boss = nodes[map.bossId]!;
        expect(Math.max(...list.map((e) => e.p.x))).toBe(boss.x);
      }
    }
    expect(levelMapHit(sampleLevelMap(3), 2, 2)).toBeNull();
  });

  it('renders on-palette in every state and light', () => {
    const map = sampleLevelMap(3, 10);
    const first = map.nodes[0]!;
    first.visited = true;
    for (const light of [100, 40, 0]) {
      const g = renderLevelMap(map, { ...levelMapView(map, first.id, first.next, 400, [first.id]), hover: first.next[0], selected: first.next[1] ?? null, light, bossLabel: 'BOSS' });
      expect(offPalette(g.data)).toBe(0);
    }
  });
});
