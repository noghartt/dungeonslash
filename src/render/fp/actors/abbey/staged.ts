// The abbey billboards staged in a real first-person frame (catalog only): @env's drowned-abbey combat / boss
// rooms (`stagePlace`), the fp renderer's world light, actor light floor, fog and palette clamp — so the creatures
// are judged lit, at their rank distances and lanes, not only as albedo on a flat backdrop.

import type { PixelBuffer } from '../../../pixel/buffer';
import { ahead } from '../../core/camera';
import { renderFpFrame } from '../../core';
import { placeFog, stagePlace } from '../../scenes/rooms-atlas';
import { RANK_DIST, RANK_LANE } from '../../types';
import type { FpActorOptions, FpRank } from '../look';
import { fpActorClip, renderFpActor, type AbbeyEnemyId } from './index';

interface Slot {
  id: AbbeyEnemyId;
  o: Omit<FpActorOptions, 'rank' | 'tMs'>;
  /** loop the clip: t = 0 lands on this time in it */
  at?: number;
}

const loopT = (id: AbbeyEnemyId, pose: FpActorOptions['pose'], tMs: number, at = 0): number => {
  const c = fpActorClip(id, pose);
  if (c.loop || pose === 'dead') return tMs;
  const period = c.ms + 600;
  return Math.min(c.ms - 1, (tMs + at) % period);
};

/** A drowned-abbey fight: fishman thrusting at rank 1, a one-armed monk at rank 2, the priest casting at 3, the eel at 4. */
export function abbeyBattleFrame(light: number, tMs: number): PixelBuffer {
  const st = stagePlace('drowned_abbey', 'combat', light, tMs, { seed: 3 });
  const slots: Slot[] = [
    { id: 'fishman', o: { pose: 'attack' }, at: 500 },
    { id: 'drowned_monk', o: { pose: 'idle', body: { parts: { armL: 'severed' }, bleed: true, hpFrac: 0.45 } } },
    { id: 'abyssal_priest', o: { pose: 'cast' }, at: 600 },
    { id: 'eel_horror', o: { pose: 'idle' } },
  ];
  slots.forEach((s, r) => {
    const p = ahead(st.camera, RANK_DIST[r]!, RANK_LANE[r]!);
    const sprite = renderFpActor(s.id, { ...s.o, rank: r as FpRank, tMs: loopT(s.id, s.o.pose, tMs, s.at) });
    st.sprites.push({ sprite, x: p.x, y: p.y, actor: true });
  });
  return renderFpFrame(st.scene(placeFog('drowned_abbey'))).frame;
}

/** The boss room: the Tidebound Abbess at distance 2.0 in the middle of the hall, swinging her anchor. */
export function abbessBossFrame(light: number, tMs: number): PixelBuffer {
  const st = stagePlace('drowned_abbey', 'boss', light, tMs, { seed: 5, detail: { boss: 'tidebound_abbess' } });
  const p = ahead(st.camera, 2, 0);
  const sprite = renderFpActor('tidebound_abbess', { rank: 0, pose: 'attack', tMs: loopT('tidebound_abbess', 'attack', tMs, 300) });
  st.sprites.push({ sprite, x: p.x, y: p.y, actor: true });
  // the gaze pitches up to take in a 1.56-unit boss at 2.0 (crown in frame, the tentacles spill off the bottom)
  return renderFpFrame(st.scene(placeFog('drowned_abbey'), { camera: { ...st.camera, horizon: 194 } })).frame;
}
