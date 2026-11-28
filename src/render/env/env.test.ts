import { describe, expect, it } from 'vitest';
import { isOnPalette } from '../pixel/palette';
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
  levelMapHit,
  levelMapLayout,
  propsForRoom,
  renderInterior,
  renderLevelMap,
  renderProp,
  renderRoom,
  sampleLevelMap,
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
  const map = sampleLevelMap(3, 10);
  it('lays nodes inside the chart and hit-tests them', () => {
    const pos = levelMapLayout(map);
    for (const n of map.nodes) {
      const p = pos.get(n.id)!;
      expect(p.x).toBeGreaterThan(30);
      expect(p.x).toBeLessThan(610);
      expect(p.y).toBeGreaterThan(40);
      expect(p.y).toBeLessThan(290);
      expect(levelMapHit(map, p.x + 2, p.y - 1)).toBe(n.id);
    }
    expect(levelMapHit(map, 2, 2)).toBeNull();
  });
  it('renders on-palette in every state', () => {
    map.nodes[0]!.visited = true;
    const g = renderLevelMap(map, { position: map.nodes[0]!.id, reachable: map.nodes[0]!.next, hover: map.nodes[0]!.next[0], t: 400 });
    expect(offPalette(g.data)).toBe(0);
  });
});
