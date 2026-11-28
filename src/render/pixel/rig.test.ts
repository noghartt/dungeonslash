import { describe, expect, it } from 'vitest';
import { addPoses, clipProgress, ease, hiddenBones, lerpPose, renderRig, sampleClip, skeleton, solve, type Clip } from './rig';
import { LightMap } from './light';
import { PixelBuffer } from './buffer';
import { PAL } from './palette';

const UP = Math.PI;
const sk = skeleton([
  { name: 'pelvis', offset: [0, -20], len: 2, angle: UP },
  { name: 'torso', parent: 'pelvis', offset: [0, -2], len: 10, angle: UP },
  { name: 'arm', parent: 'torso', offset: [0, -9], len: 8, angle: 0 },
  { name: 'hand', parent: 'arm', offset: [0, 8], len: 2, angle: 0 },
  { name: 'leg', parent: 'pelvis', offset: [0, 0], len: 20, angle: 0 },
]);

describe('rig', () => {
  it('rejects parents declared after children and duplicates', () => {
    expect(() => skeleton([{ name: 'a', parent: 'b', offset: [0, 0], len: 1, angle: 0 }])).toThrow();
    expect(() =>
      skeleton([
        { name: 'a', offset: [0, 0], len: 1, angle: 0 },
        { name: 'a', offset: [0, 0], len: 1, angle: 0 },
      ]),
    ).toThrow();
  });

  it('solves the rest pose from rest offsets', () => {
    const xf = solve(sk, {}, 50, 100);
    expect(xf.pelvis!.y0).toBe(80);
    expect(xf.torso!.y1).toBeCloseTo(68);
    expect(xf.arm!.x0).toBeCloseTo(50);
    expect(xf.arm!.y0).toBeCloseTo(69);
    expect(xf.hand!.y0).toBeCloseTo(77);
    expect(xf.leg!.y1).toBeCloseTo(100);
  });

  it('positive angles mean forward (+x) for hanging and upright bones alike', () => {
    const arm = solve(sk, { angles: { arm: 0.5 } }, 0, 0).arm!;
    expect(arm.x1).toBeGreaterThan(arm.x0);
    const torso = solve(sk, { angles: { torso: 0.5 } }, 0, 0).torso!;
    expect(torso.x1).toBeGreaterThan(torso.x0);
    // children follow the parent: a forward lean carries the shoulder forward
    const lean = solve(sk, { angles: { torso: 0.5 } }, 0, 0);
    expect(lean.arm!.x0).toBeGreaterThan(0);
  });

  it('keeps children attached to a stretched parent', () => {
    for (const k of [0.5, 1.5]) {
      for (const a of [0, 0.7, -1.2]) {
        const xf = solve(sk, { angles: { arm: a }, stretch: { arm: k } }, 0, 0);
        expect(xf.hand!.x0).toBeCloseTo(xf.arm!.x1);
        expect(xf.hand!.y0).toBeCloseTo(xf.arm!.y1);
      }
    }
  });

  it('hides severed bones and their descendants', () => {
    expect([...hiddenBones(sk, new Set(['arm']))].sort()).toEqual(['arm', 'hand']);
  });

  it('renders parts, skips severed ones and draws a stump', () => {
    const rig = {
      skeleton: sk,
      parts: [
        { id: 'torso', bone: 'torso', z: 1, draw: (g: PixelBuffer, b: { x0: number; y0: number; x1: number; y1: number }) => g.line(Math.round(b.x0), Math.round(b.y0), Math.round(b.x1), Math.round(b.y1), PAL.bone[4]!) },
        { id: 'arm', bone: 'arm', z: 2, draw: (g: PixelBuffer, b: { x0: number; y0: number; x1: number; y1: number }) => g.line(Math.round(b.x0) + 3, Math.round(b.y0), Math.round(b.x1) + 3, Math.round(b.y1), PAL.steel[5]!) },
      ],
    };
    const whole = renderRig(rig, {}, { w: 20, h: 32, origin: [10, 30], outline: false, rimLight: 0 });
    expect(whole.data.includes(PAL.steel[5]!)).toBe(true);
    const cut = renderRig(rig, {}, { w: 20, h: 32, origin: [10, 30], outline: false, rimLight: 0, severed: new Set(['arm']) });
    expect(cut.data.includes(PAL.steel[5]!)).toBe(false);
    expect(cut.data.some((c) => PAL.blood.includes(c))).toBe(true);
  });

  it('interpolates clips and holds or wraps at the end', () => {
    const clip: Clip = {
      duration: 1000,
      loop: false,
      fps: 0,
      keys: [
        { at: 0, pose: { angles: { arm: 0 } } },
        { at: 1, pose: { angles: { arm: 1 } }, ease: ease.linear },
      ],
    };
    expect(sampleClip(clip, 500).angles!.arm).toBeCloseTo(0.5);
    expect(sampleClip(clip, 5000).angles!.arm).toBe(1);
    expect(clipProgress({ ...clip, loop: true }, 1500)).toBeCloseTo(0.5);
    expect(clipProgress({ ...clip, fps: 10 }, 149)).toBeCloseTo(0.1);
    // a one-shot sampled at (or past) its end reaches its last pose even when frame-stepped
    expect(clipProgress({ ...clip, fps: 12 }, 1000)).toBe(1);
    expect(sampleClip({ ...clip, fps: 12 }, 1000).angles!.arm).toBe(1);
    // loops wrap before stepping: every cycle starts on the same frame
    const loop = { ...clip, loop: true, duration: 900, fps: 12 };
    expect(clipProgress(loop, 900)).toBe(clipProgress(loop, 0));
    expect(clipProgress(loop, 1800 + 100)).toBeCloseTo(clipProgress(loop, 100));
  });

  it('adds and lerps poses', () => {
    const p = addPoses({ root: [1, 0], angles: { a: 0.2 } }, { root: [0, 2], angles: { a: 0.3, b: 1 } });
    expect(p.root).toEqual([1, 2]);
    expect(p.angles!.a).toBeCloseTo(0.5);
    expect(lerpPose({ angles: { a: 0 } }, { angles: { a: 2 } }, 0.25).angles!.a).toBeCloseTo(0.5);
  });
});

describe('light map', () => {
  it('fills ambient, brightens toward lights, multiplies and skips emissive pixels', () => {
    const lm = new LightMap(40, 20, { ambient: [0.1, 0.1, 0.1], steps: 4, edge: 0 });
    lm.render([{ x: 10, y: 10, radius: 12, color: [1, 1, 1] }]);
    const [far] = lm.at(39, 0);
    const [mid] = lm.at(16, 10);
    const [near] = lm.at(10, 10);
    expect(far).toBeCloseTo(0.1);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    const scene = new PixelBuffer(40, 20).clear(PAL.bone[7]!);
    const emissive = new Uint8Array(40 * 20);
    emissive[0] = 1;
    lm.apply(scene, emissive);
    expect(scene.get(0, 0)).toBe(PAL.bone[7]);
    expect((scene.get(39, 0) & 255) < (PAL.bone[7]! & 255) / 4).toBe(true);
  });
});

describe('gib flight', () => {
  it('lands on the floor, rolls, then rests where it stopped', async () => {
    const { gibFlight } = await import('./styleframe/gore');
    const start = gibFlight(0, 100, 200, 0.05, -0.2, 0.01, 260);
    expect(start.phase).toBe('air');
    const late = gibFlight(5000, 100, 200, 0.05, -0.2, 0.01, 260);
    expect(late.phase).toBe('rest');
    expect(late.y).toBe(260);
    expect(gibFlight(9000, 100, 200, 0.05, -0.2, 0.01, 260)).toEqual(late);
    // never below the floor
    for (let t = 0; t < 3000; t += 16) expect(gibFlight(t, 100, 200, 0.05, -0.2, 0.01, 260).y).toBeLessThanOrEqual(260.0001);
  });
});

describe('light map footprint cache', () => {
  it('a cached footprint lights exactly like a fresh map', () => {
    const lights = [
      { x: 30, y: 20, radius: 25, color: [1, 0.9, 0.7] as const, flicker: 0.2, seed: 3 },
      { x: 60, y: 30, radius: 12, color: [0.5, 0.7, 1] as const, squash: 0.5 },
    ];
    const warm = new LightMap(80, 40, { steps: 5, edge: 0.3 });
    for (let t = 0; t < 400; t += 37) warm.render(lights, t);
    for (const t of [0, 111, 222]) {
      const fresh = new LightMap(80, 40, { steps: 5, edge: 0.3 }).render(lights, t);
      expect(Array.from(warm.render(lights, t).rgb)).toEqual(Array.from(fresh.rgb));
    }
  });

  it('rejects band settings that would break the cache or loop', () => {
    expect(() => new LightMap(10, 10, { cell: 0 })).toThrow();
    expect(() => new LightMap(10, 10, { steps: 0 })).toThrow();
    expect(() => new LightMap(10, 10, { steps: 2.5 })).toThrow();
    expect(() => new LightMap(10, 10, { edge: 2 })).toThrow();
  });
});

describe('two-bone IK', () => {
  it('puts the hand on a reachable target and points at an unreachable one', async () => {
    const { solveTwoBoneIK } = await import('./rig');
    const arm = skeleton([
      { name: 'torso', offset: [0, -30], len: 10, angle: Math.PI },
      { name: 'upper', parent: 'torso', offset: [0, -8], len: 10, angle: 0 },
      { name: 'lower', parent: 'upper', offset: [0, 10], len: 9, angle: 0 },
    ]);
    for (const target of [[8, -30], [-5, -24], [12, -45]] as [number, number][]) {
      const p = solveTwoBoneIK(arm, { angles: { torso: 0.3 } }, 'upper', 'lower', target, 1);
      const xf = solve(arm, p, 0, 0);
      expect(xf.lower!.x1).toBeCloseTo(target[0], 1);
      expect(xf.lower!.y1).toBeCloseTo(target[1], 1);
      expect(p.angles!.torso).toBe(0.3);
    }
    const far = solveTwoBoneIK(arm, {}, 'upper', 'lower', [60, -38], 1);
    const xf = solve(arm, far, 0, 0);
    expect(xf.lower!.x1).toBeGreaterThan(15);
  });
});
