/**
 * What the first-person scenes will ask for, generated ahead of time: the procedural art of a dungeon (textures,
 * the dressing of its halls, every creature at the four rank sizes in every pose, gibs, the hero's hands) is made
 * on first use and cached by its makers, and making it in the middle of a fight costs frames. These are the same
 * calls the scenes make, cut into small steps so a loading screen can run them a few milliseconds at a time.
 *
 * DOM-free: the list is plain functions; `src/app/loading.ts` schedules them.
 */
import { getDungeon } from '../../../data/dungeons';
import type { DungeonId, RoomType } from '../../../data/ids';
import type { Hero } from '../../../sim/types';
import { abbeyTextures } from '../../fp/env/abbey';
import { cathedralTex, ossuaryTex } from '../../fp/scenes/assets';
import { PRISTINE, enemyClip, enemyFace, enemyGib, enemySprite, type EnemyPose } from './actors';
import { BATTLE_DECK_TOP, ROOM_HORIZON, gameFrame } from './frame';
import { heroClip, heroLookOf, heroView, type HeroAction } from './hero';
import { v2HeroModelIds, v2ModelFiles } from './v2-hands';
import { placeFog, stagePlace, type PlaceSpec } from './place';
import { loadV2Images, v2Pending } from '../../v2/loader';
import { packFiles } from '../../v2/pack';
import { v2Active, v2Pack } from '../../v2/store';
import { v2ActorRankFiles } from '../../v2/cels';
import { onArtChange } from '../../v2/store';
import { pinV2Files, requestV2Files, setV2ResidentLevel } from '../../v2/resident';

export interface WarmStep {
  /** what the loading screen says while it runs */
  label: string;
  run(): void;
  /** asynchronous work of the step (the v2 pack's images are fetched and decoded): the runner waits for it */
  wait?(): Promise<unknown>;
  /**
   * 0 = needed for the first frame after the loading screen (the stones, a hall, the hands at rest, every
   * creature standing): the loading screen waits for these. Higher = made in the background afterwards, in this
   * order (what a fight shows first comes first); anything not made in time is made when first shown.
   */
  later: number;
}

/**
 * Poses made ahead of time, every cel of each at every rank, in the order a fight shows them. The rarer poses
 * (cast, block, dodge) and every wounded variant are made when first shown (a wound has too many combinations to
 * make ahead, and its first frame comes with a hit-stop anyway).
 */
const POSES: readonly EnemyPose[] = ['idle', 'hit', 'attack', 'dying', 'dead'];

const NAMES: Record<DungeonId, string> = { ossuary: 'the Ossuary', crimson_cathedral: 'the Crimson Cathedral', drowned_abbey: 'the Drowned Abbey' };

export function dungeonName(d: DungeonId): string {
  return NAMES[d];
}

/**
 * The effects kept decoded from the start of a level: what nearly every fight shows in its first blows (the
 * three weapon hits and the blood under them, a block, a parry, a dodge, a heal, a plain death, the edge of a
 * blow taken) and the air of the rooms (embers, smoke, a flame, dust, drips). Every other sheet is decoded the
 * first time it plays (resident.ts) and that once the procedural effect stands in.
 */
const COMMON_FX_ROLES: readonly string[] = ['slash', 'pierce', 'blunt', 'block', 'parry', 'dodge', 'heal', 'death', 'screen:hurt'];
const COMMON_FX_IDS: readonly string[] = ['blood_burst', 'ember_drift', 'smoke_puff', 'torch_flame', 'dust_motes', 'water_drip'];

export function v2CommonFxFiles(): string[] {
  const out: string[] = [];
  for (const def of v2Pack().fx.values()) {
    if (!COMMON_FX_IDS.includes(def.id) && !def.replaces.some((r) => COMMON_FX_ROLES.includes(r))) continue;
    for (const f of [def.file, def.emit]) if (f && v2Pack().images.has(f)) out.push(f);
  }
  return out;
}

/**
 * assets v2 (ADR 0036): what the pack's art of a level needs decoded BEFORE its first frame, as ONE asynchronous
 * step the loading screen waits for: the dungeon's textures, props and backdrop, the hands the hero shows at rest
 * and the common effects. The creatures are not here — decoded, a dungeon's roster at four ranks is 330–580 MiB:
 * they are staged room by room (`stageV2Encounter`) and asked for when drawn. Starting a level also lets go of
 * the last level's sheets (resident.ts). Empty under the legacy set, when all of it is decoded already, and
 * wherever images cannot be decoded (Node).
 */
let residentDungeon: string | undefined;
// (the legacy set let go of everything: the next v2 level starts afresh)
onArtChange(() => {
  if (!v2Active()) residentDungeon = undefined;
});

export function artWarmSteps(dungeon: DungeonId, _depth: number, hero?: Hero | null): WarmStep[] {
  if (!v2Active()) return [];
  const hands = hero ? v2ModelFiles(v2HeroModelIds(heroLookOf(hero).ap)) : [];
  const need = [...packFiles(v2Pack(), { dungeon, shared: false }), ...hands, ...v2CommonFxFiles()];
  // another dungeon: the last one's sheets go (the same dungeon again — another run, another depth — keeps them:
  // an eviction moves the art epoch and every cache of art would be made again)
  if (dungeon !== residentDungeon) setV2ResidentLevel(need);
  else pinV2Files(need);
  residentDungeon = dungeon;
  if (v2Pending(need) === 0) return [];
  return [{ label: `Unrolling the canvases of ${NAMES[dungeon]}`, later: 0, run: () => undefined, wait: () => loadV2Images(need) }];
}

/**
 * assets v2: the creatures of a room about to be entered or fought (its encounter, a mimic) — their sheets are
 * asked for now, so they are decoded while the room's prompt is read. Each creature's smallest rank first (a few
 * megabytes: the figure is v2 at once, drawn at any rank until its own arrives), then the rank it stands in.
 */
export function stageV2Encounter(enemies: readonly { id: string; rank?: number }[]): void {
  if (!v2Active()) return;
  const pack = v2Pack();
  const folders = (id: string): string[] => [...pack.actors.keys()].filter((a) => a === id || a.startsWith(`${id}_`));
  const smallest: string[] = [];
  const own: string[] = [];
  for (const e of enemies) {
    for (const a of folders(e.id)) {
      const ranks = pack.actors.get(a)!.ranks;
      const last = ([3, 2, 1, 0] as const).find((r) => ranks[r]);
      if (last !== undefined) smallest.push(...v2ActorRankFiles(a, last));
      const r = Math.max(0, Math.min(3, (e.rank ?? 1) - 1)) as 0 | 1 | 2 | 3;
      own.push(...v2ActorRankFiles(a, r));
    }
  }
  requestV2Files(smallest, { alone: true });
  requestV2Files(own);
}

/** The most cels of one clip the warm-up makes ahead (a clip is a few to a dozen cels; the pack's limit is 64). */
export const WARM_CELS = 64;

/**
 * The time at which cel `f` of a clip is on screen: its own frame time (a sheet at 6 fps changes cel every 167 ms,
 * the procedural billboards every 100 ms), rounded up so the time lies inside the cel.
 */
export function celTime(clip: { ms: number; frames: number }, f: number): number {
  return Math.ceil((f * clip.ms) / Math.max(1, clip.frames));
}

const pretty = (id: string): string => id.replace(/_/g, ' ');

/**
 * The creatures a level of a dungeon can field: its roster, its elites, the level's boss, what a room may hide, and
 * the hero's own summoned thrall.
 */
export function creaturesOf(dungeon: DungeonId, depth: number): string[] {
  const out = new Set<string>();
  try {
    const def = getDungeon(dungeon);
    for (const id of def.enemies) out.add(id);
    for (const id of def.elites) out.add(id);
    if (def.bosses.length > 0) out.add(def.bosses[(Math.max(1, Math.floor(depth)) - 1) % def.bosses.length]!);
  } catch {
    /* an unknown dungeon has nothing to warm */
  }
  out.add('mimic');
  // the skeleton the bone_thrall spell (a scroll any hero may read) raises at the hero's side
  out.add('summoned_bone_thrall');
  return [...out];
}

/** Every pose of one creature at the four rank sizes, its gibs and its face chips. */
export function creatureWarmSteps(id: string): WarmStep[] {
  const steps: WarmStep[] = [];
  const label = `Waking the ${pretty(id)}`;
  // standing at every rank, its first cel and its face: what the first frame of a fight needs
  for (const rank of [1, 2, 3, 4]) steps.push({ label, later: 0, run: () => void enemySprite(id, { rank, pose: 'idle', tMs: 0, body: PRISTINE }) });
  steps.push({
    label,
    later: 0,
    run: () => {
      enemyFace(id, 16);
      enemyFace(id, 24);
    },
  });
  POSES.forEach((pose, k) => {
    for (const rank of [1, 2, 3, 4]) {
      // The art of each rank has its own clip (assets v2: a rank may be the pack's sheet or the legacy billboard),
      // read NOW: these steps are planned after the pack's images are published (app/warm.ts), so the count is the
      // count of the art that will be shown. Never more than WARM_CELS, whatever a clip claims.
      const clip = enemyClip(id, pose, undefined, rank);
      const frames = Math.max(1, Math.min(WARM_CELS, clip.frames));
      // two cels per step: a rank-1 cel of a big creature costs several milliseconds
      for (let f0 = pose === 'idle' ? 1 : 0; f0 < frames; f0 += 2) {
        steps.push({
          label,
          later: 1 + k,
          run: () => {
            for (let f = f0; f < Math.min(frames, f0 + 2); f++) enemySprite(id, { rank, pose, tMs: celTime(clip, f), body: PRISTINE });
          },
        });
      }
    }
  });
  steps.push({
    label: `Sharpening the ${pretty(id)}`,
    later: 1 + POSES.length,
    run: () => {
      for (const part of ['head', 'armL']) for (let rot = 0; rot < 8; rot += 2) enemyGib(id, part, 1, rot);
    },
  });
  return steps;
}

const ROOMS: readonly RoomType[] = ['combat', 'treasure', 'shrine', 'rest', 'curio', 'trap', 'merchant', 'boss'];

/** The stones of a dungeon and the dressing of its halls, room type by room type. */
export function placeWarmSteps(dungeon: DungeonId, depth: number, seed: number): WarmStep[] {
  const stones: WarmStep = {
    label: `Raising the stones of ${NAMES[dungeon]}`,
    later: 0,
    run: () => {
      if (dungeon === 'crimson_cathedral') cathedralTex();
      else if (dungeon === 'drowned_abbey') abbeyTextures();
      else ossuaryTex();
    },
  };
  const halls = ROOMS.map((roomType, i): WarmStep => ({
    label: `Lighting the halls of ${NAMES[dungeon]}`,
    // one hall through the renderer now (it compiles the map and the light tables); the others while you walk
    later: i === 0 ? 0 : 2,
    run: () => {
      const spec: PlaceSpec = { dungeon, roomType, depth, variant: 0, seed: (seed + i * 7919) >>> 0, lane: roomType === 'combat' || roomType === 'boss' };
      const st = stagePlace(spec, 80, 0);
      if (i === 0) gameFrame().render(st.scene(placeFog(spec)));
    },
  }));
  return [stones, ...halls];
}

/** How many cels of the hands at rest the loading screen waits for (the rest of the 4 s loop follows behind it). */
const HANDS_NOW = 6;

/**
 * The hero's hands: the idle sway and the clips a fight opens with, in the frames the scenes ask for (the fight
 * stance above the deck, the larger carry of a room). One cel per step: a cel costs tens of milliseconds.
 */
export function heroWarmSteps(hero: Hero, where: 'room' | 'battle' = 'battle', light = 100): WarmStep[] {
  const look = heroLookOf(hero);
  const deck = where === 'battle' ? { deckTop: BATTLE_DECK_TOP } : {};
  const horizon = where === 'battle' ? undefined : ROOM_HORIZON;
  const steps: WarmStep[] = [];
  // a room only ever shows the hands at rest and flinching
  const actions: readonly HeroAction[] = where === 'room' ? [{ kind: 'idle' }, { kind: 'hit' }] : [{ kind: 'idle' }, { kind: 'attack', anim: 'swing_light' }, { kind: 'hit' }, { kind: 'defend' }, { kind: 'dodge' }, { kind: 'cast' }, { kind: 'use_item' }];
  const seen = new Set<string>();
  actions.forEach((action, k) => {
    const clip = heroClip(look, action);
    if (seen.has(clip.anim)) return;
    seen.add(clip.anim);
    // (never more than four seconds of any clip, whatever it claims to last)
    const ms = clip.loop ? 4000 : Math.min(4000, clip.ms);
    for (let t = 0; t < ms; t += 100) {
      steps.push({
        label: 'Steadying your hands',
        later: clip.loop ? (t < HANDS_NOW * 100 && where === 'room' ? 0 : where === 'room' ? 1 : 2) : 2 + k,
        run: () => {
          if (clip.loop) heroView(look, { tMs: t, light, ...deck, ...(horizon !== undefined ? { horizon } : {}) });
          else heroView(look, { tMs: 0, light, clip: { clip, tMs: t }, ...deck, ...(horizon !== undefined ? { horizon } : {}) });
        },
      });
    }
  });
  return steps;
}

/** Every step of entering a level of a dungeon: what must be there first, then the rest in the order a player meets it. */
export function dungeonWarmSteps(dungeon: DungeonId, depth: number, hero: Hero | null, seed = 1): WarmStep[] {
  const steps: WarmStep[] = [...placeWarmSteps(dungeon, depth, seed)];
  if (hero) steps.push(...heroWarmSteps(hero, 'room'), ...heroWarmSteps(hero, 'battle'));
  for (const id of creaturesOf(dungeon, depth)) steps.push(...creatureWarmSteps(id));
  return splitWarm(steps).all;
}

/** Split steps into what the loading screen waits for and what follows in the background, each in order. */
export function splitWarm(steps: readonly WarmStep[]): { now: WarmStep[]; later: WarmStep[]; all: WarmStep[] } {
  const now = steps.filter((s) => s.later === 0);
  const later = steps.filter((s) => s.later > 0).sort((a, b) => a.later - b.later);
  return { now, later, all: [...now, ...later] };
}
