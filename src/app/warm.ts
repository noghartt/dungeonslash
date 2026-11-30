/**
 * What gets warmed when (the loading screen's jobs): at boot the tables and pictures every session needs, and on
 * entering a dungeon (or resuming a save inside one) its stones, its halls, the hero's hands and every creature
 * the level can field. The steps themselves belong to the scenes (src/render/scenes/fp/warmup.ts); this module
 * only remembers what has been done so nothing is made twice in a session.
 */
import type { DungeonId } from '../data/ids';
import { renderTitle } from '../render/env';
import { relightIndexTable } from '../render/fp/core';
import { paletteIndexLut, relightTable } from '../render/pixel/relight';
import { gameFrame } from '../render/scenes/fp/frame';
import { artWarmSteps, creatureWarmSteps, stageV2Encounter, creaturesOf, dungeonName, heroWarmSteps, placeWarmSteps, splitWarm, type WarmStep } from '../render/scenes/fp/warmup';
import { loadV2Scenes, prefetchV2Scenes, v2ScenesPending } from '../render/v2/scenes';
import { artSet, setArtSet } from '../render/v2/store';
import type { ArtSet } from '../render/v2/types';
import type { GameState } from '../sim/types';
import type { LoadingJob, LoadingStep } from './loading';

const places = new Set<string>();
const creatures = new Set<string>();
const hands = new Set<string>();
let booted = false;

/** The steps every session needs before its first frame. */
export function bootJob(): LoadingJob | null {
  if (booted) return null;
  booted = true;
  const steps: LoadingStep[] = [
    {
      label: 'Grinding the pigments',
      run: () => {
        relightTable();
        paletteIndexLut();
      },
      // assets v2 (ADR 0036): the painted screens the boot shows come with it — first the loading screen's own
      // niche, then the title. The other paintings (village, map desk, shops) are NOT decoded here: each is
      // fetched when its screen is entered, and in the meantime one at a time while the page is idle
      // (`prefetchV2Scenes`), so the title never holds every still of the game at once. Nothing is fetched under
      // the legacy set or without a decoder.
      wait: () => loadV2Scenes(['loading']),
    },
    {
      label: 'Grinding the pigments',
      run: () => void relightIndexTable(),
      wait: () =>
        loadV2Scenes(['title']).then((n) => {
          prefetchV2Scenes();
          return n;
        }),
    },
    { label: 'Raising the moon over Gravenhold', run: () => void renderTitle(0) },
    { label: 'Opening your eyes', run: () => void gameFrame() },
  ];
  return { title: 'DungeonSlash', steps, seed: 3, minMs: 300 };
}

/**
 * The job for the dungeon level the state is in: null when there is no run or everything it needs was already
 * made this session. Calling it marks its steps as taken (ask once, run what you get). `steps` is what the first
 * frames need (about a second: tools and tests wait on the screen behind it with short timeouts); `background`
 * is everything else, made afterwards a few milliseconds per frame.
 *
 * assets v2 (ADR 0036): when the pack still has images to decode for the level, the job is that ONE asynchronous
 * step, and the warm-up itself is its `next` — planned only once the images are published, because which art a
 * creature is drawn with, and how many cels its clips have, is not known before.
 */
export function dungeonJob(state: GameState): LoadingJob | null {
  const run = state.run;
  if (!run) return null;
  const art = artWarmSteps(run.dungeon, run.depth, state.hero ?? null);
  if (art.length > 0) levelArt++;
  // assets v2: the level map's painted desk is the first screen of a level — it comes behind this loading screen
  // when the idle prefetch has not brought it yet (a deep link, a resumed save)
  if (v2ScenesPending(['map']) > 0) art.unshift({ label: 'Unrolling the chart', later: 0, run: () => undefined, wait: () => loadV2Scenes(['map']) });
  if (art.length === 0) return planDungeon(state);
  return { title: `Descending into ${dungeonName(run.dungeon)}`, steps: art, seed: (run.seed + run.depth) >>> 0, next: () => planDungeon(state) };
}

/**
 * The art what was warmed belongs to: the set, and the level art the loading screens brought (bumped when a
 * level's warm-up decodes something). Sheets that arrive on demand afterwards (a room's creatures, an effect on
 * first use: assets v2, resident.ts) do not void it — they are cut when first shown, and re-warming a whole level
 * behind a loading screen each time one arrives is what they are decoded lazily to avoid.
 */
let levelArt = 0;
const artKey = (): string => `${artSet()}|${levelArt}`;
let warmedAt = artKey();

function planDungeon(state: GameState): LoadingJob | null {
  const run = state.run;
  if (!run) return null;
  // A later batch of images, or another art set, dropped the adapters' caches: what was "made this session" was
  // made for art that is gone. The memo holds only for the art it was made with.
  if (warmedAt !== artKey()) {
    warmedAt = artKey();
    places.clear();
    creatures.clear();
    hands.clear();
  }
  const dungeon: DungeonId = run.dungeon;
  const steps: WarmStep[] = [];
  if (!places.has(dungeon)) {
    places.add(dungeon);
    steps.push(...placeWarmSteps(dungeon, run.depth, run.seed >>> 0));
  }
  const hero = state.hero;
  if (hero) {
    const key = `${hero.id}|${hero.origin}|${hero.inventory.equipment.mainHand?.baseId ?? ''}|${hero.inventory.equipment.offHand?.baseId ?? ''}`;
    if (!hands.has(key)) {
      hands.add(key);
      steps.push(...heroWarmSteps(hero, 'room', run.light), ...heroWarmSteps(hero, 'battle', run.light));
    }
  }
  for (const id of creaturesOf(dungeon, run.depth)) {
    if (creatures.has(id)) continue;
    creatures.add(id);
    steps.push(...creatureWarmSteps(id));
  }
  if (steps.length === 0) return null;
  // the loading screen waits for what the first frame needs; the rest is made behind the level map and the rooms
  const { now, later } = splitWarm(steps);
  return { title: `Descending into ${dungeonName(dungeon)}`, steps: now, background: later, seed: (run.seed + run.depth) >>> 0 };
}

/**
 * assets v2 (ADR 0036): the player chose another art set. The adapters' caches dropped themselves (`setArtSet`);
 * what was warmed this session was the other set's art, so it is forgotten, and when the hero stands in a dungeon
 * its level is warmed again behind the loading screen — the switch needs no reload. Returns the job to run, or
 * null when the set did not change or there is nothing to warm.
 */
export function artSetJob(set: ArtSet, state: GameState): LoadingJob | null {
  if (!setArtSet(set)) return null;
  // the loading screen that covers the level's decode is a v2 screen now: its niche first (a session that booted
  // under the legacy set never fetched it), so it is not a blank wall for the whole decode
  if (set === 'v2') void loadV2Scenes(['loading']);
  // (the memo of what was warmed drops itself with the art epoch: `planDungeon`)
  const job = dungeonJob(state);
  return job ? { ...job, title: set === 'v2' ? 'Hanging the new canvases' : 'Grinding the old pigments', minMs: 300 } : null;
}

/** Forget what was warmed (tests). */
export function resetWarm(): void {
  places.clear();
  creatures.clear();
  hands.clear();
  warmedAt = artKey();
  booted = false;
}

/**
 * assets v2 (ADR 0036): the creatures of the room the hero stands in — its encounter, a mimic in a chest, whoever
 * a running fight fields (an event can start one) — staged for decoding while the room is read
 * (`stageV2Encounter`). The key says when the answer changed (the effect calling it stages each room once).
 */
export function roomCreatures(state: GameState): { key: string; enemies: { id: string; rank?: number }[] } | null {
  const room = state.run?.room;
  if (!room) return null;
  const enemies: { id: string; rank?: number }[] = [];
  const d = room.detail;
  if ((d.type === 'combat' || d.type === 'elite' || d.type === 'boss') && d.encounter) for (const e of d.encounter.enemies) enemies.push({ id: e.id, rank: e.rank });
  if (d.type === 'treasure' && d.mimic) enemies.push({ id: 'mimic', rank: 1 });
  for (const c of room.combat?.combatants ?? []) if (c.side === 'enemy' && c.defId) enemies.push({ id: c.form ? `${c.defId}_${c.form}` : c.defId, rank: c.rank });
  return { key: `${room.nodeId}|${enemies.map((e) => `${e.id}@${e.rank ?? ''}`).join(',')}`, enemies };
}

let staged = '';
/** Stage the room's creatures if they changed (called whenever the run changes). */
export function stageRoomArt(state: GameState): void {
  const r = roomCreatures(state);
  if (!r || r.key === staged) return;
  staged = r.key;
  stageV2Encounter(r.enemies);
}
