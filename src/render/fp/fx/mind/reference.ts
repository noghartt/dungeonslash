// Reference frames for the catalog and the tests: a first-person scene with the mind effects applied where the
// game applies them (after the world and the view models, before the HUD).

import { PixelBuffer } from '../../../pixel/buffer';
import { FOG, fpGBuffer, renderFpFrame } from '../../core';
import { drawExplorationHud } from '../../hud/exploration';
import { fpScene } from '../../scenes';
import { explorationHud, stageCorridor } from '../../scenes/corridor';
import { drawHands, finishFrame, handsOf, handsTint } from '../../scenes/kit';
import { FP_H, FP_W, HORIZON_Y } from '../../types';
import { applyMindFx, mindMotion } from './index';
import { lightLevelOf } from './motion';
import type { MindFxLight, MindFxOptions, MindFxState } from './types';

/** `corridor` is staged here (hands under the effects, HUD over them); the others are composed scenes by id. */
export type MindRefScene = 'corridor' | 'ossuary_battle_decapitation' | 'ossuary_battle_light10' | 'treasure_room' | 'rest_campfire' | 'cathedral_nave' | 'shrine';

export interface MindRefOptions extends MindFxOptions {
  /** leave the HUD off (the bare view) */
  noHud?: boolean;
  /** skip the effects (the untouched reference) */
  bare?: boolean;
}

const SHOVEL_NUDGE: readonly [number, number] = [92, 56];

/**
 * A scene at `light` and `tMs` with `mind` applied. For the corridor the hands sway with `mindMotion` and sit
 * under the effects; for composed scenes the scene's own overlay (hands and HUD) is drawn over them.
 */
export function mindReference(scene: MindRefScene, lightIn: number | MindFxLight, tMs: number, mind: MindFxState, opts: MindRefOptions = {}, out: PixelBuffer = new PixelBuffer(FP_W, FP_H)): PixelBuffer {
  const light = lightLevelOf(lightIn);
  if (scene === 'corridor') {
    const st = stageCorridor(light, tMs);
    renderFpFrame(st.scene(FOG.ossuary), out);
    const hands = handsOf({ origin: 'gravedigger', light, tMs });
    const m = mindMotion(mind, light, tMs);
    drawHands(out, hands, handsTint(light), [
      [m.swayX, m.swayY],
      [SHOVEL_NUDGE[0] + m.swayX, SHOVEL_NUDGE[1] + m.swayY],
    ]);
    if (!opts.bare) applyMindFx(out, mind, lightIn, tMs, { depth: fpGBuffer().depth, ...opts });
    if (!opts.noHud) drawExplorationHud(out, explorationHud(light));
    return finishFrame(out);
  }
  const c = fpScene(scene).compose(tMs);
  renderFpFrame(c.scene, out);
  if (!opts.bare) applyMindFx(out, mind, lightIn, tMs, { depth: fpGBuffer().depth, horizonY: c.scene.camera.horizon ?? HORIZON_Y, ...opts });
  if (!opts.noHud) c.overlay(out);
  return finishFrame(out);
}
