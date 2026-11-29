// First-person view models: the hero's arms, what they hold and how they move.
//
//   const ap = deriveHeroAppearance(hero, { combatant, light });      // pure: appearance.ts
//   const frame = renderHeroView(ap, { anim: 'slash', tMs, light });  // layers + lights + emitters + events
//
// `renderViewModel(id, opts)` is the older one-arm entry point the catalog scenes were built on; it now draws
// through the same models.

import type { OriginId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import type { ViewAnimId } from './poses';
import { sampleAppearance } from './sample';
import { renderHeroView, type ViewModelFrame } from './view';

export * from './appearance';
export { MODELS, MODEL_IDS, modelFor, type Carry, type ModelSpec } from './models';
export { CLIPS, IDLE, VIEW_ANIMS, VIEW_ANIM_IDS, VIEW_FPS, attackAnimFor, heroClip, improvisedAnim, type AnimHand, type ArmPose, type HeroAction, type HeroClip, type PropKind, type ViewAnimId, type ViewAnimInfo } from './poses';
export { sampleAppearance, sampleItem, type SampleHero, type SampleItem } from './sample';
export { actingSide, blitHeroView, idlePoses, prewarmHeroView, renderHeroFrames, renderHeroView, type HeroViewFrame, type HeroViewOptions, type ViewEmitter, type ViewLight, type ViewModelFrame } from './view';

export type Origin = OriginId;
export const VIEWMODEL_IDS = ['longsword', 'gravedigger_shovel', 'flintlock_pistol', 'lantern', 'torch', 'grimoire_catalyst'] as const;
export type ViewModelId = (typeof VIEWMODEL_IDS)[number];
export type ViewModelAnim = 'idle' | 'attack' | 'shoot' | 'cast' | 'raise_light';
export interface ViewModelOptions {
  hand: 'main' | 'off';
  origin: Origin;
  anim: ViewModelAnim;
  tMs: number;
  light?: number;
}
export const VIEWMODEL_LOADOUTS: Record<Origin, { main?: ViewModelId; off?: ViewModelId }> = {
  templar: { main: 'longsword', off: 'torch' },
  hunter: { main: 'longsword', off: 'flintlock_pistol' },
  occultist: { off: 'grimoire_catalyst' },
  gravedigger: { main: 'gravedigger_shovel', off: 'lantern' },
};

const EMPTY: ViewModelFrame = { buf: new PixelBuffer(1, 1), x: 0, y: 269 };

/**
 * One arm with one of the six original view models (kept for the scenes built on it).
 * tMs is the elapsed clip time; actions settle into idle, `raise_light` holds.
 */
export function renderViewModel(id: ViewModelId, { hand, origin, anim, tMs, light = 100 }: ViewModelOptions): ViewModelFrame {
  const belt = id === 'lantern' && origin === 'gravedigger' && anim !== 'raise_light';
  const ap = belt
    ? sampleAppearance({ origin: 'gravedigger', ctx: { light } })
    : sampleAppearance({ origin, main: hand === 'main' ? id : null, off: hand === 'off' ? id : null, ctx: { light } });
  const clip: ViewAnimId = anim === 'attack' ? (id === 'gravedigger_shovel' ? 'smash' : 'slash') : anim;
  const view = renderHeroView(ap, { anim: clip, tMs: anim === 'raise_light' ? Math.min(tMs, 599) : tMs, sceneMs: tMs, light, hand });
  const want = belt ? ['belt'] : hand === 'main' ? ['main', 'both'] : ['off'];
  return view.layers.find((l) => want.includes(l.hand ?? '')) ?? EMPTY;
}
