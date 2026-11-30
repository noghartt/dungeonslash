// Exploration: a long Ossuary catacomb corridor at three light-meter values. The camera stands in the 1-cell gallery
// looking east: a recess with an iron gate onto a torch-lit side chamber on the left, a burial recess with a coffin
// on the right, a shaft of moonlight with dust half way down, the gallery running on into the fog to a crypt door.

import { onArtChange } from '../../v2/store';
import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { lightBand, type FpLightBand } from '../types';
import { FACING, FOG, buildFpMap, type FpCamera, type FpLightEx, type FpMap } from '../core';
import { dustMotes } from '../fx';
import { drawExplorationHud, type ExplorationHud, type Minimap } from '../hud/exploration';
import { ossuaryTex } from './assets';
import { lightShaft } from './dressing';
import { Stage, drawHands, handsOf, handsTint, type StageOptions } from './kit';
import type { ComposedScene, FpSceneDef } from './scene';

// Layout (north up; the camera stands at C looking east):
//   rows 1–2, x 1–4   a side hall on the left (N at (1, 2) is the wall beside the camera); its east end holds the iron gate G onto a torch-lit chamber and,
//                     facing the camera, a skull-niche wall N
//   row 3             the gallery itself, 10 cells to the crypt door D; the moon grate is over cell (5, 3)
//   row 4, x 3–4      a burial recess on the right with a coffin against its far wall
// The wall cells beside the camera are plain catacomb brick: a bone wall half a cell from the eye magnifies into
// blobs.
const ROWS = [
  '#BLBN###########',
  '#...vG..########',
  '##.d.NBL#NBL####',
  '#C.....v...D####',
  '###..#BNL#NB####',
  '###LB###########',
];
const GRATE = { cx: 5, cy: 3 };

const corridorMaps = new Map<string, FpMap>();
// assets v2 (ADR 0036): maps hold textures; another art set, other maps
onArtChange(() => corridorMaps.clear());

/**
 * Which skull niches still have their candle stub burning at a light band: all of them when radiant / dim, every
 * other one when shadowy, only `keep` in the dark. Returns the rows with dark niches as 'n'.
 */
export function nicheRows(rows: readonly string[], band: FpLightBand, keep?: { cx: number; cy: number }): string[] {
  if (band === 'radiant' || band === 'dim') return [...rows];
  let k = 0;
  return rows.map((row, cy) =>
    [...row]
      .map((ch, cx) => {
        if (ch !== 'N') return ch;
        const lit = band === 'shadowy' ? k++ % 2 === 0 || (keep?.cx === cx && keep.cy === cy) : keep?.cx === cx && keep.cy === cy;
        return lit ? 'N' : 'n';
      })
      .join(''),
  );
}

/** The niche the hall's candles gather under: it faces the camera and never goes out. */
const KEPT_NICHE = { cx: 5, cy: 2 };

export function ossuaryCorridorMap(band: FpLightBand = 'radiant'): FpMap {
  const key = band === 'radiant' || band === 'dim' ? 'lit' : band === 'shadowy' ? 'shadowy' : 'dark';
  let map = corridorMaps.get(key);
  if (map) return map;
  const t = ossuaryTex();
  map = buildFpMap({
    rows: nicheRows(ROWS, band, KEPT_NICHE),
    legend: {
      '#': { wall: t.wall },
      B: { wall: t.bones },
      N: { wall: t.niche },
      n: { wall: t.nicheDark },
      L: { wall: t.loculi },
      P: { wall: t.pillar },
      A: { wall: t.arch },
      G: { wall: t.gate },
      D: { wall: t.door },
      C: {},
      d: { floor: t.floorAlt },
      v: { ceiling: t.ceilingAlt },
    },
    floor: t.floor,
    ceiling: t.ceiling,
    wallHeight: t.wallHeight,
  });
  // the grate the moon comes through: a ceiling cell left open
  map.ceilings[GRATE.cy * map.w + GRATE.cx] = 0;
  corridorMaps.set(key, map);
  return map;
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

/** Stage the corridor (shared by the three light variants and the inventory scene). */
export function stageCorridor(light: number, tMs: number, camera: FpCamera = CORRIDOR_CAMERA, options: StageOptions = {}): Stage {
  const band = lightBand(light);
  const map = ossuaryCorridorMap(band);
  const t = ossuaryTex();
  const st = new Stage(map, camera, light, tMs, options);
  st.hero(LIGHT.lantern);

  // sconces: the gallery (right, then left in the fog), the chamber behind the gate
  st.sconce(6.6, 3.91, 0.5, { seed: 3 });
  st.sconce(8.5, 3.09, 0.5, { seed: 5 });
  st.sconce(6.4, 1.09, 0.5, { seed: 11, power: 1.4 });

  // the niches whose stubs still burn throw a little light of their own (the nearest few: each light is a pass)
  for (const [cx, cy, side] of [
    [5, 2, 'w'],
    [7, 4, 'n'],
  ] as const) {
    if (map.rows![cy]![cx] === 'N') st.nicheGlow(cx, cy, side, t.nicheFlame);
  }

  // the side hall: a broken coffin on the flags before the gate, candles and a skull pyramid under the niche wall,
  // bones in the corner, a gibbet from the vault
  st.prop('coffin_broken', 3.55, 2.3);
  st.fixture('candle_cluster', 4.6, 2.72, 0, { seed: 2, index: 0, guttering: true });
  st.fixture('candle_cluster', 4.25, 2.9, 0, { seed: 4, index: 1, noLight: true });
  st.fixture('skull_pile', 4.6, 2.2, 0, { seed: 3, index: 1 });
  st.prop('bone_pile', 4.3, 1.5);
  st.prop('gibbet', 3.9, 1.72, map.wallHeight);
  // something waits behind the bars
  st.prop('coffin_upright', 7.1, 1.25, 0, { seed: 2 });
  st.prop('bone_pile', 6.9, 1.7, 0, { flipX: true });

  // right recess (cells 3–4, row 4): a coffin stood against its far wall, bones, candles at its foot
  st.prop('coffin_upright', 4.8, 4.14, 0, { seed: 1 });
  st.prop('bone_pile', 4.3, 4.7);
  st.fixture('candle_cluster', 4.35, 4.34, 0, { seed: 5, index: 1 });
  st.prop('skull', 3.9, 4.2, 0, { seed: 2 });

  // along the gallery
  st.prop('bone_pile', 8.4, 3.76, 0, { flipX: true });
  st.prop('skull', 6.4, 3.2, 0, { seed: 3 });
  st.prop('chain', 7.4, 3.3, map.wallHeight);
  st.fixture('candle_cluster', 10.6, 3.25, 0, { seed: 9, index: 2, noLight: true });

  // the moon shaft under the grate: cold pool, dust, a blended beam
  const gx = GRATE.cx + 0.5;
  const gy = GRATE.cy + 0.5;
  const moon: FpLightEx = { x: gx, y: gy, z: 0.9, radius: 1.7, color: LIGHT.moon, intensity: 2.8, falloff: 1.3 };
  st.lights.push(moon);
  st.put((ppu) => lightShaft(ppu, 1.25, 0.1), gx, gy, 0, { emissive: true });
  for (const p of dustMotes({ seed: 4, tMs, from: [gx - 0.08, gy, 1.25], to: [gx + 0.05, gy, 0], r0: 0.07, r1: 0.22, count: 60 })) st.points.push(p);

  st.fog({ x0: 3, y0: 1.4, x1: 10.5, y1: 4.4 }, 8, 21);
  return st;
}

/** the two-handed shovel's idle pose crosses the frame centre: it is held low in the right corner while exploring */
const SHOVEL_NUDGE: readonly [number, number] = [92, 56];

function corridor(light: number, tMs: number): ComposedScene {
  const st = stageCorridor(light, tMs);
  const hands = handsOf({ origin: 'gravedigger', light, tMs });
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame: PixelBuffer) {
      drawHands(frame, hands, handsTint(light), [[0, 0], SHOVEL_NUDGE]);
      drawExplorationHud(frame, explorationHud(light));
    },
  };
}

// ---- the walk: one cell forward over a second ---------------------------------------------------------------

const WALK_MS = 1000;
const WALK_HOLD = 500;
/** camera positions per cell (stepped like every other animation here; also keeps the prop caches small) */
const WALK_STEPS = 10;

/** Camera of the walk at tMs: eased step forward with a little head bob, then a held beat before it loops. */
export function walkCamera(tMs: number): FpCamera {
  const loop = WALK_MS + WALK_HOLD;
  const clock = (((tMs + WALK_MS / 2) % loop) + loop) % loop;
  const u = Math.min(1, clock / WALK_MS);
  const eased = u * u * (3 - 2 * u);
  const k = Math.round(eased * WALK_STEPS) / WALK_STEPS;
  // two footfalls per cell: the eye dips at each
  const bob = Math.round(Math.abs(Math.sin(k * Math.PI * 2)) * 2);
  return { x: CORRIDOR_CAMERA.x + k, y: CORRIDOR_CAMERA.y, angle: CORRIDOR_CAMERA.angle, horizon: 128 + bob };
}

function walk(tMs: number): ComposedScene {
  const light = 100;
  const camera = walkCamera(tMs);
  // between cells the props come off the scale ladder; standing in a cell they are exact (1:1)
  const st = stageCorridor(light, tMs, camera, { snapScales: (camera.x - CORRIDOR_CAMERA.x) % 1 !== 0 });
  const hands = handsOf({ origin: 'gravedigger', light, tMs });
  const bob = (camera.horizon ?? 128) - 128;
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame: PixelBuffer) {
      drawHands(frame, hands, handsTint(light), [
        [0, bob * 2],
        [SHOVEL_NUDGE[0], SHOVEL_NUDGE[1] + bob * 2],
      ]);
      drawExplorationHud(frame, explorationHud(light));
    },
  };
}

export const CORRIDOR_SCENES: FpSceneDef[] = [
  { id: 'ossuary_corridor_light100', label: 'exploration, light 100 (radiant): every sconce and candle burns; gravedigger shovel + belt lantern; exploration HUD', animated: true, compose: (t) => corridor(100, t) },
  { id: 'ossuary_corridor_light40', label: 'the same corridor at light 40 (shadowy): sconces low, half the candles out, the hero light shrinks', animated: true, compose: (t) => corridor(40, t) },
  { id: 'ossuary_corridor_light0', label: 'light 0 (pitch black): no hero light, sconces dead, one guttering candle, the moon shaft and the fog', animated: true, compose: (t) => corridor(0, t) },
];

export const WALK_SCENES: FpSceneDef[] = [{ id: 'ossuary_walk', label: 'the camera steps one cell down the gallery over a second (stepped, head bob), holds, loops: parallax of walls, props and light pools', animated: true, compose: walk }];
