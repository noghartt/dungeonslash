// Prop registry: every standalone room prop by spec, the mapping from the sim's room state / data `art` keys to
// props, and the helper that places a prop on a backdrop frame (lit with the room, its own lights added).

import type { CurioId, DungeonId } from '../../../data/ids';
import type { RoomState } from '../../../sim/types';
import { findAnyEvent } from '../../../sim/dungeon/events';
import { stepTime } from '../../pixel/rig';
import { contactShadow } from '../draw';
import type { BackdropFrame } from '../room';
import type { StagePoint } from '../stage';
import { campfire, cart, peddler, ropeLadder, stall, type CampfireState } from './camp';
import { bookshelf, chest, coffinCurio, reliquary, sarcophagus, type ChestState, type ChestStyle } from './containers';
import { corpse, corpsePile, door, hooks, pilgrims, trap, type CorpseKind, type TrapKind, type TrapState } from './grim';
import type { PropSprite } from './kit';
import { boneAltar, eventAltar, font, lecternProp, mirror, organ, pillarProp, shrine, statue, windowProp, type ShrineKind, type ShrineState } from './sacred';

export type { PropSprite } from './kit';
export type { CampfireState, ChestState, ChestStyle, CorpseKind, ShrineKind, ShrineState, TrapKind, TrapState };

/** The 14 event illustration props (EventDef.art keys). */
export const EVENT_ART = ['statue', 'altar', 'font', 'cart', 'chest', 'corpse', 'mirror', 'door', 'pillar', 'organ', 'window', 'pilgrims', 'lectern', 'hooks'] as const;
export type EventArt = (typeof EVENT_ART)[number];

export type CurioState = 'untouched' | 'searched';

export type PropSpec =
  | { kind: 'chest'; state: ChestState; style?: ChestStyle }
  | { kind: 'sarcophagus'; state: 'closed' | 'open' }
  | { kind: 'curio'; curio: CurioId; state: CurioState }
  | { kind: 'shrine'; shrine: ShrineKind; state: ShrineState }
  | { kind: 'campfire'; state: CampfireState }
  | { kind: 'peddler' }
  | { kind: 'stall' }
  | { kind: 'trap'; trap: TrapKind; state: TrapState }
  | { kind: 'ladder'; height?: number }
  | { kind: 'corpse'; corpse: CorpseKind }
  | { kind: 'event'; art: EventArt };

/** Does this prop animate (flames, sway, breathing)? Static props are cached once. */
export function propAnimated(s: PropSpec): boolean {
  switch (s.kind) {
    case 'campfire':
      return s.state !== 'cold';
    case 'peddler':
    case 'stall':
    case 'ladder':
    case 'shrine':
      return true;
    case 'curio':
      return s.curio === 'altar' && s.state === 'untouched';
    case 'trap':
      return (s.trap === 'pendulum' && s.state === 'sprung') || s.trap === 'hooks';
    case 'corpse':
      return s.corpse === 'dying';
    case 'event':
      return ['altar', 'pilgrims', 'lectern', 'organ', 'mirror', 'door', 'hooks', 'corpse'].includes(s.art);
    default:
      return false;
  }
}

function build(s: PropSpec, t: number): PropSprite {
  switch (s.kind) {
    case 'chest':
      return chest(s.state, s.style);
    case 'sarcophagus':
      return sarcophagus(s.state);
    case 'curio':
      switch (s.curio) {
        case 'coffin':
          return coffinCurio(s.state);
        case 'altar':
          return boneAltar(s.state, t);
        case 'bookshelf':
          return bookshelf(s.state);
        case 'corpse_pile':
          return corpsePile(s.state);
        case 'reliquary':
        default:
          return reliquary(s.state);
      }
    case 'shrine':
      return shrine(s.shrine, s.state, t);
    case 'campfire':
      return campfire(s.state, t);
    case 'peddler':
      return peddler(t);
    case 'stall':
      return stall(t);
    case 'trap':
      return trap(s.trap, s.state, t);
    case 'ladder':
      return ropeLadder(s.height ?? 250, t);
    case 'corpse':
      return corpse(s.corpse, t);
    case 'event':
      switch (s.art) {
        case 'statue':
          return statue(t);
        case 'altar':
          return eventAltar(t);
        case 'font':
          return font(t);
        case 'cart':
          return cart(t);
        case 'chest':
          return chest('locked', 'iron');
        case 'corpse':
          return corpse('dying', t);
        case 'mirror':
          return mirror(t);
        case 'door':
          return door(t);
        case 'pillar':
          return pillarProp(t);
        case 'organ':
          return organ(t);
        case 'window':
          return windowProp(t);
        case 'pilgrims':
          return pilgrims(t);
        case 'lectern':
          return lecternProp(t);
        case 'hooks':
        default:
          return hooks('rack', t);
      }
  }
}

const cache = new Map<string, PropSprite>();
const CACHE_SIZE = 160;

/**
 * Render a prop (fully lit albedo, ink outline). Animated props step at 10 fps (frames cached), static ones are
 * built once. Draw it with `placeProp` so it is lit with the room and adds its own lights.
 */
export function renderProp(s: PropSpec, t = 0): PropSprite {
  const anim = propAnimated(s);
  const frame = anim ? Math.floor(stepTime(t, 10) / 100) % 48 : 0;
  const key = `${JSON.stringify(s)}|${frame}`;
  let hit = cache.get(key);
  if (hit) return hit;
  hit = build(s, anim ? frame * 100 : 0);
  cache.set(key, hit);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return hit;
}

/** Draw a prop on a backdrop frame standing at `at` (its anchor), with a contact shadow and its lights. */
export function placeProp(f: BackdropFrame, sprite: PropSprite, at: StagePoint, opts: { shadow?: boolean } = {}): void {
  if (opts.shadow !== false && sprite.hit.w < 200) contactShadow(f.g, Math.round(at.x), Math.round(at.y), Math.max(8, Math.round(sprite.hit.w * 0.45)), 3);
  f.put(sprite.buf, Math.round(at.x - sprite.ox), Math.round(at.y - sprite.oy), sprite.emissive, { actor: false });
  for (const l of sprite.lights) f.lights.push({ ...l, x: l.x + at.x, y: l.y + at.y });
}

/** A prop to draw and where, relative to the room's prop anchor. */
export interface PropPlacement {
  spec: PropSpec;
  dx: number;
  dy: number;
}

/**
 * The art key of a room: an explicit override, else the prompt's, else the canonical one of the room's event
 * definition (`detail.eventId`) — the prompt is cleared once the room is resolved, the event id stays.
 */
export function roomArtKey(room: Pick<RoomState, 'detail'> & { prompt?: { art?: string } | null }, art?: string): string | undefined {
  if (art) return art;
  if (room.prompt?.art) return room.prompt.art;
  const id = 'eventId' in room.detail ? room.detail.eventId : undefined;
  return id ? findAnyEvent(id)?.art : undefined;
}

/**
 * What stands in this room, from the sim's room state (and its `art` key, see `roomArtKey`):
 * treasure → chest / sarcophagus (opened, locked; a revealed mimic draws nothing — it is an actor), curio → its
 * vessel (searched), trap → its kind (sprung), shrine → bone / blood / idol by art key or biome (used action →
 * state), rest → campfire (rested → embers), merchant → stall + peddler, event → the art key's illustration,
 * exit → rope ladder. Combat rooms → none.
 */
export function propsForRoom(room: Pick<RoomState, 'type' | 'detail'> & { prompt?: { art?: string } | null }, dungeon: DungeonId, art?: string): PropPlacement[] {
  const key = roomArtKey(room, art);
  const d = room.detail;
  switch (d.type) {
    case 'treasure':
      if (d.mimic && d.mimicRevealed) return [];
      if (key === 'sarcophagus') return [{ spec: { kind: 'sarcophagus', state: d.opened ? 'open' : 'closed' }, dx: 0, dy: 0 }];
      return [{ spec: { kind: 'chest', state: d.opened ? 'open' : d.locked ? 'locked' : 'closed', style: dungeon === 'crimson_cathedral' ? 'tithe' : 'iron' }, dx: 0, dy: 0 }];
    case 'curio':
      return [{ spec: { kind: 'curio', curio: d.curio, state: d.searched ? 'searched' : 'untouched' }, dx: 0, dy: 0 }];
    case 'trap': {
      const kind = (key?.startsWith('trap_') ? key.slice(5) : 'spikes') as TrapKind;
      const valid: TrapKind[] = ['pendulum', 'darts', 'floor', 'spikes', 'hooks'];
      return [{ spec: { kind: 'trap', trap: valid.includes(kind) ? kind : 'spikes', state: d.sprung ? 'sprung' : 'unsprung' }, dx: 0, dy: 0 }];
    }
    case 'shrine': {
      const kind: ShrineKind = key === 'shrine_idol' ? 'idol' : key === 'shrine_blood' ? 'blood' : key === 'shrine_bone' ? 'bone' : dungeon === 'crimson_cathedral' ? 'blood' : 'bone';
      const state: ShrineState = d.used === 'pray' ? 'pray' : d.used === 'offer_blood' ? 'blood' : d.used === 'desecrate' ? 'desecrated' : 'idle';
      return [{ spec: { kind: 'shrine', shrine: kind, state }, dx: 0, dy: 0 }];
    }
    case 'rest':
      return [{ spec: { kind: 'campfire', state: d.rested ? 'embers' : 'lit' }, dx: 0, dy: 0 }];
    case 'merchant':
      return [
        { spec: { kind: 'stall' }, dx: 20, dy: -6 },
        { spec: { kind: 'peddler' }, dx: -78, dy: 4 },
      ];
    case 'event': {
      const a = normalizeEventArt(key);
      return a ? [{ spec: { kind: 'event', art: a }, dx: 0, dy: 0 }] : [];
    }
    case 'exit':
      return [{ spec: { kind: 'ladder' }, dx: 0, dy: 0 }];
    default:
      return [];
  }
}

/** Map a data `art` key (also legacy/sim-world aliases: `pilgrim`, `trap_*`, `shrine_*`) to an event prop. */
export function normalizeEventArt(art: string | undefined): EventArt | null {
  if (!art) return null;
  if ((EVENT_ART as readonly string[]).includes(art)) return art as EventArt;
  if (art === 'pilgrim') return 'pilgrims';
  if (art === 'coffin' || art === 'sarcophagus') return 'chest';
  return null;
}

/** Draw every prop of a room at its anchor on a frame. */
export function drawRoomProps(f: BackdropFrame, placements: readonly PropPlacement[], anchor: StagePoint): void {
  for (const pl of placements) placeProp(f, renderProp(pl.spec, f.t), { x: anchor.x + pl.dx, y: anchor.y + pl.dy });
}
