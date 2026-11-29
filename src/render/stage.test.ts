import { describe, expect, it } from 'vitest';
import { FixedStepLoop, STEP_MS, VIEW_H, VIEW_W, computeScale } from './stage';

describe('computeScale', () => {
  it('uses whole multiples from 2× up, leaving room for the frame', () => {
    expect(computeScale(1280, 720)).toBe(2);
    expect(computeScale(1920, 1080)).toBe(2); // 3× would fill it edge to edge: the frame costs a step
    expect(computeScale(2560, 1440)).toBe(3);
    expect(computeScale(2600, 1500)).toBe(3);
    expect(computeScale(2800, 1600)).toBe(4);
    expect(computeScale(1919, 1079)).toBe(2); // 2.99× still rounds down
    expect(computeScale(1500, 2000)).toBe(2); // the tighter axis decides
    expect(computeScale(3840, 800)).toBe(2);
  });

  it('goes fractional only below 2×, leaving room for the frame band while it keeps ≥ 1 device px', () => {
    // 1.998× fits the bare game; the fractional scale makes room for the 16 px band around it
    // (snapped down to a 1/40 step so both sides of the game are whole device pixels)
    expect(computeScale(1279, 720)).toBe(Math.floor((720 / (360 + 32)) * 40) / 40);
    expect(computeScale(960, 540)).toBe(Math.floor((540 / (360 + 32)) * 40) / 40);
    // exactly 1×: no band fits without going below 1 device px, the bare game fills the window
    expect(computeScale(640, 360)).toBe(1);
    // below 1×: the bare game, fractional
    expect(computeScale(320, 400)).toBe(0.5);
  });

  it('counts whole multiples in device pixels', () => {
    expect(computeScale(1280, 720, 2)).toBe(1.5); // 3 device px per pixel (4 would leave no frame)
    expect(computeScale(1000, 600, 2)).toBe(1.5); // 3 device px per pixel
    // (amended with ADR 0027: 700×400 @2 is a small window — framed it would be 2 device px = 1 CSS px per view px,
    // compact it takes the 2.1875 that fits, on the 1/40 step)
    expect(computeScale(700, 400, 2)).toBe(2.175 / 2);
    expect(computeScale(820, 470, 2)).toBe(2.55 / 2); // 2.56 device px fit: compact as well
    expect(computeScale(900, 520, 1.5)).toBe(4 / 3); // 2 device px per pixel, framed
    expect(computeScale(1280, 720, 1.5)).toBe(4 / 3); // 2 device px (3 would leave no frame)
    expect(computeScale(1100, 700, 1.25)).toBeCloseTo(1.6); // 2 device px
    // below 2 device px (amended with ADR 0027: under 1.25 CSS px per view px the band no longer costs size)
    expect(computeScale(600, 340, 2)).toBe(1.875 / 2);
    expect(computeScale(1280, 720, 0)).toBe(2);
    expect(computeScale(1280, 720, Number.NaN)).toBe(2);
    expect(computeScale(1440, 900, 2)).toBe(2); // 4 device px with the full band
  });

  it('never returns nonsense', () => {
    expect(computeScale(0, 0)).toBe(1);
    expect(computeScale(-5, 100)).toBe(1);
    expect(computeScale(Number.NaN, 100)).toBe(1);
    expect(VIEW_W / VIEW_H).toBeCloseTo(16 / 9);
  });
});

describe('FixedStepLoop', () => {
  const make = (maxSteps = 5) => {
    const log = { updates: 0, renders: 0, dts: new Set<number>() };
    const loop = new FixedStepLoop(
      {
        update: (dt) => {
          log.updates++;
          log.dts.add(dt);
        },
        render: () => void log.renders++,
      },
      STEP_MS,
      maxSteps,
    );
    return { loop, log };
  };

  it('runs one fixed update per 60 Hz frame and renders every frame', () => {
    const { loop, log } = make();
    loop.tick(1000); // first frame only sets the clock
    for (let i = 1; i <= 60; i++) loop.tick(1000 + i * STEP_MS);
    expect(log.updates).toBe(60);
    expect(log.renders).toBe(61);
    expect([...log.dts]).toEqual([STEP_MS]);
    expect(loop.timeMs).toBeCloseTo(1000);
  });

  it('catches up on slow frames and interpolates nothing on fast ones', () => {
    const { loop, log } = make();
    loop.tick(0);
    expect(loop.tick(50)).toBe(3); // 50 ms = 3 steps
    expect(loop.tick(51)).toBe(0); // 1 ms later: remainder (0) + 1 < step
    expect(loop.tick(58)).toBe(0);
    expect(loop.tick(67)).toBe(1);
    expect(log.renders).toBe(5);
    // 144 Hz display: about 60 updates per second still
    const fast = make();
    for (let i = 0; i <= 144; i++) fast.loop.tick((i * 1000) / 144);
    expect(fast.log.updates).toBeGreaterThanOrEqual(59);
    expect(fast.log.updates).toBeLessThanOrEqual(60);
  });

  it('caps the catch-up after a stall and drops the backlog', () => {
    const { loop, log } = make(5);
    loop.tick(0);
    expect(loop.tick(10_000)).toBe(5);
    expect(loop.tick(10_000 + STEP_MS)).toBe(1);
    expect(log.updates).toBe(6);
  });

  it('reset() forgets the gap of a pause; advance() ignores the clock', () => {
    const { loop, log } = make();
    loop.tick(0);
    loop.reset();
    expect(loop.tick(60_000)).toBe(0);
    expect(loop.advance(100)).toBe(6);
    expect(log.updates).toBe(6);
    expect(loop.timeMs).toBeCloseTo(100);
    expect(loop.advance(0)).toBe(0);
    expect(loop.tick(59_000)).toBe(0); // a clock going backwards is ignored
  });
});
