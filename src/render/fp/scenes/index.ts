// Composed first-person scenes for the catalog (STYLE.md): full 480 × 270 frames built from a small grid map per
// room type, the renderer core, the fx layer, enemy billboards, view models and the HUD.
//
//   import { FP_SCENES, fpScene, renderScene } from '../scenes';
//   const frame = renderScene(fpScene('ossuary_corridor_light100'), tMs);     // PixelBuffer, on-palette
//
// Every scene is a pure function of tMs (t = 0 is the most telling frame).

import { BATTLE_SCENES } from './battle';
import { CATHEDRAL_SCENES } from './cathedral';
import { CORRIDOR_SCENES, WALK_SCENES } from './corridor';
import { INVENTORY_SCENES } from './inventory';
import { ROOM_SCENES } from './rooms';
import type { FpSceneDef } from './scene';

export { renderScene, renderSceneTimed, type ComposedScene, type FpSceneDef } from './scene';

export const FP_SCENES: readonly FpSceneDef[] = [...CORRIDOR_SCENES, BATTLE_SCENES[0]!, ...ROOM_SCENES, ...CATHEDRAL_SCENES, ...INVENTORY_SCENES, ...BATTLE_SCENES.slice(1), ...WALK_SCENES];

export function fpScene(id: string): FpSceneDef {
  const s = FP_SCENES.find((d) => d.id === id);
  if (!s) throw new Error(`fp scene "${id}" does not exist`);
  return s;
}
