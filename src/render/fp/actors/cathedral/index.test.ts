import { describe, expect, it } from 'vitest';
import { FP_FOCAL, RANK_DIST } from '../../types';
import { isOnPalette, PAL } from '../../../pixel/palette';
import { GORE_BODIES } from './catalog';
import {
  ACTOR_POSES,
  bodyFromCombatant,
  enemyIds,
  enemyStates,
  fpActorClip,
  fpActorDistance,
  fpActorForms,
  goreOf,
  renderFpActor,
  renderFpEnemy,
  renderFpGibPart,
  type Rank,
} from './index';

const hash = (d: Uint32Array) => {
  let h = 0;
  for (const c of d) h = Math.imul(h, 31) ^ c;
  return h;
};

describe('bodyFromCombatant', () => {
  it('maps part conditions, eyes and statuses onto the body', () => {
    const b = bodyFromCombatant(
      { parts: [{ id: 'armL', condition: 'severed' }, { id: 'head', condition: 'mangled' }, { id: 'torso', condition: 'ok' }, { id: 'foreR', condition: 'mangled' }] },
      { eyes: { eyeR: 'lost' }, statuses: ['bleed', 'burn'] },
    );
    expect(b.parts).toEqual({ armL: 'severed', head: 'mangled', foreR: 'mangled' });
    expect(b.bleed).toBe(true);
    expect(b.burn).toBeGreaterThan(0);
    const g = goreOf(b);
    expect(g.arm).toEqual(['mangled', 'severed']);
    expect(g.jaw).toBe(true);
    expect(g.eye).toEqual(['lost', 'intact']);
  });
});

describe.each(enemyIds)('%s', (id) => {
  it('paints every pose natively at each rank, on palette, with an emissive mask', () => {
    for (const rank of [0, 1, 2, 3] as Rank[]) {
      const idle = renderFpActor(id, { rank, pose: 'idle', tMs: 0 });
      expect(idle.pxPerUnit).toBeCloseTo(FP_FOCAL / fpActorDistance(id, rank), 6);
      expect(idle.buf.data.every(isOnPalette)).toBe(true);
      expect(idle.emissive?.length).toBe(idle.buf.data.length);
      expect(renderFpActor(id, { rank, pose: 'idle', tMs: 0 })).toBe(idle);
      const seen = new Set<number>();
      for (const pose of ACTOR_POSES) {
        const c = fpActorClip(id, pose);
        const s = renderFpActor(id, { rank, pose, tMs: pose === 'idle' ? 0 : Math.min(c.ms - 1, 400) });
        expect(s.buf.data.every(isOnPalette)).toBe(true);
        seen.add(hash(s.buf.data));
      }
      expect(seen.size).toBe(ACTOR_POSES.length);
    }
    expect(RANK_DIST.length).toBe(4);
  });

  it('lands its blows and keeps its clips stepped at 10 fps', () => {
    const atk = fpActorClip(id, 'attack');
    expect(atk.impactMs).toBeGreaterThanOrEqual(200);
    expect(atk.ms - (atk.impactMs ?? 0)).toBeGreaterThan(atk.impactMs! * 0.5);
    expect(fpActorClip(id, 'idle').loop).toBe(true);
    expect(renderFpActor(id, { rank: 1, pose: 'attack', tMs: 210 })).toBe(renderFpActor(id, { rank: 1, pose: 'attack', tMs: 290 }));
  });

  it('shows every destroyable part and combination differently', () => {
    const idle = renderFpActor(id, { rank: 0, pose: 'idle', tMs: 0 });
    const seen = new Set<number>([hash(idle.buf.data)]);
    for (const [, body] of GORE_BODIES) {
      const s = renderFpActor(id, { rank: 0, pose: 'idle', tMs: 0, body });
      expect(s.buf.data.every(isOnPalette)).toBe(true);
      seen.add(hash(s.buf.data));
    }
    expect(seen.size).toBeGreaterThan(GORE_BODIES.length * 0.7);
  });

  it('flashes bone-white when hit, then recovers', () => {
    const white = (t: number) => renderFpActor(id, { rank: 0, pose: 'hit', tMs: t }).buf.data.filter((c) => c === PAL.bone[7]).length;
    expect(white(0)).toBeGreaterThan(white(250));
  });

  it('throws its head, arm and leg as gibs in eight rotations', () => {
    for (const part of ['head', 'arm', 'leg'] as const) {
      for (let r = 0; r < 8; r++) {
        const g = renderFpGibPart(id, part, 2, r);
        expect(g.buf.data.some((c) => c !== 0)).toBe(true);
      }
    }
  });

  it('keeps the legacy six states distinct', () => {
    const seen = new Set<number>();
    for (const state of enemyStates) seen.add(hash(renderFpEnemy(id, { rank: 2, state, tMs: 0 }).buf.data));
    expect(seen.size).toBe(enemyStates.length);
  });

  it('renders each boss form', () => {
    for (const form of fpActorForms(id)) expect(renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, form }).buf.w).toBeGreaterThan(10);
  });
});
