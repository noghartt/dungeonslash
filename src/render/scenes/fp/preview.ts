/**
 * A frame of the game without the game: the same staging the room and battle scenes do (place, the hero's light,
 * creatures on their ranks, the hands, the mind's hold), composed for a described situation instead of a running
 * session. DOM-free and deterministic: the catalog shows the game's own frames with it and tests pin them.
 * (No HUD: that is the Preact layer over the canvas.)
 */
import { seedRng } from '../../../core/rng';
import type { AfflictionId, DungeonId, OriginId, RoomType } from '../../../data/ids';
import { createCombat } from '../../../sim/combat';
import { newGame } from '../../../sim/run';
import type { Combatant, Hero } from '../../../sim/types';
import type { PixelBuffer } from '../../pixel/buffer';
import { slotSpot } from '../battle/layout';
import { enemyCentred, enemySprite, type EnemyPose } from './actors';
import { applyMind, mindOf, mindSway, sceneLook } from './common';
import { BATTLE_DECK_TOP, GAME_HORIZON, ROOM_HORIZON, type GameFrame } from './frame';
import { addHeroLight, drawHeroView, heroLookOf, heroView } from './hero';
import { placeFog, stagePlace, type PlaceSpec } from './place';
import { standActor } from './staging';

export interface GamePreview {
  dungeon: DungeonId;
  roomType: RoomType;
  origin: OriginId;
  /** light meter 0..100 */
  light: number;
  seed?: number;
  /** a fight: creature ids front to back (ranks 1..4); the hands take their fight stance */
  enemies?: readonly string[];
  /** pose per enemy (default idle) */
  poses?: readonly EnemyPose[];
  /** the hero's mind */
  stress?: number;
  affliction?: AfflictionId | null;
  deathsDoor?: boolean;
  /** the room's own state */
  opened?: boolean;
  used?: boolean;
}

const heroes = new Map<string, Hero>();
const fights = new Map<string, Foe[]>();

function heroOf(origin: OriginId, seed: number): Hero {
  const key = `${origin}|${seed}`;
  let h = heroes.get(key);
  if (!h) {
    h = newGame({ seed, origin, name: 'Preview' }).hero!;
    heroes.set(key, h);
  }
  return h;
}

/** What a preview needs of a creature on the fan. */
type Foe = Pick<Combatant, 'rank' | 'size' | 'parts' | 'statuses' | 'hp' | 'maxHp'> & { defId?: string; eyes?: Combatant['eyes']; form?: string };

/**
 * The combatants of a real sim fight for these creatures (their parts, sizes, forms), made once. Creatures the
 * sim has no definition for yet (the Drowned Abbey's are drawn before they are playable) stand unhurt on their
 * ranks.
 */
function fightOf(p: GamePreview, hero: Hero, seed: number): Foe[] {
  const ids = p.enemies ?? [];
  const key = `${p.origin}|${seed}|${p.dungeon}|${ids.join(',')}`;
  let f = fights.get(key);
  if (!f) {
    try {
      const state = newGame({ seed, origin: p.origin, name: 'Preview' });
      const encounter = { enemies: ids.map((id, i) => ({ id, rank: Math.min(4, i + 1), level: 1 })) };
      const combat = createCombat(hero, encounter as never, { light: p.light, dungeon: p.dungeon, depth: 1, roomType: p.roomType, ambush: 'none', canFlee: true, seed } as never, { rng: seedRng(seed), ids: state.ids });
      f = combat.combatants.filter((c) => c.kind !== 'hero');
    } catch {
      f = ids.map((id, i) => ({ defId: id, rank: Math.min(4, i + 1) as Combatant['rank'], size: 1 as const, parts: [], statuses: [], hp: 1, maxHp: 1 }));
    }
    fights.set(key, f);
  }
  return f;
}

/** Compose the game's frame for `p` at ambient time `tMs` into `frame.buf` (and return it). */
export function composeGamePreview(p: GamePreview, tMs: number, frame: GameFrame): PixelBuffer {
  const seed = (p.seed ?? 7) >>> 0;
  const fight = (p.enemies?.length ?? 0) > 0;
  const hero = heroOf(p.origin, seed);
  const place: PlaceSpec = { dungeon: p.dungeon, roomType: p.roomType, depth: 1, variant: 0, seed, lane: fight || p.roomType === 'combat' || p.roomType === 'elite' || p.roomType === 'boss', ...(p.opened !== undefined ? { opened: p.opened } : {}), ...(p.used !== undefined ? { used: p.used } : {}) };
  const look = heroLookOf(hero, { light: p.light });
  const st = stagePlace(place, p.light, tMs, { heroColor: look.ap.light.color });
  const horizon = fight ? GAME_HORIZON : ROOM_HORIZON;
  st.camera = { ...st.camera, horizon };
  const view = heroView(look, { tMs, light: p.light, horizon, ...(fight ? { deckTop: BATTLE_DECK_TOP } : {}) });
  addHeroLight(st, look, view);
  if (fight) {
    fightOf(p, hero, seed).forEach((c, i) => {
      const pose = p.poses?.[i] ?? 'idle';
      const spot = slotSpot({ side: 'enemy', rank: c.rank, size: c.size }, enemyCentred(c.defId, c.rank, c.form));
      const sprite = enemySprite(c.defId, { rank: c.rank, pose, tMs: pose === 'idle' ? tMs + i * 370 : 300, body: { parts: c.parts, ...(c.eyes ? { eyes: c.eyes } : {}), statuses: c.statuses, hp: c.hp, maxHp: c.maxHp }, ...(c.form ? { form: c.form } : {}) });
      standActor(st, sprite, spot.dist, spot.lane, { lying: pose === 'dead' });
    });
  }
  const buf = frame.render(st.scene(placeFog(place), sceneLook(p.light)));
  const mind = mindOf(hero, { stress: p.stress ?? 0, deathsDoor: p.deathsDoor ?? false, affliction: p.affliction ?? null, virtue: null, inCombat: fight, resting: p.roomType === 'rest' }, tMs);
  drawHeroView(buf, view, p.light, mindSway(mind, p.light, tMs));
  applyMind(buf, mind, p.light, tMs, { depth: frame.renderer.g.depth, horizon });
  return buf;
}
