// The small Ossuary rooms between fights: a treasure vault, a weeping-saint shrine and a rest alcove with a campfire.
// Each is a 3-wide chamber seen from its doorway (the camera looks east).

import { onArtChange } from '../../v2/store';
import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { TEX, type FpDecals } from '../types';
import { FACING, FOG, buildFpMap, type FpCamera, type FpLightEx, type FpMap } from '../core';
import { dustMotes } from '../fx';
import { drawExplorationHud } from '../hud/exploration';
import { ossuaryTex } from './assets';
import { explorationHud } from './corridor';
import { lightShaft } from './dressing';
import { Stage, drawHands, handsOf, handsTint } from './kit';
import type { ComposedScene, FpSceneDef } from './scene';

const maps = new Map<string, FpMap>();
// assets v2 (ADR 0036): maps hold textures; another art set, other maps
onArtChange(() => maps.clear());

function room(key: string, rows: readonly string[]): FpMap {
  let m = maps.get(key);
  if (!m) {
    const t = ossuaryTex();
    m = buildFpMap({
      rows,
      legend: { '#': { wall: t.wall }, B: { wall: t.bones }, N: { wall: t.niche }, L: { wall: t.loculi }, P: { wall: t.pillar }, D: { wall: t.door }, G: { wall: t.gate } },
      floor: t.floor,
      ceiling: t.ceiling,
      wallHeight: t.wallHeight,
    });
    maps.set(key, m);
  }
  return m;
}

// ---- painted floor decals (static dressing: spilled wax, old blood, soot) -----------------------------------------

const decalCache = new Map<string, FpDecals>();

function floorDecals(key: string, map: FpMap, paint: (b: PixelBuffer, blob: (x: number, y: number, rx: number, ry: number, colors: readonly number[], seed: number) => void) => void): FpDecals {
  let d = decalCache.get(key);
  if (!d) {
    const b = new PixelBuffer(map.w * TEX, map.h * TEX);
    const blob = (x: number, y: number, rx: number, ry: number, colors: readonly number[], seed: number): void => {
      const cx = x * TEX;
      const cy = y * TEX;
      const ax = rx * TEX;
      const ay = ry * TEX;
      for (let py = Math.floor(cy - ay); py <= cy + ay; py++) {
        for (let px = Math.floor(cx - ax); px <= cx + ax; px++) {
          const nx = (px - cx) / ax;
          const ny = (py - cy) / ay;
          const r = nx * nx + ny * ny + ((hash3(px >> 1, py >> 1, seed) % 100) / 100 - 0.5) * 0.55;
          if (r > 1) continue;
          b.set(px, py, colors[Math.min(colors.length - 1, Math.floor((1 - r) * colors.length))]!);
        }
      }
    };
    paint(b, blob);
    d = { floor: b };
    decalCache.set(key, d);
  }
  return d;
}

// ---- treasure room ----------------------------------------------------------------------------------------------

const VAULT = ['#######', '#BNLNB#', '#....N#', '#....B#', '#....N#', '#LBNBL#', '#######'];
const VAULT_CAMERA: FpCamera = { x: 1.25, y: 3.5, angle: FACING.e };

function treasureRoom(tMs: number): ComposedScene {
  const light = 82;
  const map = room('vault', VAULT);
  const st = new Stage(map, VAULT_CAMERA, light, tMs);
  st.hero(LIGHT.torch, { power: 0.5 });
  const cx = VAULT_CAMERA.x;

  // the chest on the axis, its hoard throwing gold light up the walls
  const chest = { x: cx + 2.2, y: 3.5 };
  st.prop('chest_open', chest.x, chest.y);
  const glow: FpLightEx = { x: chest.x - 0.1, y: chest.y, z: 0.5, radius: 2.4, color: [1.25, 0.98, 0.5], intensity: 1.2, flicker: 0.05, seed: 4, falloff: 1.5 };
  st.lights.push(glow);
  // loot spilled around it
  st.prop('coin_pile', chest.x - 0.42, chest.y + 0.5, 0, { seed: 2 });
  st.prop('coin_pile', chest.x - 0.36, chest.y - 0.55, 0, { seed: 5 });
  st.prop('coin_pile', chest.x - 0.8, chest.y + 0.08, 0, { seed: 7 });
  st.prop('chalice', chest.x - 0.4, chest.y + 0.34);
  st.prop('skull', chest.x - 0.5, chest.y - 0.3, 0, { seed: 2 });
  // candles either side of it, a second coffer and a coffin against the back wall, bones in the corners
  st.fixture('candle_cluster', chest.x + 0.1, chest.y - 0.62, 0, { seed: 3, index: 0, guttering: true });
  st.fixture('candle_cluster', chest.x + 0.05, chest.y + 0.66, 0, { seed: 8, index: 1 });
  st.prop('chest', 4.7, 2.45);
  st.prop('coffin_upright', 4.8, 4.45, 0, { seed: 2 });
  st.prop('bone_pile', 4.45, 3.5);
  st.prop('bone_pile', 3.0, 4.72, 0, { flipX: true });
  st.prop('skull', 2.7, 2.35, 0, { seed: 1 });
  // a gibbet and chains from the vault
  st.prop('gibbet', 3.75, 4.5, map.wallHeight);
  st.prop('chain', 3.9, 2.6, map.wallHeight);
  st.sconce(4.91, 3.5, 0.55, { seed: 7, power: 0.9 });
  st.fog({ x0: 2.2, y0: 2.2, x1: 4.8, y1: 4.8 }, 3, 51, { strength: 0.7 });

  const hands = handsOf({ origin: 'hunter', light, tMs });
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame) {
      drawHands(frame, hands, handsTint(light));
      drawExplorationHud(frame, { ...explorationHud(light), gold: 147, offHand: 'flintlock_pistol' });
    },
  };
}

// ---- shrine -----------------------------------------------------------------------------------------------------

const SHRINE = ['######', '#BLNB#', '#...N#', '#...##', '#...N#', '#BLNB#', '######'];
const SHRINE_CAMERA: FpCamera = { x: 1.25, y: 3.5, angle: FACING.e };

function shrine(tMs: number): ComposedScene {
  const light = 56;
  const map = room('shrine', SHRINE);
  const st = new Stage(map, SHRINE_CAMERA, light, tMs);
  st.hero(LIGHT.torch, { power: 0.3 });
  const sx = SHRINE_CAMERA.x + 2.3;
  const sy = 3.5;
  // the saint with her offering candles, in a cold shaft from a grate above; the niche under her feet glows
  st.fixture('weeping_saint', sx, sy, 0, { seed: 4, index: 0, guttering: true, power: 0.7 });
  const cold: FpLightEx = { x: sx - 0.4, y: sy, z: 1.1, radius: 2.3, color: LIGHT.moon, intensity: 2.0, falloff: 1.3 };
  st.lights.push(cold);
  st.put((ppu) => lightShaft(ppu, 1.25, 0.16), sx - 0.22, sy, 0, { emissive: true });
  for (const p of dustMotes({ seed: 8, tMs, from: [sx - 0.4, sy, 1.25], to: [sx - 0.15, sy, 0.1], r0: 0.1, r1: 0.36, count: 60 })) st.points.push(p);
  // offerings: the bowl of blood before her, candle banks left and right, skulls of the faithful
  st.prop('blood_bowl', sx - 0.8, sy + 0.5);
  st.fixture('candle_cluster', sx - 0.35, sy - 0.6, 0, { seed: 4, index: 1, power: 1.1 });
  st.fixture('candle_cluster', sx - 0.3, sy + 0.95, 0, { seed: 6, index: 0, power: 1.1 });
  st.fixture('candle_cluster', sx - 0.9, sy - 0.32, 0, { seed: 9, index: 1, noLight: true });
  st.fixture('candle_cluster', sx - 0.55, sy + 0.75, 0, { seed: 2, index: 0, noLight: true });
  st.fixture('skull_pile', sx + 0.12, sy - 1.05, 0, { seed: 6, index: 1, noLight: true });
  st.fixture('skull_pile', sx + 0.12, sy + 1.08, 0, { seed: 3, index: 0, noLight: true });
  st.prop('skull', sx - 0.6, sy - 0.8, 0, { seed: 3 });
  st.prop('bone_pile', 2.5, 4.72);
  st.prop('chain', sx - 0.5, sy - 1.2, map.wallHeight);
  st.fog({ x0: 2.6, y0: 2.2, x1: 4, y1: 4.8 }, 3, 61, { strength: 0.6, z: 0.12 });
  st.decals = floorDecals('shrine', map, (_b, blob) => {
    // blood offered and spilled between the bowl and the plinth; wax under the candle banks
    blob(sx - 0.78, sy + 0.52, 0.3, 0.17, [PAL.blood[2]!, PAL.blood[3]!, PAL.blood[4]!], 1);
    blob(sx - 0.45, sy + 0.25, 0.14, 0.1, [PAL.blood[2]!, PAL.blood[3]!], 2);
  });

  const hands = handsOf({ origin: 'occultist', light, tMs });
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame) {
      drawHands(frame, hands, handsTint(light));
      drawExplorationHud(frame, { ...explorationHud(light), offHand: null });
    },
  };
}

// ---- rest alcove ------------------------------------------------------------------------------------------------

const ALCOVE = ['#BLNB##', '#....L#', '#....B#', '#....N#', '#LBLB##'];
const ALCOVE_CAMERA: FpCamera = { x: 1.25, y: 2.5, angle: FACING.e };

function restCampfire(tMs: number): ComposedScene {
  // the lantern is shuttered while resting: the fire is the light
  const light = 38;
  const map = room('alcove', ALCOVE);
  const st = new Stage(map, ALCOVE_CAMERA, light, tMs);
  st.hero(LIGHT.lantern, { power: 0.3 });
  const fx = ALCOVE_CAMERA.x + 2.0;
  const fy = 2.36;
  st.flame('campfire', fx, fy, 0, { seed: 5, pot: true, power: 2.1, reach: 0.8 });
  // the camp: bedroll and pack by the wall, rations on a cloth by the fire
  st.prop('bedroll', fx + 0.55, fy + 0.98);
  st.prop('ration', fx + 0.05, fy + 0.62);
  // what the alcove held before: a coffin stood in the corner, bones, a gibbet, the niche's candle
  st.prop('coffin_upright', 4.8, 1.45, 0, { seed: 3 });
  st.prop('bone_pile', 4.5, 2.25);
  st.prop('skull', fx - 0.25, fy - 0.7, 0, { seed: 2 });
  st.fixture('candle_cluster', 4.6, 3.2, 0, { seed: 7, index: 0, guttering: true, noLight: true });
  st.prop('chain', 4.2, 3.5, map.wallHeight);
  if (map.rows![3]![5] === 'N') st.nicheGlow(5, 3, 'w', ossuaryTex().nicheFlame);
  st.fog({ x0: 2.4, y0: 1.3, x1: 4.8, y1: 3.8 }, 3, 71, { strength: 0.6 });
  st.decals = floorDecals('alcove', map, (_b, blob) => {
    blob(fx, fy, 0.42, 0.26, [PAL.stone[2]!, PAL.stone[1]!, PAL.stone[1]!], 7); // soot ring under the fire
  });
  const hands = handsOf({ origin: 'gravedigger', light, tMs, mainId: null });
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame) {
      drawHands(frame, hands, handsTint(70));
      drawExplorationHud(frame, { ...explorationHud(light), rations: 3 });
    },
  };
}

export const ROOM_SCENES: FpSceneDef[] = [
  { id: 'treasure_room', label: 'treasure vault: iron-bound chest thrown open (the hoard glints and glows), candles, coins, skulls, chains; hunter loadout', animated: true, compose: treasureRoom },
  { id: 'shrine', label: 'shrine of the weeping saint: cold shaft of light, ghost-lit reliquary, offering candles, the bowl of blood; occultist grimoire', animated: true, compose: shrine },
  { id: 'rest_campfire', label: 'rest alcove: the fx campfire (flickering light, embers), bedroll, rations; lantern shuttered', animated: true, compose: restCampfire },
];
