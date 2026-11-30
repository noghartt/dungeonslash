/**
 * The tutorial's pure part (ADR 0035): tour and hint ids, the stored progress (`Settings.tutorial`) and step
 * sequencing. No signals, no DOM: settings.ts sanitises with it, tutorial.ts runs the tours with it.
 */
import type { TutorialProgress } from '../sim/types';

/** The guided tours, in the order a new player meets them. */
export const TOUR_IDS = ['first_steps', 'into_dark', 'first_blood'] as const;
export type TourId = (typeof TOUR_IDS)[number];

/** One-shot contextual hints (small, dismissable, no spotlight). */
export const HINT_IDS = ['wound', 'affliction', 'level_up', 'worn_gear', 'hireling', 'flea_market', 'abbey', 'room_choice'] as const;
export type HintId = (typeof HINT_IDS)[number];

export const isTourId = (v: unknown): v is TourId => (TOUR_IDS as readonly unknown[]).includes(v);
export const isHintId = (v: unknown): v is HintId => (HINT_IDS as readonly unknown[]).includes(v);

// --- pure: progress -----------------------------------------------------------------------------------------------

/** Any input → a clean progress block, or undefined when there is nothing worth storing. */
export function sanitizeTutorial(raw: unknown): TutorialProgress | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as { seen?: unknown; hints?: unknown; hintsOff?: unknown };
  const list = <T>(v: unknown, ok: (x: unknown) => x is T): T[] => (Array.isArray(v) ? [...new Set(v.filter(ok))] : []);
  const seen = list(r.seen, isTourId);
  const hints = list(r.hints, isHintId);
  const out: TutorialProgress = {
    ...(seen.length ? { seen } : {}),
    ...(hints.length ? { hints } : {}),
    ...(r.hintsOff === true ? { hintsOff: true } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

export const tourSeen = (p: TutorialProgress | undefined, id: TourId): boolean => !!p?.seen?.includes(id);
export const hintSeen = (p: TutorialProgress | undefined, id: HintId): boolean => !!p?.hints?.includes(id);

/** A tour finished or skipped: never offered again (until a replay). */
export function markTourSeen(p: TutorialProgress | undefined, id: TourId): TutorialProgress {
  const seen = p?.seen ?? [];
  return { ...p, seen: seen.includes(id) ? [...seen] : [...seen, id] };
}

/** "I know the way" / "Skip all tours": every tour seen. Hints stay as they are. */
export function markAllToursSeen(p: TutorialProgress | undefined): TutorialProgress {
  return { ...p, seen: [...TOUR_IDS] };
}

export function markHintSeen(p: TutorialProgress | undefined, id: HintId): TutorialProgress {
  const hints = p?.hints ?? [];
  return { ...p, hints: hints.includes(id) ? [...hints] : [...hints, id] };
}

/** Replay: tours and hints come back; the hints switch is kept. */
export function resetTutorialProgress(p: TutorialProgress | undefined): TutorialProgress {
  return p?.hintsOff ? { hintsOff: true } : {};
}

/**
 * Must the player be ASKED before this tour starts? Only the very first tour of a player is offered (with a clear
 * "I know the way"): a new hunter after the first New Hunt, and an existing player with a save made before the
 * tutorial existed, wherever their save resumes. Once any tour was taken or skipped, later tours start by themselves
 * (each with its own Skip).
 */
export const needsOffer = (p: TutorialProgress | undefined): boolean => !(p?.seen?.length);

// --- pure: step sequencing ----------------------------------------------------------------------------------------

/** The minimum a step list must say for sequencing: whether a step is a "do it" task and whether that is done. */
export interface SequenceStep {
  /** A task the player must do (else an info step with Next); any truthy value. */
  task?: unknown;
}

/** The step after `index`; `null` = the tour is over. */
export function nextIndex(count: number, index: number): number | null {
  return index + 1 < count ? index + 1 : null;
}

/**
 * The step before `index`, skipping back over tasks already done (going back onto a done task would advance at
 * once and trap the player). Stays at `index` when there is nothing to go back to.
 */
export function prevIndex(steps: readonly SequenceStep[], index: number, isDone: (i: number) => boolean): number {
  for (let i = index - 1; i >= 0; i--) {
    if (!steps[i]?.task || !isDone(i)) return i;
  }
  return index;
}

/** Text of the step counter: "3 / 12". */
export const stepCounter = (index: number, count: number): string => `${index + 1} / ${count}`;
