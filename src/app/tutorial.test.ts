import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../core/save';
import { defaultSettings } from '../sim/defaults';
import { SETTINGS_KEY, loadSettings, resetSettings, sanitizeSettings, settings } from './settings';
import {
  TOUR_IDS,
  acceptOffer,
  activeHint,
  declineOffer,
  dismissHint,
  endAllTours,
  endTour,
  gotoStep,
  hintSeen,
  hintsEnabled,
  markAllToursSeen,
  markHintSeen,
  markTourSeen,
  needsOffer,
  nextIndex,
  prevIndex,
  readTutorialParam,
  replayRequested,
  replayTutorial,
  resetTutorialProgress,
  sanitizeTutorial,
  setHintsOff,
  setSkipPrompt,
  showHint,
  startTour,
  stepCounter,
  tourRun,
  tourSeen,
  tutorialEnabled,
  tutorialOverride,
} from './tutorial';

describe('tutorial progress (pure)', () => {
  it('sanitises: unknown ids, duplicates and junk dropped; nothing worth storing is undefined', () => {
    expect(sanitizeTutorial(undefined)).toBeUndefined();
    expect(sanitizeTutorial('x')).toBeUndefined();
    expect(sanitizeTutorial({})).toBeUndefined();
    expect(sanitizeTutorial({ seen: ['first_steps', 'nope', 'first_steps', 3], hints: ['wound', 'wound', 'x'], hintsOff: 'yes' })).toEqual({ seen: ['first_steps'], hints: ['wound'] });
    expect(sanitizeTutorial({ hintsOff: true })).toEqual({ hintsOff: true });
  });

  it('marks tours and hints once, all at once, and resets keeping the hints switch', () => {
    let p = markTourSeen(undefined, 'first_steps');
    p = markTourSeen(p, 'first_steps');
    expect(p.seen).toEqual(['first_steps']);
    expect(tourSeen(p, 'first_steps')).toBe(true);
    expect(tourSeen(p, 'into_dark')).toBe(false);
    expect(markAllToursSeen(p).seen).toEqual([...TOUR_IDS]);
    p = markHintSeen(markHintSeen(p, 'wound'), 'wound');
    expect(p.hints).toEqual(['wound']);
    expect(hintSeen(p, 'wound')).toBe(true);
    expect(resetTutorialProgress({ ...p, hintsOff: true })).toEqual({ hintsOff: true });
    expect(resetTutorialProgress(p)).toEqual({});
  });

  it('offers only the first tour of a player', () => {
    expect(needsOffer(undefined)).toBe(true);
    expect(needsOffer({ hints: ['wound'] })).toBe(true);
    expect(needsOffer({ seen: ['into_dark'] })).toBe(false);
  });

  it('sequences steps: next ends the tour after the last, back skips tasks already done', () => {
    expect(nextIndex(3, 0)).toBe(1);
    expect(nextIndex(3, 2)).toBeNull();
    const steps = [{}, { task: true }, {}, { task: true }, {}];
    // step 4 back over the done task 3 lands on 2; from 2 back over the done task 1 lands on 0
    expect(prevIndex(steps, 4, () => true)).toBe(2);
    expect(prevIndex(steps, 2, () => true)).toBe(0);
    // a task not done yet is a fine place to go back to
    expect(prevIndex(steps, 2, () => false)).toBe(1);
    // nothing before the first step, or only done tasks: stay
    expect(prevIndex(steps, 0, () => true)).toBe(0);
    expect(prevIndex([{ task: true }, {}], 1, () => true)).toBe(1);
    expect(stepCounter(0, 16)).toBe('1 / 16');
  });
});

describe('tutorial runtime and persistence', () => {
  let storage = createMemoryStorage();
  const stored = (): unknown => JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data?.tutorial;

  beforeEach(() => {
    storage = createMemoryStorage();
    loadSettings(storage);
    tourRun.value = null;
    activeHint.value = null;
    tutorialOverride.value = null;
    replayRequested.value = false;
  });

  it('old settings load without a tutorial block, and the block survives a reload and Defaults', () => {
    expect('tutorial' in settings.value).toBe(false);
    startTour('first_steps');
    endTour();
    expect(stored()).toEqual({ seen: ['first_steps'] });
    settings.value = defaultSettings();
    expect(loadSettings(storage).tutorial).toEqual({ seen: ['first_steps'] });
    resetSettings({ keepControls: true });
    expect(settings.value.tutorial).toEqual({ seen: ['first_steps'] });
    expect(sanitizeSettings({ ...defaultSettings(), tutorial: { seen: ['x'] } })).toEqual(defaultSettings());
  });

  it('runs a tour: offer, accept, steps, skip prompt, end', () => {
    startTour('into_dark', { offer: true });
    expect(tourRun.value).toEqual({ tour: 'into_dark', step: 0, offer: true, skipPrompt: false });
    acceptOffer();
    expect(tourRun.value?.offer).toBe(false);
    gotoStep(3);
    setSkipPrompt(true);
    expect(tourRun.value).toMatchObject({ step: 3, skipPrompt: true });
    gotoStep(4);
    expect(tourRun.value?.skipPrompt).toBe(false);
    endTour();
    expect(tourRun.value).toBeNull();
    expect(settings.value.tutorial?.seen).toEqual(['into_dark']);
  });

  it('"I know the way" and "Leave all tours" mark every tour seen', () => {
    startTour('first_steps', { offer: true });
    declineOffer();
    expect(settings.value.tutorial?.seen).toEqual([...TOUR_IDS]);
    replayTutorial();
    expect(settings.value.tutorial).toBeUndefined();
    expect(replayRequested.value).toBe(true);
    startTour('first_blood');
    expect(replayRequested.value).toBe(false);
    endAllTours();
    expect(settings.value.tutorial?.seen).toEqual([...TOUR_IDS]);
  });

  it('hints: shown, dismissed once, switched off and on', () => {
    showHint('wound');
    dismissHint();
    expect(activeHint.value).toBeNull();
    expect(settings.value.tutorial?.hints).toEqual(['wound']);
    showHint('level_up');
    setHintsOff(true);
    expect(activeHint.value).toBeNull();
    expect(hintsEnabled.value).toBe(false);
    expect(stored()).toEqual({ hints: ['wound'], hintsOff: true });
    setHintsOff(false);
    expect(hintsEnabled.value).toBe(true);
    expect(stored()).toEqual({ hints: ['wound'] });
  });

  it('?tutorial=off|on is a session override that never touches the stored progress', () => {
    expect(tutorialEnabled.value).toBe(true);
    readTutorialParam(new URLSearchParams('tutorial=off'));
    expect(tutorialEnabled.value).toBe(false);
    expect(hintsEnabled.value).toBe(false);
    readTutorialParam(new URLSearchParams('tutorial=on'));
    expect(tutorialEnabled.value).toBe(true);
    readTutorialParam(new URLSearchParams('tutorial=maybe'));
    expect(tutorialOverride.value).toBe('on');
    expect(stored()).toBeUndefined();
  });
});
