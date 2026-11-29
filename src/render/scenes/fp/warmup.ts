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
import { cathedralTex, ossuaryTex } from '../../fp/scenes/assets';
import { enemyFace, enemyGib, enemySprite, type EnemyPose } from './actors';
import { gameFrame } from './frame';
import { heroFrames, heroLookOf, type HeroAnim, heroClip } from './hero';
import { placeFog, stagePlace, type PlaceSpec } from './place';

export interface WarmStep {
  /** what the loading screen says while it runs */
  label: string;
  run(): void;
}

const POSES: readonly EnemyPose[] = ['idle', 'hit', 'attack', 'cast', 'block', 'dodge', 'dying', 'dead'];
/** frames of a pose worth having ready (10 fps cels) */
const FRAMES: Record<EnemyPose, readonly number[]> = {
  idle: [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100],
  hit: [0, 100, 200, 300],
  attack: [0, 200, 400, 600],
  cast: [0, 300, 600],
  block: [0, 200],
  dodge: [0, 200],
  dying: [0, 300, 600],
  dead: [0],
};

const NAMES: Record<DungeonId, string> = { ossuary: 'the Ossuary', crimson_cathedral: 'the Crimson Cathedral', drowned_abbey: 'the Drowned Abbey' };

export function dungeonName(d: DungeonId): string {
  return NAMES[d];
}

const pretty = (id: string): string => id.replace(/_/g, ' ');

/** The creatures a level of a dungeon can field: its roster, its elites, the level's boss, and what a room may hide. */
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
  return [...out];
}

/** Every pose of one creature at the four rank sizes, its gibs and its face chips. */
export function creatureWarmSteps(id: string): WarmStep[] {
  const steps: WarmStep[] = [];
  for (const rank of [1, 2, 3, 4]) {
    for (const pose of POSES) {
      steps.push({
        label: `Waking the ${pretty(id)}`,
        run: () => {
          for (const tMs of FRAMES[pose]) enemySprite(id, { rank, pose, tMs, seed: 0 });
        },
      });
    }
    steps.push({
      label: `Sharpening the ${pretty(id)}`,
      run: () => {
        for (const role of ['head', 'arm'] as const) for (let rot = 0; rot < 8; rot++) enemyGib(id, { role }, rank, rot);
      },
    });
  }
  // a boss has a second form
  steps.push({
    label: `Waking the ${pretty(id)}`,
    run: () => {
      for (const rank of [1, 2]) enemySprite(id, { rank, pose: 'idle', tMs: 0, body: { parts: [], hpFrac: 1, form: 1 }, seed: 0 });
      enemyFace(id, 16);
      enemyFace(id, 24);
    },
  });
  return steps;
}

const ROOMS: readonly RoomType[] = ['combat', 'treasure', 'shrine', 'rest', 'curio', 'trap', 'merchant', 'boss'];

/** The stones of a dungeon and the dressing of its halls, room type by room type. */
export function placeWarmSteps(dungeon: DungeonId, depth: number, seed: number): WarmStep[] {
  const stones: WarmStep = {
    label: `Raising the stones of ${NAMES[dungeon]}`,
    run: () => {
      if (dungeon === 'crimson_cathedral') cathedralTex();
      else ossuaryTex();
    },
  };
  const halls = ROOMS.map((roomType, i) => ({
    label: `Lighting the halls of ${NAMES[dungeon]}`,
    run: () => {
      const spec: PlaceSpec = { dungeon, roomType, depth, variant: 0, seed: (seed + i * 7919) >>> 0 };
      // staging makes the dressing at its distances; one frame through the renderer compiles the map and its tables
      const st = stagePlace(spec, 80, 0);
      if (i === 0) gameFrame().render(st.scene(placeFog(spec)));
    },
  }));
  return [stones, ...halls];
}

const HERO_ANIMS: readonly HeroAnim[] = ['attack', 'shoot', 'cast', 'use_item', 'guard'];

/** The hero's hands: the idle sway and every clip of what they hold. */
export function heroWarmSteps(hero: Hero): WarmStep[] {
  const look = heroLookOf(hero);
  const steps: WarmStep[] = [
    {
      label: 'Steadying your hands',
      run: () => {
        for (let t = 0; t < 2400; t += 100) heroFrames(look, { tMs: t, light: 80 });
      },
    },
  ];
  for (const anim of HERO_ANIMS) {
    steps.push({
      label: 'Steadying your hands',
      run: () => {
        const clip = heroClip(look, anim);
        for (let t = 0; t < clip.ms; t += 100) heroFrames(look, { tMs: 0, light: 80, clip: { clip, tMs: t } });
      },
    });
  }
  return steps;
}

/** Every step of entering a level of a dungeon, in the order a player would meet the art. */
export function dungeonWarmSteps(dungeon: DungeonId, depth: number, hero: Hero | null, seed = 1): WarmStep[] {
  const steps: WarmStep[] = [...placeWarmSteps(dungeon, depth, seed)];
  if (hero) steps.push(...heroWarmSteps(hero));
  for (const id of creaturesOf(dungeon, depth)) steps.push(...creatureWarmSteps(id));
  return steps;
}
