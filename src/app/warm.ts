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
import { artWarmSteps, creatureWarmSteps, creaturesOf, dungeonName, heroWarmSteps, placeWarmSteps, splitWarm, type WarmStep } from '../render/scenes/fp/warmup';
import { setArtSet } from '../render/v2/store';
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
    },
    { label: 'Grinding the pigments', run: () => void relightIndexTable() },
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
 */
export function dungeonJob(state: GameState): LoadingJob | null {
  const run = state.run;
  if (!run) return null;
  const dungeon: DungeonId = run.dungeon;
  // assets v2 (ADR 0036): the pack's images for this level are fetched and decoded FIRST (an async step the screen
  // waits for), so every step after it warms the art that will be shown. Nothing to do under the legacy set, when
  // the pack has nothing for the level, or when it is all decoded already.
  const steps: WarmStep[] = [...artWarmSteps(dungeon, run.depth)];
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
  places.clear();
  creatures.clear();
  hands.clear();
  const job = dungeonJob(state);
  return job ? { ...job, title: set === 'v2' ? 'Hanging the new canvases' : 'Grinding the old pigments', minMs: 300 } : null;
}

/** Forget what was warmed (tests). */
export function resetWarm(): void {
  places.clear();
  creatures.clear();
  hands.clear();
  booted = false;
}
