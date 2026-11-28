// Exploration: a long Ossuary catacomb corridor at three light-meter values. The camera stands in the 1-cell gallery
// looking east: a recess with an iron gate onto a torch-lit side chamber on the left, a burial recess with a coffin
// on the right, a shaft of moonlight with dust half way down, the gallery running on into the fog to a crypt door.

import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { FACING, FOG, buildFpMap, type FpCamera, type FpLightEx, type FpMap } from '../core';
import { dustMotes } from '../fx';
import { drawExplorationHud, type ExplorationHud, type Minimap } from '../hud/exploration';
import { ossuaryTex } from './assets';
import { lightShaft } from './dressing';
import { Stage, drawHands, handsOf, handsTint } from './kit';
import type { ComposedScene, FpSceneDef } from './scene';

// Layout (north up; the camera stands at C looking east):
//   rows 1–2, x 1–4   a side hall on the left; its east end holds the iron gate G onto a torch-lit chamber and,
//                     facing the camera, a skull-niche wall N
//   row 3             the gallery itself, 10 cells to the crypt door D; the moon grate is over cell (6, 3)
//   row 4, x 3–4      a burial recess on the right with a coffin against its far wall
const ROWS = [
  '#BBLN###########',
  '#....G..########',
  '#....NBL#NBL####',
  '#C.........D####',
  '#LL..#NBL#NB####',
  '###LB###########',
];
const GRATE = { cx: 7, cy: 3 };

let corridorMap: FpMap | undefined;

export function ossuaryCorridorMap(): FpMap {
  if (corridorMap) return corridorMap;
  const t = ossuaryTex();
  corridorMap = buildFpMap({
    rows: ROWS,
    legend: {
      '#': { wall: t.wall },
      B: { wall: t.bones },
      N: { wall: t.niche },
      L: { wall: t.loculi },
      G: { wall: t.gate },
      D: { wall: t.door },
      C: {},
    },
    floor: t.floor,
    ceiling: t.ceiling,
    wallHeight: t.wallHeight,
  });
  // the grate the moon comes through: a ceiling cell left open
  corridorMap.ceilings[GRATE.cy * corridorMap.w + GRATE.cx] = 0;
  return corridorMap;
}

export const CORRIDOR_CAMERA: FpCamera = { x: 1.5, y: 3.5, angle: FACING.e };

export const SAMPLE_MINIMAP: Minimap = {
  rows: [
    [{ kind: 'start', next: [0, 1], visited: true }],
    [{ kind: 'combat', next: [0], visited: true }, { kind: 'curio', next: [1, 2] }],
    [{ kind: 'treasure', next: [0, 1], visited: true }, { kind: 'combat', next: [1] }, { kind: 'trap', next: [2] }],
    [{ kind: 'combat', next: [0], visited: true, current: true }, { kind: 'shrine', next: [1, 2] }, { kind: 'combat', next: [2] }],
    [{ kind: 'elite', next: [0] }, { kind: 'rest', next: [0, 1] }, { kind: 'event', next: [1] }],
    [{ kind: 'merchant', next: [0] }, { kind: 'combat', next: [0, 1] }],
    [{ kind: 'rest', next: [0] }, { kind: 'treasure', next: [0] }],
    [{ kind: 'boss' }],
  ],
};

export function explorationHud(light: number, where = 'OSSUARY'): ExplorationHud {
  return {
    light,
    depth: 2,
    level: 7,
    rations: light > 50 ? 4 : 2,
    torches: light > 50 ? 2 : light > 0 ? 1 : 0,
    gold: 147,
    compass: 'E',
    minimap: SAMPLE_MINIMAP,
    belt: [{ id: 'blood_vial', count: 3 }, 'bandage', { id: 'fire_bomb', count: 2, rarity: 'magic' }, null],
    offHand: 'lantern',
    where,
  };
}

/** Stage the corridor (shared by the three light variants, the walk and the inventory scene). */
export function stageCorridor(light: number, tMs: number, camera: FpCamera = CORRIDOR_CAMERA): Stage {
  const st = new Stage(ossuaryCorridorMap(), camera, light, tMs);
  st.hero(LIGHT.lantern);

  // sconces: the gallery (right, then left, then right in the fog), the chamber behind the gate
  st.sconce(5.5, 3.91, 0.42, { seed: 3 });
  st.sconce(8.5, 3.09, 0.42, { seed: 5 });
  st.sconce(10.4, 3.91, 0.42, { seed: 9 });
  st.sconce(6.3, 1.09, 0.42, { seed: 11, power: 1.5 });

  // the side hall: candles and skulls under the niche wall, bones in the corner
  st.candles('cluster', 4.55, 2.62, 0, { seed: 2, count: 6, index: 0, guttering: true });
  st.prop('skull_pile', 4.62, 2.14, 0, { seed: 3 });
  st.prop('bone_pile', 4.3, 1.55, 0, { seed: 4 });
  // something waits behind the bars
  st.prop('coffin_upright', 6.95, 1.22, 0, { seed: 2 });

  // right recess (cells 3–4, row 4): coffin against its far wall, bones, candles at its foot
  st.prop('coffin_upright', 4.8, 4.52, 0, { seed: 1 });
  st.prop('bone_pile', 4.3, 4.74, 0, { seed: 2 });
  st.candles('cluster', 4.4, 4.2, 0, { seed: 5, count: 4, index: 1 });
  st.prop('skull', 3.7, 4.35, 0, { seed: 2 });

  // along the gallery
  st.prop('bone_pile', 8.4, 3.8, 0, { seed: 7, flipX: true });
  st.prop('skull', 5.6, 3.2, 0, { seed: 3 });
  st.candles('cluster', 10.6, 3.25, 0, { seed: 9, count: 3, index: 2 });

  // the moon shaft under the grate: cold pool, dust, a blended beam
  const gx = GRATE.cx + 0.5;
  const gy = GRATE.cy + 0.5;
  st.lights.push({ x: gx, y: gy, z: 0.95, radius: 1.7, color: LIGHT.moon, intensity: 1.5, falloff: 1.2 } as FpLightEx);
  st.put((ppu) => lightShaft(ppu, 1.25, 0.1), gx, gy, 0, { alpha: 0.2 });
  for (const p of dustMotes({ seed: 4, tMs, from: [gx - 0.08, gy, 1.25], to: [gx + 0.05, gy, 0], r0: 0.07, r1: 0.2, count: 46 })) st.points.push(p);

  st.fog({ x0: 3, y0: 1.4, x1: 10.5, y1: 4.4 }, 8, 21);
  return st;
}

function corridor(light: number, tMs: number): ComposedScene {
  const st = stageCorridor(light, tMs);
  const hands = handsOf({ origin: 'gravedigger', light, tMs });
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame: PixelBuffer) {
      drawHands(frame, hands, handsTint(light), [[0, 0], [52, 30]]);
      drawExplorationHud(frame, explorationHud(light));
    },
  };
}

export const CORRIDOR_SCENES: FpSceneDef[] = [
  { id: 'ossuary_corridor_light100', label: 'exploration, light 100 (radiant): every sconce and candle burns; gravedigger shovel + belt lantern; exploration HUD', animated: true, compose: (t) => corridor(100, t) },
  { id: 'ossuary_corridor_light40', label: 'the same corridor at light 40 (shadowy): sconces low, half the candles out, the hero light shrinks', animated: true, compose: (t) => corridor(40, t) },
  { id: 'ossuary_corridor_light0', label: 'light 0 (pitch black): no hero light, sconces dead, one guttering candle, the moon shaft and the fog', animated: true, compose: (t) => corridor(0, t) },
];
