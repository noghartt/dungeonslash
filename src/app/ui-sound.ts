/**
 * UI sounds, by meaning instead of by sample: `uiSound('click')`, `uiSound('equip')`. The table (which sample, how
 * loud) is the audio director's (`ui()` in src/audio/director.ts); the sound leaves through the audio port like
 * everything else. `Button`, `Tabs` and `Modal` already call this: only call it yourself for gestures they do
 * not cover (drag pick-up / drop / rotate, equip, purchase, sell).
 */
import { ui } from '../audio/director';
import type { uiSounds } from '../audio/director';
import { audio } from './audio-port';

/** click · hover · open · close · error · pickup · drop · rotate · equip · purchase · sell */
export type UiSound = keyof typeof uiSounds;

export function uiSound(kind: UiSound): void {
  const cue = ui(kind);
  audio.sfx(cue.id, { volume: cue.volume, pitch: cue.pitch, pan: cue.pan });
}
