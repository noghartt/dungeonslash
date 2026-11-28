// Gallery entries of the environments (group `env`).

import type { GalleryEntry } from '../pixel/gallery-types';
import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import { shade } from '../pixel/post';
import { HERO_EMISSIVE, HERO_SIZE, renderHero } from '../pixel/styleframe/hero';
import { SKELETON_EMISSIVE, SKELETON_SIZE, renderSkeleton } from '../pixel/styleframe/skeleton-soldier';
import type { RoomType } from '../../data/ids';
import { createBackdrop } from './backdrops';
import type { BackdropFrame, BackdropSpec } from './room';
import { contactShadow } from './draw';
import { poolDecal, splatDecal } from '../pixel/styleframe/gore';
import { ROOM_H, ROOM_W, SLOTS, STAGE } from './stage';
import { drawText, textWidth } from '../pixel/font';
import { PAL } from '../pixel/palette';
import { bayer4 } from '../pixel/dither';
import { EVENT_ART, drawRoomProps, propsForRoom, renderProp, type PropSpec } from './props';
import type { LevelMap, RoomState } from '../../sim/types';
import { levelMapView, renderLevelMap, sampleLevelMap, type LevelMapView } from './levelmap';
import { renderVillage, villageLayout } from './village';
import { INTERIOR_H, INTERIOR_W, renderInterior } from './interiors';
import { renderTitle } from './title';
import { BUILDINGS } from '../../data/ids';

const COMBAT: readonly RoomType[] = ['combat', 'elite', 'boss'];

/** Stand-in cast on the shared staging: the hunter at home, skeletons in the ranks (combat rooms). */
function cast(f: BackdropFrame, roomType: RoomType): void {
  const y = STAGE.floorY;
  const t = f.t;
  const [ox, oy] = SKELETON_SIZE.origin;
  if (COMBAT.includes(roomType)) {
    // the fight so far: a fresh pool under rank 1, a splat thrown back toward the hunter, ichor under rank 2
    f.g.blit(poolDecal(5, 64, 11, 'fresh'), SLOTS.ranks[0] - 34, y - 6);
    f.g.blit(splatDecal(31, 6, { dir: Math.PI * 0.95 }), SLOTS.heroStrike - 20, y - 4);
    f.g.blit(poolDecal(6, 70, 12, 'undead'), SLOTS.ranks[1] - 40, y - 7);
    const ranks = roomType === 'boss' ? [] : SLOTS.ranks;
    for (const x of ranks) contactShadow(f.g, x, y, 17);
    ranks.forEach((x, i) => f.put(i === 3 ? shade(renderSkeleton('idle', t + 900), -1) : renderSkeleton('idle', t + i * 300), x - ox, y - oy, SKELETON_EMISSIVE));
  }
  const hx = SLOTS.heroHome;
  contactShadow(f.g, hx + 2, y, 22);
  f.put(renderHero('idle', t), hx - HERO_SIZE.origin[0], y - HERO_SIZE.origin[1], HERO_EMISSIVE);
  f.addHeroLight(hx + 14, y - 40);
}

function roomEntry(id: string, spec: BackdropSpec, label: string, light = 100): GalleryEntry {
  return {
    id,
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label,
    draw(ctx, t) {
      const bd = createBackdrop(spec);
      putBuffer(ctx, bd.render(t, { light, compose: (f) => cast(f, spec.roomType) }));
    },
  };
}

/** Three frames stacked: light 100 / 40 / 0. */
function lightsEntry(id: string, spec: BackdropSpec, label: string): GalleryEntry {
  return {
    id,
    group: 'env',
    w: ROOM_W,
    h: ROOM_H * 3,
    scale: 1,
    animated: false,
    label,
    draw(ctx, t) {
      const bd = createBackdrop(spec);
      const out = new PixelBuffer(ROOM_W, ROOM_H * 3);
      [100, 40, 0].forEach((light, i) => out.blit(bd.render(t, { light, compose: (f) => cast(f, spec.roomType) }), 0, i * ROOM_H));
      putBuffer(ctx, out);
    },
  };
}

/** A sheet of props (albedo, ink-outlined) standing on a floor line, labelled. */
function propSheet(id: string, label: string, items: { spec: PropSpec; label: string }[], cols: number, cellW: number, cellH: number): GalleryEntry {
  const rows = Math.ceil(items.length / cols);
  const w = cols * cellW;
  const h = rows * cellH;
  return {
    id,
    group: 'env',
    w,
    h,
    scale: 2,
    animated: true,
    label,
    draw(ctx, t) {
      const g = new PixelBuffer(w, h);
      g.fillRect(0, 0, w, h, (x, y) => ((y % cellH) > cellH - 22 ? (bayer4(x, y) < 0.5 ? PAL.stone[3]! : PAL.stone[2]!) : PAL.stone[1]!));
      items.forEach((it, i) => {
        const cx = (i % cols) * cellW + Math.floor(cellW / 2);
        const base = Math.floor(i / cols) * cellH + cellH - 16;
        const sp = renderProp(it.spec, t);
        g.blit(sp.buf, cx - sp.ox, base - sp.oy);
        drawText(g, it.label, cx - Math.floor(textWidth(it.label) / 2), base + 6, PAL.bone[5]!);
      });
      putBuffer(ctx, g);
    },
  };
}

/** A room with its prop(s) at the anchor, lit, the hunter at home. */
function propRoomEntry(id: string, spec: BackdropSpec, room: Pick<RoomState, 'type' | 'detail'>, art: string | undefined, label: string, light = 100): GalleryEntry {
  return {
    id,
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label,
    draw(ctx, t) {
      const bd = createBackdrop(spec);
      putBuffer(
        ctx,
        bd.render(t, {
          light,
          compose: (f) => {
            drawRoomProps(f, propsForRoom(room, spec.dungeon, art), bd.anchors.prop);
            cast(f, spec.roomType);
          },
        }),
      );
    },
  };
}

const CURIOS = ['coffin', 'altar', 'bookshelf', 'corpse_pile', 'reliquary'] as const;

type Detail = RoomState['detail'];
const NO_ENC = undefined as unknown as Extract<Detail, { type: 'combat' }>['encounter'];

/** Every room type of a biome: 4 combat architectures, elite, treasure, 5 curios, trap, shrine, rest, merchant, event, exit, 3 bosses. */
function biomeRooms(dungeon: 'ossuary' | 'crimson_cathedral'): GalleryEntry[] {
  const b = dungeon === 'ossuary' ? 'ossuary' : 'cathedral';
  const room = (type: RoomState['type'], detail: Detail) => ({ type, detail });
  const out: GalleryEntry[] = [];
  const names = dungeon === 'ossuary' ? ['rose hall', 'columbarium', 'charnel vault', 'collapsed crypt'] : ['nave', 'side chapel', 'choir', 'baptistery'];
  for (let v = 0; v < 4; v++) out.push(roomEntry(`${b}_combat_v${v}`, { dungeon, roomType: 'combat', variant: v, seed: v + 1 }, `${b} combat, variant ${v}: ${names[v]}`));
  out.push(roomEntry(`${b}_elite`, { dungeon, roomType: 'elite', variant: 0, seed: 7 }, `${b} elite: gate, braziers`));
  out.push(propRoomEntry(`${b}_treasure`, { dungeon, roomType: 'treasure', variant: 1, seed: 8 }, room('treasure', { type: 'treasure', eventId: 'x', locked: true, mimic: false, mimicRevealed: false, opened: false }), undefined, `${b} treasure: locked chest`));
  CURIOS.forEach((c, i) =>
    out.push(propRoomEntry(`${b}_curio_${c}`, { dungeon, roomType: 'curio', variant: i, seed: 20 + i, curio: c }, room('curio', { type: 'curio', eventId: 'x', curio: c, searched: i % 2 === 1 }), undefined, `${b} curio: ${c}${i % 2 ? ' (searched)' : ''}`)),
  );
  out.push(propRoomEntry(`${b}_trap`, { dungeon, roomType: 'trap', variant: 2, seed: 9 }, room('trap', { type: 'trap', eventId: 'x', detected: true, sprung: false }), dungeon === 'ossuary' ? 'trap_spikes' : 'trap_pendulum', `${b} trap`));
  out.push(propRoomEntry(`${b}_shrine`, { dungeon, roomType: 'shrine', variant: 0, seed: 10 }, room('shrine', { type: 'shrine', eventId: 'x', used: null }), dungeon === 'ossuary' ? 'shrine_bone' : 'shrine_blood', `${b} shrine`));
  out.push(propRoomEntry(`${b}_rest`, { dungeon, roomType: 'rest', variant: 1, seed: 11 }, room('rest', { type: 'rest', eventId: 'x', rested: false }), undefined, `${b} rest: campfire`));
  out.push(propRoomEntry(`${b}_merchant`, { dungeon, roomType: 'merchant', variant: 3, seed: 12 }, room('merchant', { type: 'merchant', shop: undefined as never }), undefined, `${b} merchant: peddler and stall`));
  out.push(propRoomEntry(`${b}_event`, { dungeon, roomType: 'event', variant: 2, seed: 13 }, room('event', { type: 'event', eventId: 'x' }), dungeon === 'ossuary' ? 'statue' : 'font', `${b} event`));
  out.push(propRoomEntry(`${b}_exit`, { dungeon, roomType: 'exit', variant: 0, seed: 14 }, room('exit', { type: 'exit', eventId: 'x' }), undefined, `${b} exit: rope ladder`));
  const bosses = dungeon === 'ossuary' ? (['bone_warden', 'rat_mother', 'choir_of_teeth'] as const) : (['vicar_sanguis', 'bleeding_saint', 'red_bride'] as const);
  for (const boss of bosses) out.push(roomEntry(`${b}_boss_${boss}`, { dungeon, roomType: 'boss', boss }, `${b} boss arena: ${boss}`));
  void NO_ENC;
  return out;
}

/** A sample run partway through a level: a path walked, the current room, the open moves. */
function midRun(seed: number, dungeon: LevelMap['dungeon'], depth: number, steps: number, light: number): { map: LevelMap; view: LevelMapView } {
  const map = sampleLevelMap(seed, 11, dungeon, depth);
  const byId = new Map(map.nodes.map((n) => [n.id, n] as const));
  let cur = map.nodes.find((n) => n.row === 0)!;
  cur.visited = true;
  const trail = [cur.id];
  for (let i = 0; i < steps; i++) {
    const nx = byId.get(cur.next[(i * 7 + seed) % cur.next.length]!)!;
    nx.visited = true;
    cur = nx;
    trail.push(cur.id);
  }
  for (const n of map.nodes) n.revealed = n.row <= cur.row + 2 || n.visited;
  const view = levelMapView(map, cur.id, cur.next, 0, trail);
  return { map, view: { ...view, hover: cur.next[0] ?? null, light, bossLabel: dungeon === 'ossuary' ? 'THE RAT MOTHER' : 'THE RED BRIDE' } };
}

function mapEntry(id: string, label: string, make: () => { map: LevelMap; view: LevelMapView }): GalleryEntry {
  let made: { map: LevelMap; view: LevelMapView } | undefined;
  return {
    id,
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label,
    draw(ctx, t) {
      made ??= make();
      putBuffer(ctx, renderLevelMap(made.map, { ...made.view, t }));
    },
  };
}

export const galleryEntries: GalleryEntry[] = [
  mapEntry('map_start', 'level map at the entrance: row 0 open (gold), fog over the unseen columns, the boss at the right edge', () => {
    const map = sampleLevelMap(7, 11, 'ossuary', 1);
    const first = map.nodes.filter((n) => n.row === 0).map((n) => n.id);
    return { map, view: { ...levelMapView(map, null, first), light: 100, bossLabel: 'THE BONE WARDEN' } };
  }),
  mapEntry('map_midrun', 'mid-run: the trail in blood ink, the current room pinned, open moves dashed gold (one hovered), light 60', () => midRun(7, 'ossuary', 2, 4, 60)),
  mapEntry('map_cathedral_deep', 'cathedral, depth 3, near the boss, light 15 (the desk darkens)', () => midRun(12, 'crimson_cathedral', 3, 8, 15)),
  {
    id: 'title',
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label: 'title backdrop: the cathedral under the blood moon, the hunter on the rock (logo area upper left)',
    draw: (ctx, t) => putBuffer(ctx, renderTitle(t)),
  },
  {
    id: 'interiors',
    group: 'env',
    w: INTERIOR_W * 2,
    h: INTERIOR_H * 4,
    scale: 2,
    animated: true,
    label: 'shop interiors (320x180 each): vault, market, smithy, apothecary / scriptorium, chapel, surgeon, gate',
    draw(ctx, t) {
      const g = new PixelBuffer(INTERIOR_W * 2, INTERIOR_H * 4);
      BUILDINGS.forEach((id, i) => {
        g.blit(renderInterior(id, t), (i % 2) * INTERIOR_W, Math.floor(i / 2) * INTERIOR_H);
        drawText(g, id.toUpperCase(), (i % 2) * INTERIOR_W + 4, Math.floor(i / 2) * INTERIOR_H + 4, PAL.bone[6]!);
      });
      putBuffer(ctx, g);
    },
  },
  {
    id: 'village',
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 2,
    animated: true,
    label: 'Gravenhold under the blood moon: 8 clickable buildings, smoke, crows, fog',
    draw: (ctx, t) => putBuffer(ctx, renderVillage(t)),
  },
  {
    id: 'village_hover_market',
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 1,
    animated: true,
    label: 'hover state: the Pale Market rimmed in gold',
    draw: (ctx, t) => putBuffer(ctx, renderVillage(t, { hover: 'market' })),
  },
  {
    id: 'village_hitmap',
    group: 'env',
    w: ROOM_W,
    h: ROOM_H,
    scale: 1,
    label: 'hit areas: each building rimmed in gold (silhouette polygons drawn in teal)',
    draw(ctx, t) {
      const g = renderVillage(t, {});
      for (const b of villageLayout().buildings) {
        g.polyline(b.polygon, PAL.teal[6]!, true);
        drawText(g, b.name.toUpperCase(), b.label.x - Math.floor(textWidth(b.name.toUpperCase()) / 2), b.label.y, PAL.bone[7]!);
      }
      putBuffer(ctx, g);
    },
  },
  propSheet(
    'props_chests',
    'chests: iron and tithe, closed / open / locked; sarcophagus closed / open',
    [
      ...(['closed', 'open', 'locked'] as const).map((st) => ({ spec: { kind: 'chest', state: st, style: 'iron' } as PropSpec, label: `IRON ${st.toUpperCase()}` })),
      ...(['closed', 'open', 'locked'] as const).map((st) => ({ spec: { kind: 'chest', state: st, style: 'tithe' } as PropSpec, label: `TITHE ${st.toUpperCase()}` })),
      { spec: { kind: 'sarcophagus', state: 'closed' }, label: 'SARCOPHAGUS' },
      { spec: { kind: 'sarcophagus', state: 'open' }, label: 'SARCOPHAGUS OPEN' },
    ],
    4,
    150,
    110,
  ),
  propSheet(
    'props_curios',
    'the five curios, untouched / searched',
    CURIOS.flatMap((c) => (['untouched', 'searched'] as const).map((st) => ({ spec: { kind: 'curio', curio: c, state: st } as PropSpec, label: `${c.toUpperCase()} ${st === 'searched' ? 'SEARCHED' : ''}` }))),
    5,
    128,
    140,
  ),
  propSheet(
    'props_shrines',
    'shrines: bone saint / red font / hooded idol x idle, pray, blood, desecrated',
    (['bone', 'blood', 'idol'] as const).flatMap((k) => (['idle', 'pray', 'blood', 'desecrated'] as const).map((st) => ({ spec: { kind: 'shrine', shrine: k, state: st } as PropSpec, label: `${k.toUpperCase()} ${st.toUpperCase()}` }))),
    4,
    120,
    150,
  ),
  propSheet(
    'props_camp',
    'campfire lit / embers / cold, peddler, stall, rope ladder',
    [
      { spec: { kind: 'campfire', state: 'lit' }, label: 'CAMPFIRE' },
      { spec: { kind: 'campfire', state: 'embers' }, label: 'EMBERS' },
      { spec: { kind: 'campfire', state: 'cold' }, label: 'COLD' },
      { spec: { kind: 'peddler' }, label: 'PEDDLER' },
      { spec: { kind: 'stall' }, label: 'STALL' },
      { spec: { kind: 'ladder', height: 150 }, label: 'LADDER' },
    ],
    6,
    180,
    190,
  ),
  propSheet(
    'props_traps',
    'traps x unsprung / sprung',
    (['pendulum', 'darts', 'floor', 'spikes', 'hooks'] as const).flatMap((k) => (['unsprung', 'sprung'] as const).map((st) => ({ spec: { kind: 'trap', trap: k, state: st } as PropSpec, label: `${k.toUpperCase()} ${st.toUpperCase()}` }))),
    5,
    170,
    290,
  ),
  propSheet(
    'props_corpses',
    'corpses',
    (['hunter', 'bones', 'cultist', 'dying'] as const).map((c) => ({ spec: { kind: 'corpse', corpse: c } as PropSpec, label: c.toUpperCase() })),
    4,
    130,
    90,
  ),
  propSheet(
    'props_events',
    'the 14 event illustration props',
    EVENT_ART.map((a) => ({ spec: { kind: 'event', art: a } as PropSpec, label: a.toUpperCase() })),
    7,
    130,
    160,
  ),
  ...biomeRooms('ossuary'),
  ...biomeRooms('crimson_cathedral'),
  lightsEntry('ossuary_combat_v0_lights', { dungeon: 'ossuary', roomType: 'combat', variant: 0, seed: 1 }, 'ossuary rose hall: light 100 / 40 / 0'),
  lightsEntry('ossuary_combat_v1_lights', { dungeon: 'ossuary', roomType: 'combat', variant: 1, seed: 2 }, 'ossuary columbarium: light 100 / 40 / 0'),
  lightsEntry('cathedral_combat_v0_lights', { dungeon: 'crimson_cathedral', roomType: 'combat', variant: 0, seed: 1 }, 'cathedral nave: light 100 / 40 / 0'),
  lightsEntry('cathedral_boss_vicar_sanguis_lights', { dungeon: 'crimson_cathedral', roomType: 'boss', boss: 'vicar_sanguis' }, 'vicar sanguis arena: light 100 / 40 / 0'),
];
