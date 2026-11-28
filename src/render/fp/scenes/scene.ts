// What a composed first-person scene is: a function of time that stages a world for the renderer and then draws
// the screen-space layers (view models, HUD) over the rendered frame.

import { PixelBuffer } from '../../pixel/buffer';
import { FP_H, FP_W } from '../types';
import { renderFpFrame, type FpFrameStats, type FpScene } from '../core';
import { finishFrame } from './kit';

export interface ComposedScene {
  /** the world part: map, camera, billboards, lights, fog, decals */
  scene: FpScene;
  /** screen-space layers drawn over the rendered frame (view models, HUD); palette colours or clamped after */
  overlay(frame: PixelBuffer): void;
}

export interface FpSceneDef {
  /** catalog id (snake_case) */
  id: string;
  label: string;
  animated: boolean;
  /** stage the scene at time tMs (t = 0 is the most telling frame) */
  compose(tMs: number): ComposedScene;
}

/** Render a scene definition at tMs into `out` (a new 480 × 270 buffer by default). */
export function renderScene(def: FpSceneDef, tMs: number, out: PixelBuffer = new PixelBuffer(FP_W, FP_H)): PixelBuffer {
  const c = def.compose(tMs);
  renderFpFrame(c.scene, out);
  c.overlay(out);
  return finishFrame(out);
}

/** The same with the renderer's timing (for the perf table): stats are those of the core pass only. */
export function renderSceneTimed(def: FpSceneDef, tMs: number, out: PixelBuffer): FpFrameStats {
  const c = def.compose(tMs);
  const { stats } = renderFpFrame(c.scene, out);
  const copy = { ...stats };
  c.overlay(out);
  finishFrame(out);
  return copy;
}
