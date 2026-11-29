import { describe, expect, it } from 'vitest';
import { CREATURES } from '../../../data/ids';
import { isOnPalette } from '../../pixel/palette';
import { FP_FOCAL, RANK_DIST } from '../types';
import {
  FP_ACTOR_POSES,
  FP_CREATURE_IDS,
  FP_ENEMY_IDS,
  fpActorClip,
  fpBillboardOf,
  fpBodyFromLook,
  fpEnemyAnchor,
  fpEnemyBlood,
  fpEnemyClip,
  fpEnemyDistance,
  fpEnemyHeight,
  isFpEnemy,
  renderFpActor,
  renderFpEnemy,
  renderFpGib,
} from './index';

describe('actors registry', () => {
  it('every sim creature resolves to a billboard (its own or a stand-in)', () => {
    expect(FP_CREATURE_IDS).toEqual([...CREATURES]);
    for (const id of CREATURES) {
      expect(isFpEnemy(id), id).toBe(true);
      const s = renderFpActor(id, { rank: 2, pose: 'idle', tMs: 0 });
      expect(s.buf.h, id).toBeGreaterThan(8);
      expect(s.pxPerUnit, id).toBeCloseTo(FP_FOCAL / fpEnemyDistance(id, 2));
      expect(fpEnemyHeight(id), id).toBeGreaterThan(0.2);
      expect(['fresh', 'undead']).toContain(fpEnemyBlood(id));
    }
  });

  it('the abbey and extra shards draw their own creatures', () => {
    for (const id of ['drowned_monk', 'fishman', 'eel_horror', 'abyssal_priest', 'tidebound_abbess', 'mimic', 'summoned_bone_thrall'] as const) {
      expect(FP_ENEMY_IDS).toContain(id);
      expect(fpBillboardOf(id)).toBe(id);
    }
    expect(fpEnemyDistance('tidebound_abbess', 0)).toBe(2);
    expect(fpEnemyDistance('fishman', 0)).toBe(RANK_DIST[0]);
  });

  it('every shard answers every pose with a body state, and its clip timing', () => {
    for (const id of ['skeleton_soldier', 'grave_knight', 'blood_cultist', 'red_bride', 'fishman', 'mimic'] as const) {
      for (const pose of FP_ACTOR_POSES) {
        const s = renderFpActor(id, { rank: 1, pose, tMs: 300, body: { parts: { armR: 'severed' }, bleed: true } });
        expect(s.buf.w, `${id} ${pose}`).toBeGreaterThan(4);
        const c = fpActorClip(id, pose);
        expect(c.ms, `${id} ${pose}`).toBeGreaterThanOrEqual(0);
        if (pose === 'attack') expect(c.impactMs, id).toBeGreaterThan(0);
      }
    }
  });

  it('size-2 bosses of every biome stand at 2.0 at rank 1', () => {
    for (const id of ['bone_warden', 'rat_mother', 'choir_of_teeth', 'bleeding_saint', 'tidebound_abbess'] as const) {
      expect(fpEnemyDistance(id, 0), id).toBe(2);
      expect(renderFpActor(id, { rank: 0, pose: 'idle', tMs: 0 }).pxPerUnit, id).toBeCloseTo(FP_FOCAL / 2);
    }
    expect(fpEnemyDistance('vicar_sanguis', 0, 'beast')).toBe(2);
    expect(fpEnemyDistance('vicar_sanguis', 0)).toBe(RANK_DIST[0]);
  });

  it('the legacy door and the integration adapter both work', () => {
    expect(renderFpEnemy('ghoul', { rank: 2, state: 'decapitated', tMs: 0 }).buf.h).toBeGreaterThan(8);
    expect(renderFpEnemy('fishman', { rank: 2, state: 'severed_arm', tMs: 0 }).buf.h).toBeGreaterThan(8);
    const a = renderFpEnemy('fishman', { rank: 1, anim: 'defend', tMs: 0, look: { parts: { armL: 'severed', legR: 'hurt' }, statuses: ['bleed'] } });
    expect(a.buf.h).toBeGreaterThan(8);
    const clip = fpEnemyClip('fishman', 'attack');
    expect(clip.impactMs).toBeGreaterThan(0);
    expect(clip.impactMs).toBeLessThan(clip.ms);
    expect(clip.loop).toBe(false);
    expect(fpEnemyClip('drowned_monk', 'idle').loop).toBe(true);
    expect(fpBodyFromLook({ parts: { armL: 'severed', legR: 'hurt' }, statuses: ['bleed', 'burn'] })).toEqual({ parts: { armL: 'severed' }, bleed: true, burn: 0.5, hpFrac: 0.8 });
  });

  it('anchors and gibs for any part id', () => {
    const head = fpEnemyAnchor('fishman', 0, 'head');
    const leg = fpEnemyAnchor('fishman', 0, 'legL');
    expect(head.up).toBeGreaterThan(leg.up);
    expect(fpEnemyAnchor('fishman', 0, 'armR').right).toBeLessThan(0);
    for (const id of ['skeleton_soldier', 'blood_cultist', 'drowned_monk', 'eel_horror', 'mimic', 'rat_mother'] as const) {
      for (const part of ['head', 'armL', 'legR', 'maw', 'tail'] as const) {
        const g = renderFpGib(id, part, 1, 3);
        expect(g.buf.w, `${id} ${part}`).toBeGreaterThan(2);
        expect(g.buf.data.every((c) => isOnPalette(c))).toBe(true);
      }
    }
  });
});
