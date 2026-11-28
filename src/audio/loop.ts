/** Exactly 27200 frames at the atlas's 32 kHz. Render pitches and LFOs on this grid;
 * playbackRate restores the exact concert pitch after printing. */
export const loopStart = 0.9,
  loopEnd = 1.75,
  loopPeriod = loopEnd - loopStart;
export const hz = (key: number) => 440 * 2 ** ((key - 69) / 12);
export const cyclicHz = (frequency: number) => Math.round(frequency * loopPeriod) / loopPeriod;
/** Equal-power taper, normalized for phase-correlated signals (uncorrected equal-power
 * would boost the centre of a splice between identical samples by 3 dB). */
export function splice(a: number, b: number, k: number) {
  const left = Math.cos((k * Math.PI) / 2),
    right = Math.sin((k * Math.PI) / 2);
  return (left * a + right * b) / (left + right);
}
