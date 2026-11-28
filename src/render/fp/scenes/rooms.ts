// The small Ossuary rooms between fights: a treasure vault, a weeping-saint shrine and a rest alcove with a campfire.
// Each is a 3-wide chamber seen from its doorway (the camera looks east).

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
import { hookChain, lightShaft } from './dressing';
import { Stage, drawHands, handsOf, handsTint } from './kit';
import type { ComposedScene, FpSceneDef } from './scene';

const maps = new Map<string, FpMap>();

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
  st.hero(LIGHT.torch, { power: 0.7 });
  const cx = VAULT_CAMERA.x;

  // the chest, a little left of the axis, its hoard glowing
  const chest = { x: cx + 2.15, y: 3.42 };
  st.prop('chest_open', chest.x, chest.y);
  const glow: FpLightEx = { x: chest.x - 0.12, y: chest.y, z: 0.48, radius: 2.3, color: [1.25, 0.98, 0.5], intensity: 1.25, flicker: 0.05, seed: 4, falloff: 1.5 };
  st.lights.push(glow);
  // loot spilled around it
  st.prop('coin_pile', chest.x - 0.42, chest.y + 0.48, 0, { seed: 2 });
  st.prop('coin_pile', chest.x - 0.3, chest.y - 0.52, 0, { seed: 5 });
  st.prop('coin_pile', chest.x - 0.75, chest.y + 0.05, 0, { seed: 7 });
  st.prop('chalice', chest.x - 0.36, chest.y + 0.3);
  st.prop('skull', chest.x - 0.55, chest.y - 0.3, 0, { seed: 2 });
  // candles left and right of it, skulls in the corners, a coffin and bones against the back wall
  st.candles('cluster', chest.x + 0.25, chest.y - 0.78, 0, { seed: 3, count: 6, index: 0, guttering: true });
  st.candles('cluster', chest.x + 0.1, chest.y + 0.82, 0, { seed: 8, count: 5, index: 1 });
  st.prop('skull_pile', 4.6, 2.3, 0, { seed: 3 });
  st.prop('skull_pile', 4.55, 4.75, 0, { seed: 4 });
  st.prop('bone_pile', 4.5, 3.9, 0, { seed: 2 });
  st.prop('coffin_upright', 4.78, 3.05, 0, { seed: 2 });
  st.prop('bone_pile', 2.9, 4.72, 0, { seed: 6 });
  st.prop('skull', 2.6, 2.35, 0, { seed: 1 });
  // chains from the vault
  st.put((ppu) => hookChain(ppu, 62, 2), 3.9, 2.55, map.wallHeight);
  st.put((ppu) => hookChain(ppu, 44, 3), 4.3, 4.3, map.wallHeight);
  st.sconce(4.91, 2.5, 0.42, { seed: 7 });
  st.sconce(4.91, 4.5, 0.42, { seed: 9 });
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
  const light = 46;
  const map = room('shrine', SHRINE);
  const st = new Stage(map, SHRINE_CAMERA, light, tMs);
  st.hero(LIGHT.torch, { power: 0.55 });
  const sx = SHRINE_CAMERA.x + 2.4;
  const sy = 3.5;
  st.prop('weeping_saint', sx, sy);
  // the cold light the saint stands in (a grate over it) and the reliquary's ghost glow
  const cold: FpLightEx = { x: sx - 0.35, y: sy, z: 1.12, radius: 2.7, color: LIGHT.moon, intensity: 2.1, falloff: 1.15 };
  const relic: FpLightEx = { x: sx - 0.3, y: sy, z: 0.36, radius: 1.5, color: LIGHT.ghost, intensity: 1.0, flicker: 0.08, seed: 3, falloff: 1.4 };
  st.lights.push(cold, relic);
  st.put((ppu) => lightShaft(ppu, 1.25, 0.16), sx - 0.2, sy, 0, { alpha: 0.16 });
  for (const p of dustMotes({ seed: 8, tMs, from: [sx - 0.4, sy, 1.25], to: [sx - 0.15, sy, 0.1], r0: 0.1, r1: 0.36, count: 60 })) st.points.push(p);
  // offerings: the bowl of blood before it, candle banks left and right, skulls of the faithful
  st.prop('blood_bowl', sx - 0.75, sy + 0.42);
  st.candles('cluster', sx - 0.3, sy - 0.62, 0, { seed: 4, count: 7, index: 0, guttering: true, power: 0.8 });
  st.candles('cluster', sx - 0.25, sy + 0.7, 0, { seed: 6, count: 6, index: 1, power: 0.8 });
  st.candles('cluster', sx - 0.95, sy - 0.28, 0, { seed: 9, count: 3, index: 0, power: 0.6 });
  st.prop('skull_pile', sx + 0.1, sy - 1.15, 0, { seed: 6 });
  st.prop('skull_pile', sx + 0.1, sy + 1.2, 0, { seed: 3 });
  st.prop('skull', sx - 0.6, sy - 0.75, 0, { seed: 3 });
  st.prop('bone_pile', 2.5, 4.72, 0, { seed: 3 });
  st.put((ppu) => hookChain(ppu, 50, 1), sx - 0.1, sy - 0.95, map.wallHeight);
  st.put((ppu) => hookChain(ppu, 70, 2), sx - 0.1, sy + 1.0, map.wallHeight);
  st.fog({ x0: 2.2, y0: 2.2, x1: 4, y1: 4.8 }, 4, 61, { strength: 0.9 });
  st.decals = floorDecals('shrine', map, (_b, blob) => {
    // blood offered and spilled between the bowl and the plinth; wax under the candle banks
    blob(sx - 0.72, sy + 0.44, 0.3, 0.17, [PAL.blood[2]!, PAL.blood[3]!, PAL.blood[4]!], 1);
    blob(sx - 0.45, sy + 0.2, 0.14, 0.1, [PAL.blood[2]!, PAL.blood[3]!], 2);
    blob(sx - 0.3, sy - 0.62, 0.24, 0.13, [PAL.bone[2]!, PAL.bone[3]!], 3);
    blob(sx - 0.25, sy + 0.7, 0.22, 0.12, [PAL.bone[2]!, PAL.bone[3]!], 4);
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

const ALCOVE = ['######', '#NLB##', '#...L#', '#...B#', '#LNB##', '######'];
const ALCOVE_CAMERA: FpCamera = { x: 1.25, y: 2.5, angle: FACING.e };

function restCampfire(tMs: number): ComposedScene {
  // the lantern is shuttered while resting: the fire is the only light
  const light = 38;
  const map = room('alcove', ALCOVE);
  const st = new Stage(map, ALCOVE_CAMERA, light, tMs);
  const fx = ALCOVE_CAMERA.x + 1.72;
  const fy = 2.38;
  st.flame('campfire', fx, fy, 0, { seed: 5, pot: true, power: 1.25, reach: 0.85 });
  st.prop('bedroll', fx + 0.55, fy + 0.86);
  st.prop('ration', fx - 0.5, fy + 0.52);
  st.prop('bone_pile', 3.6, 1.3, 0, { seed: 5 });
  st.prop('skull', fx - 0.55, fy - 0.6, 0, { seed: 2 });
  st.prop('coffin_upright', 3.82, 3.2, 0, { seed: 3 });
  st.candles('cluster', 3.7, 1.9, 0, { seed: 7, count: 3, index: 0, guttering: true });
  st.fog({ x0: 2, y0: 1.3, x1: 3.9, y1: 3.8 }, 3, 71, { strength: 0.6 });
  st.decals = floorDecals('alcove', map, (_b, blob) => {
    blob(fx, fy, 0.42, 0.26, [PAL.stone[2]!, PAL.stone[1]!, PAL.stone[1]!], 7); // soot ring under the fire
  });
  st.hero(LIGHT.lantern, { power: 0.35 });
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
