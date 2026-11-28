// The renderer-core test scenes (DOM-free; used by the catalog entries and the perf / determinism test).
//
// `coreTestScene(light, tMs)`: a 3-wide crypt hall seen from its west end. Left lane: a free-standing pillar in
// front of a dark alcove; end wall: a see-through iron gate (solid cell with alpha-0 texels) in the centre and a
// half-raised thin door on the right, both opening on a torch-lit chamber; sconces on the side walls; four capsule
// figures at the four rank distances; a blood pool (floor decal), a smear (wall decal) and a few particles.

import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { FP_FOCAL, RANK_DIST, RANK_LANE, RANK_PX_PER_UNIT, TEX, wallKey, type FpDecals, type FpLight, type FpPoint, type FpTexture } from '../types';
import { FACING, ahead, type FpCamera } from './camera';
import { debugBrick, debugCandle, debugCeiling, debugCornice, debugDoor, debugFigure, debugFloor, debugFloorDark, debugGate, debugGateTop, debugPillar, debugSconce, debugWindow } from './debug-textures';
import { FOG } from './fog';
import type { FpScene } from './index';
import { ambientFor, heroLight, type FpLightEx } from './light';
import { addFlatMaterial, buildFpMap, type FpMap } from './map';
import type { FpBillboard } from './sprites';

const ROWS = [
  '###########',
  '####...####',
  '#....P.#..#',
  '#......G..#',
  '#......D..#',
  '###########',
];

let hall: { map: FpMap; decals: FpDecals } | undefined;

function blob(buf: PixelBuffer, cx: number, cy: number, rx: number, ry: number, seed: number): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const r = nx * nx + ny * ny + (noise3(x >> 1, y >> 1, seed) - 0.5) * 0.5;
      if (r > 1) continue;
      buf.set(x, y, r < 0.25 ? PAL.blood[5]! : r < 0.7 ? PAL.blood[4]! : PAL.blood[3]!);
    }
  }
}

export function coreTestHall(): { map: FpMap; decals: FpDecals } {
  if (hall) return hall;
  const wall = [debugBrick(), debugCornice()];
  const map = buildFpMap({
    rows: ROWS,
    legend: {
      '#': { wall },
      P: { wall: debugPillar() },
      G: { wall: [debugGate(), debugGateTop()] },
      D: { thin: { axis: 'y', wall: [debugDoor(), debugCornice()], open: 0.45 } },
    },
    floor: debugFloor(),
    ceiling: debugCeiling(),
    wallHeight: 1.25,
  });
  // checker the floor so the per-cell floor casting reads
  const dark = addFlatMaterial(map, debugFloorDark());
  for (let cy = 0; cy < map.h; cy++) for (let cx = 0; cx < map.w; cx++) if ((cx + cy) % 2 === 0) map.floors[cy * map.w + cx] = dark;

  const floor = new PixelBuffer(map.w * TEX, map.h * TEX);
  blob(floor, 3.55 * TEX, 3.95 * TEX, 26, 15, 1);
  blob(floor, 3.95 * TEX, 4.1 * TEX, 10, 6, 2);
  blob(floor, 2.6 * TEX, 3.2 * TEX, 7, 5, 3);
  for (let i = 0; i < 26; i++) floor.set(Math.round((2.75 + i * 0.03) * TEX), Math.round((3.3 + i * 0.024 + noise3(i, 4) * 0.02) * TEX), PAL.blood[4]!);
  // a hand-high smear with runs on the south wall (the 'n' face of cell (4, 5)), and a splash on the pillar's west face
  const smear = new PixelBuffer(TEX, Math.round(map.wallHeight * TEX));
  blob(smear, 30, 40, 14, 7, 5);
  for (const [x, len] of [[22, 20], [29, 31], [35, 14], [40, 24]] as const) smear.vline(x, 44, 44 + len, PAL.blood[3]!);
  const splash = new PixelBuffer(TEX, Math.round(map.wallHeight * TEX));
  blob(splash, 40, 46, 9, 12, 6);
  splash.vline(38, 56, 79, PAL.blood[3]!);
  splash.vline(44, 54, 70, PAL.blood[4]!);
  const decals: FpDecals = {
    floor,
    wall: new Map([
      [wallKey(4, 5, 'n'), smear],
      [wallKey(5, 2, 'w'), splash],
    ]),
  };
  return (hall = { map, decals });
}

export const CORE_TEST_CAMERA: FpCamera = { x: 1.2, y: 3.5, angle: FACING.e };

export interface CoreTestOptions {
  /** leave out billboards / points (lighting studies) */
  bare?: boolean;
  camera?: FpCamera;
}

/** The test hall at light-meter value `light` (0..100) and time `tMs`. */
export function coreTestScene(light: number, tMs = 0, opts: CoreTestOptions = {}): FpScene {
  const { map, decals } = coreTestHall();
  const camera = opts.camera ?? CORE_TEST_CAMERA;
  const sprites: FpBillboard[] = [];
  const lights: FpLight[] = [];
  const points: FpPoint[] = [];
  const hero = heroLight(light, camera, tMs);
  if (hero) lights.push(hero);

  // sconces follow the light meter (ART_DIRECTION §7): all burn at dim+, dimmer when shadowy, out when dark
  const burn = light >= 51 ? 1 : light >= 26 ? 0.6 : 0;
  const frame = Math.floor(tMs / 110) & 3;
  const sconces: { x: number; y: number; seed: number }[] = [
    { x: 3.55, y: 2.1, seed: 3 }, // north wall of the hall
    { x: 4.6, y: 4.9, seed: 5 }, // south wall
    { x: 9.9, y: 3.5, seed: 9 }, // far wall of the chamber behind the gate
  ];
  for (const s of sconces) {
    const d = Math.max(0.6, (s.x - camera.x) * Math.cos(camera.angle) + (s.y - camera.y) * Math.sin(camera.angle));
    // snap the authored size to the sconce's distance so it blits 1:1
    sprites.push({ sprite: debugSconce(FP_FOCAL / d, burn > 0, frame), x: s.x, y: s.y, z: 0.56 });
    if (burn > 0) {
      const l: FpLightEx = { x: s.x, y: s.y, z: 0.74, radius: 2.0 + 1.1 * burn, color: LIGHT.torch, intensity: 0.75 + 0.6 * burn, flicker: 0.14, seed: s.seed, falloff: 1.5 };
      lights.push(l);
    }
  }
  // a guttering candle in the chamber that never goes out
  sprites.push({ sprite: debugCandle(FP_FOCAL / 5.5), x: 6.7, y: 4.02 });
  lights.push({ x: 6.7, y: 4.02, z: 0.2, radius: 1.5, color: LIGHT.candle, intensity: 1.1, flicker: 0.2, seed: 21 });

  if (!opts.bare) {
    const tints = ['bone', 'bone', 'flesh', 'steel'] as const;
    for (let r = 0; r < 4; r++) {
      const p = ahead(camera, RANK_DIST[r]!, RANK_LANE[r]!);
      sprites.push({ sprite: debugFigure(RANK_PX_PER_UNIT[r]!, tints[r]!), x: p.x, y: p.y, actor: true, flipX: r % 2 === 1 });
    }
    // a burst of droplets off rank 1, with streaks, and embers over the north sconce
    const o = ahead(camera, RANK_DIST[0]! - 0.05, RANK_LANE[0]! + 0.12);
    for (let i = 0; i < 14; i++) {
      const a = noise3(i, 71) * 2.4 - 0.4;
      const sp = 0.1 + noise3(i, 72) * 0.28;
      const vx = Math.cos(a) * sp;
      const vz = Math.sin(a) * sp;
      points.push({ x: o.x - 0.02 * i * 0.2, y: o.y + vx, z: 0.52 + vz, color: i % 3 === 0 ? PAL.blood[6]! : PAL.blood[5]!, size: 2.6 + (i % 3), streak: [0, vx * 0.12, vz * 0.12 + 0.01] });
    }
    if (burn > 0) {
      for (let i = 0; i < 7; i++) {
        const rise = ((tMs / 1400 + noise3(i, 81)) % 1) * 0.45;
        points.push({ x: 3.55 + (noise3(i, 82) - 0.5) * 0.12, y: 2.12 + noise3(i, 83) * 0.06, z: 0.82 + rise, color: rise > 0.3 ? PAL.gold[3]! : PAL.gold[6]!, size: 2, emissive: true });
      }
    }
  }
  return { map, camera, sprites, points, lights, ambient: ambientFor(light), fog: FOG.ossuary, decals, tMs };
}

// ---- tall nave (wall height 2.5): vertical mapping of tile stacks, emissive glass, the cathedral fog --------------

let nave: FpMap | undefined;

export function coreTestNave(): FpMap {
  if (nave) return nave;
  nave = buildFpMap({
    rows: ['#########', '#.......#', 'W...P...W', '#.......#', 'W.......W', '#.......#', '#########'],
    legend: {
      '#': { wall: [debugBrick(), debugBrick(), debugCornice()] },
      W: { wall: [debugBrick(), debugWindow(), debugCornice()] },
      P: { wall: debugPillar() },
    },
    floor: debugFloor(),
    ceiling: debugCeiling(),
    wallHeight: 2.5,
  });
  const dark = addFlatMaterial(nave, debugFloorDark());
  for (let cy = 0; cy < nave.h; cy++) for (let cx = 0; cx < nave.w; cx++) if ((cx + cy) % 2 === 0) nave.floors[cy * nave.w + cx] = dark;
  return nave;
}

export function coreNaveScene(light: number, tMs = 0): FpScene {
  const map = coreTestNave();
  const camera: FpCamera = { x: 1.3, y: 3.5, angle: FACING.e + 0.5 };
  const lights: FpLight[] = [];
  const hero = heroLight(light, camera, tMs);
  if (hero) lights.push(hero);
  // the glass glows: a blood-red pool inside each window
  for (const [x, y] of [
    [8.0 - 0.15, 2.5],
    [8.0 - 0.15, 4.5],
    [1.15, 2.5],
    [1.15, 4.5],
  ] as const) {
    lights.push({ x, y, z: 1.5, radius: 2.6, color: LIGHT.blood, intensity: 0.9 });
  }
  const sprites: FpBillboard[] = [];
  const p = ahead(camera, RANK_DIST[1]!, 0.2);
  sprites.push({ sprite: debugFigure(RANK_PX_PER_UNIT[1]!, 'bone'), x: p.x, y: p.y, actor: true });
  return { map, camera, sprites, lights, ambient: ambientFor(light), fog: FOG.crimson_cathedral, tMs };
}

// ---- light study --------------------------------------------------------------------------------------------

/** The scene with every material replaced by flat mid stone: only the light bands, shadows and fog remain. */
let clayMaps: WeakMap<FpMap, FpMap> | undefined;
export function clayScene(scene: FpScene): FpScene {
  clayMaps ??= new WeakMap();
  let map = clayMaps.get(scene.map);
  if (!map) {
    const flat = (id: string, c: number): FpTexture => ({ id, buf: new PixelBuffer(TEX, TEX).clear(c) });
    const src = scene.map;
    const wall = flat('clay_wall', PAL.stone[6]!);
    const floor = flat('clay_floor', PAL.stone[6]!);
    const built = buildFpMap({ rows: ['#'], legend: { '#': { wall } }, floor, ceiling: floor, wallHeight: src.wallHeight, ceilingHeight: src.ceilingHeight });
    map = {
      ...src,
      walls: src.walls.map((m) => (m ? 1 : 0)),
      floors: src.floors.map((m) => (m ? 1 : 0)),
      ceilings: src.ceilings.map((m) => (m ? 1 : 0)),
      thin: new Uint16Array(src.thin.length),
      thinWalls: [],
      wallMaterials: built.wallMaterials,
      flatMaterials: built.flatMaterials,
    };
    clayMaps.set(scene.map, map);
  }
  const { decals: _decals, ...rest } = scene;
  return { ...rest, map, sprites: [], points: [] };
}

