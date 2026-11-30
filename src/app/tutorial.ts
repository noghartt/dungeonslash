/**
 * The tutorial's state (ADR 0035): which guided tour runs and at which step, the one-shot hints, and what the player
 * has already been shown (persisted with the settings, `Settings.tutorial`). The tours' CONTENT (steps, anchors,
 * words, the "do it" checks) is UI data in src/ui/tutorial/; this module only sequences and remembers.
 *
 * Pure helpers (exported for tests) work on `TutorialProgress` and step lists; the signals and the functions below
 * them are the runtime the tour layer drives.
 *
 * Off switch: `?tutorial=off|on` (URL), `__ds.tutorial.set('off')`, and automation browsers (`navigator.webdriver`:
 * the e2e runner, smoke, trailer and art tools) default to off so no tool is ever blocked by a tour. The switch is a
 * session override: it never touches the stored progress.
 */
import { computed, signal } from '@preact/signals';
import type { TutorialProgress } from '../sim/types';
import { settings, updateSettings } from './settings';
import { markAllToursSeen, markHintSeen, markTourSeen, resetTutorialProgress } from './tutorial-progress';
import type { HintId, TourId } from './tutorial-progress';

export * from './tutorial-progress';

// --- runtime -----------------------------------------------------------------------------------------------------

export interface TourRun {
  tour: TourId;
  step: number;
  /** The first tour of a player waits for an answer to the offer before its first step. */
  offer: boolean;
  /** The "leave the tour?" prompt is up (Skip, or Back / Esc). */
  skipPrompt: boolean;
}

/** The tour on screen, or null. */
export const tourRun = signal<TourRun | null>(null);
/** The hint on screen, or null. */
export const activeHint = signal<HintId | null>(null);

/** A replay was asked for (Settings, the title, the village): the next tour starts without the offer. */
export const replayRequested = signal(false);

/** Session override: 'off' (URL, automation, debug hook) or 'on' (URL); null = the player's own setting. */
export const tutorialOverride = signal<'on' | 'off' | null>(null);

/** Tours and hints may appear (the session override first, then automation browsers default to off). */
export const tutorialEnabled = computed(() => {
  const o = tutorialOverride.value;
  if (o) return o === 'on';
  return !automated();
});

/** Hints may appear: tutorial on and the player has not turned them off. */
export const hintsEnabled = computed(() => tutorialEnabled.value && !settings.value.tutorial?.hintsOff);

function automated(): boolean {
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}

export function progress(): TutorialProgress | undefined {
  return settings.peek().tutorial;
}

function save(next: TutorialProgress): void {
  updateSettings({ tutorial: next });
}

/** Read `?tutorial=on|off` (boot). */
export function readTutorialParam(query: URLSearchParams): void {
  const v = query.get('tutorial');
  if (v === 'on' || v === 'off') tutorialOverride.value = v;
}

/** Start a tour (offer first when `offer`). */
export function startTour(tour: TourId, opts: { step?: number; offer?: boolean } = {}): void {
  activeHint.value = null;
  replayRequested.value = false;
  tourRun.value = { tour, step: Math.max(0, opts.step ?? 0), offer: !!opts.offer, skipPrompt: false };
}

/** The offer was accepted: the first step. */
export function acceptOffer(): void {
  const r = tourRun.peek();
  if (r) tourRun.value = { ...r, offer: false };
}

/** "I know the way": no tour now or later (replayable from Settings). */
export function declineOffer(): void {
  save(markAllToursSeen(progress()));
  tourRun.value = null;
}

export function gotoStep(step: number): void {
  const r = tourRun.peek();
  if (r) tourRun.value = { ...r, step, skipPrompt: false, offer: false };
}

/** The current tour is done (finished or skipped): remembered, closed. */
export function endTour(): void {
  const r = tourRun.peek();
  if (!r) return;
  save(markTourSeen(progress(), r.tour));
  tourRun.value = null;
}

/** "Skip all tours". */
export function endAllTours(): void {
  save(markAllToursSeen(progress()));
  tourRun.value = null;
}

export function setSkipPrompt(on: boolean): void {
  const r = tourRun.peek();
  if (r && r.skipPrompt !== on) tourRun.value = { ...r, skipPrompt: on };
}

export function showHint(id: HintId): void {
  activeHint.value = id;
}

export function dismissHint(): void {
  const id = activeHint.peek();
  if (!id) return;
  save(markHintSeen(progress(), id));
  activeHint.value = null;
}

export function setHintsOff(off: boolean): void {
  const p = progress();
  const next: TutorialProgress = { ...p };
  if (off) next.hintsOff = true;
  else delete next.hintsOff;
  save(next);
  if (off) activeHint.value = null;
}

/** Settings / title / village → Replay: every tour and hint comes back, the next tour without the offer. */
export function replayTutorial(): void {
  save(resetTutorialProgress(progress()));
  tourRun.value = null;
  activeHint.value = null;
  replayRequested.value = true;
}
