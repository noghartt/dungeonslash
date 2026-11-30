// The Crimson Cathedral: a tall nave (wall height from the texture set, 2.5–3) with pews, blood-red lancets, banners,
// hooks on chains, a blood channel down the aisle and the altar at the east end — as an exploration frame with the
// vicar at the altar, and as the boss fight against his beast form.

import { onArtChange } from '../../v2/store';
import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { TEX, type FpDecals } from '../types';
import { FACING, FOG, ahead, buildFpMap, fpCells, isSolid, type FpCamera, type FpLightEx, type FpMap } from '../core';
import { GoreWorld, goreBurst } from '../fx';
import { drawBattleHud, type BattleHud } from '../hud/battle';
import { drawExplorationHud } from '../hud/exploration';
import { cathedralTex, sceneGib } from './assets';
import { explorationHud } from './corridor';
import { hookChain } from './dressing';
import { Stage, drawHands, handsOf, handsTint, mergeDecals, muzzleLight, type StageEnemy } from './kit';
import type { ComposedScene, FpSceneDef } from './scene';

// The nave runs east: rows 2–4 are the nave (3 wide; marble aisle with the blood channel, flagstones under the pews,
// a marble dais before the altar), W = a window bay, b / h = banner and hook bays, A = the apse wall. It is
// kept short on purpose: the apse wall stands 6.4 cells from the camera so it fills the frame's height, and the
// vicar at the altar steps is exactly at rank-4 distance (his sprite blits 1:1).
const ROWS = [
  '#########',
  '####WbWh#',
  '#ssssss.P',
  '#cccccc.A',
  '#ssssss.P',
  '####WhWb#',
  '#########',
];
const NAVE_Y = 3.5;
const CAMERA_X = 1.6;
/** the altar stands just behind the rank-4 spot */
const ALTAR_X = CAMERA_X + 5.5;

let nave: FpMap | undefined;
let naveDecals: FpDecals | undefined;
// assets v2 (ADR 0036): maps hold textures; another art set, another map
onArtChange(() => {
  nave = undefined;
});

export function cathedralNaveMap(): FpMap {
  if (nave) return nave;
  const t = cathedralTex();
  nave = buildFpMap({
    rows: ROWS,
    legend: {
      '#': { wall: t.wall },
      W: { wall: t.window },
      b: { wall: t.banners },
      h: { wall: t.hooks },
      A: { wall: t.apse },
      P: { wall: t.column },
      c: { floor: t.channel },
      s: { floor: t.floorPlain },
    },
    floor: t.floor,
    ceiling: t.ceiling,
    wallHeight: t.wallHeight,
  });
  return nave;
}

/** What has slopped over the lip of the blood channel, and the drain brimming before the altar steps. */
function channelDecals(map: FpMap): FpDecals {
  if (naveDecals) return naveDecals;
  const b = new PixelBuffer(map.w * TEX, map.h * TEX);
  const y0 = Math.round(NAVE_Y * TEX);
  const BL = PAL.blood;
  const S = PAL.stone;
  for (let x = Math.round(1.2 * TEX); x < 7 * TEX; x++) {
    if (hash3(x >> 3, 1, 9) % 6 !== 0) continue;
    const side = hash3(x >> 3, 3, 9) & 1 ? 1 : -1;
    const len = 3 + (hash3(x >> 3, 2, 9) % 12);
    for (let k = 6; k < 6 + len; k++) b.set(x + (hash3(x, k, 3) % 3) - 1, y0 + side * k, BL[2 + (k % 2)]!);
  }
  // the drain: a dark grated square brimming over, in the cell before the altar
  const dx = Math.round(7.5 * TEX);
  for (let yy = -10; yy <= 10; yy++) {
    for (let xx = -10; xx <= 10; xx++) {
      const edge = Math.abs(xx) === 10 || Math.abs(yy) === 10;
      b.set(dx + xx - 20, y0 + yy, edge ? S[7]! : (xx + yy) % 4 === 0 || xx % 5 === 0 ? S[1]! : Math.abs(xx) + Math.abs(yy) < 12 ? BL[4]! : BL[2]!);
    }
  }
  naveDecals = { floor: b };
  return naveDecals;
}

/** Everything that stands in the nave whatever happens in it (glass light, pews, the altar, hooks, the censer). */
function dressNave(st: Stage, o: { pews?: readonly number[]; hooks?: boolean } = {}): void {
  const map = st.map;
  const H = map.wallHeight;
  // the glass: a blood-red pool inside every lancet (the north ones lean violet)
  for (const w of fpCells(map, 'W')) {
    const north = w.cy < 3;
    const l: FpLightEx = { x: w.x, y: north ? w.cy + 1.24 : w.cy - 0.24, z: 1.7, radius: 2.5, color: north ? [0.8, 0.35, 0.75] : LIGHT.blood, intensity: 0.65, falloff: 1.5 };
    st.lights.push(l);
  }
  // the rose over the altar
  const rose: FpLightEx = { x: 7.76, y: NAVE_Y, z: 2.2, radius: 3.2, color: LIGHT.blood, intensity: 0.75, falloff: 1.4 };
  st.lights.push(rose);
  // pews in rows either side of the aisle
  for (const d of o.pews ?? [2.25, 3.15]) {
    const x = CAMERA_X + d;
    st.prop('pew', x, NAVE_Y - 0.93);
    st.prop('pew', x, NAVE_Y + 0.93);
  }
  // the altar under the rose with its own candles, candelabra at its corners, banners on the piers behind it
  st.fixture('altar', ALTAR_X, NAVE_Y, 0, { seed: 4, index: 0, guttering: true, power: 1.2 });
  st.fixture('candelabra', ALTAR_X - 0.25, NAVE_Y - 1.12, 0, { seed: 2, index: 0, power: 1.2 });
  st.fixture('candelabra', ALTAR_X - 0.25, NAVE_Y + 1.12, 0, { seed: 3, index: 1, power: 1.2 });
  st.prop('banner', 7.95, 2.5, 2.55);
  st.prop('banner', 7.95, 4.5, 2.55);
  // from the vault: the censer over the aisle and flagellant hooks, on long chains
  const hang = (id: 'censer' | 'hook' | 'chain', x: number, y: number, bottom: number): void => {
    const len = Math.round((H - bottom) * 100);
    st.put((ppu) => hookChain(ppu, len, 1, false), x, y, H);
    st.prop(id, x, y, bottom + 0.01);
  };
  hang('censer', CAMERA_X + 3.3, NAVE_Y + 0.05, 1.9);
  const ember: FpLightEx = { x: CAMERA_X + 3.3, y: NAVE_Y, z: 1.3, radius: 1.5, color: LIGHT.torch, intensity: 0.9, flicker: 0.1, seed: 6, falloff: 1.5 };
  st.lights.push(ember);
  if (o.hooks !== false) {
    hang('hook', CAMERA_X + 2.5, NAVE_Y - 0.62, 1.55);
    hang('hook', CAMERA_X + 3.9, NAVE_Y + 0.7, 1.75);
    hang('hook', CAMERA_X + 4.8, NAVE_Y - 0.85, 1.95);
    hang('hook', CAMERA_X + 5.3, NAVE_Y + 1.0, 1.7);
  }
}

/** the gaze lifted a little: a nave is read upward (glass, rose, vault) */
const NAVE_CAMERA: FpCamera = { x: CAMERA_X, y: NAVE_Y, angle: FACING.e, horizon: 158 };

function cathedralNave(tMs: number): ComposedScene {
  const light = 58;
  const map = cathedralNaveMap();
  const st = new Stage(map, NAVE_CAMERA, light, tMs, { dungeon: 'crimson_cathedral' });
  st.hero(LIGHT.torch, { power: 0.6 });
  dressNave(st);
  // the vicar keeps his altar: at rank-4 distance on the axis
  st.enemy('vicar_sanguis', 3, 'idle', { lane: 0, seed: 2 });
  st.decals = channelDecals(map);
  st.fog({ x0: 3, y0: 2.2, x1: 7.6, y1: 4.8 }, 7, 81, { z: 0.24, strength: 1.1 });
  const hands = handsOf({ origin: 'hunter', light, tMs });
  return {
    scene: st.scene(FOG.crimson_cathedral),
    overlay(frame) {
      drawHands(frame, hands, handsTint(light));
      drawExplorationHud(frame, { ...explorationHud(light, 'CRIMSON CATHEDRAL'), depth: 5, offHand: 'flintlock_pistol' });
    },
  };
}

// ---- boss fight ---------------------------------------------------------------------------------------------------

/** The same spot, the gaze tipped up at the beast that fills the aisle two cells ahead, the altar behind it. */
const BOSS_CAMERA: FpCamera = { x: CAMERA_X, y: NAVE_Y, angle: FACING.e, horizon: 172 };
const BOSS_LOOP = 2400;
/** world-sim clock at catalog t = 0: the arm came off at ARM, the pistol fires at SHOT */
const ARM = 400;
const SHOT = ARM + 180;
const BOSS_T0 = SHOT + 70;

let bossGore: GoreWorld | undefined;
const bossMerged: FpDecals = {};

function bossWorld(map: FpMap, beast: { x: number; y: number }): GoreWorld {
  if (bossGore) return bossGore;
  const w = new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => isSolid(map, cx, cy), map.wallHeight, 91);
  // the sword takes the arm at the shoulder: it spins away to the right while the stump pumps
  const cut = goreBurst({ seed: 4, origin: [beast.x - 0.1, beast.y + 0.34, 1.04], dir: [-0.3, 1, 0.3], kind: 'fresh', amount: 84, severed: 'arm', gibSprite: sceneGib('vicar_sanguis_beast', 'arm', 0, 0), speed: 2.3 });
  for (const p of cut.particles) {
    if (p.kind !== 'gib') continue;
    // tamed launch: it has to be in frame a quarter of a second later
    p.vx = -0.35;
    p.vy = 1.5;
    p.vz = 0.75;
    p.spin = 7;
  }
  w.addEvent(ARM, cut);
  // the ball strikes the chest
  w.addEvent(SHOT + 30, { seed: 12, origin: [beast.x - 0.14, beast.y - 0.1, 0.98], dir: [-1, -0.25, 0.3], kind: 'fresh', amount: 46, spread: 0.7, speed: 2.6 });
  // what the fight has already cost: pools under it and across the marble
  w.addDecal(0, { surface: 'floor', x: beast.x - 0.25, y: beast.y + 0.3, material: 'blood', amount: 700, durationMs: 500, jitter: 6 });
  w.addDecal(0, { surface: 'floor', x: beast.x - 0.9, y: beast.y - 0.5, material: 'blood', amount: 260, durationMs: 0, jitter: 5 });
  bossGore = w;
  return w;
}

const OK = { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' } as const;

function bossHud(light: number, clock: number, beast: StageEnemy, cultist: StageEnemy): BattleHud {
  const shot = clock >= SHOT;
  const cut = clock >= ARM;
  const chest = beast.at(0.66, -0.1);
  return {
    turnOrder: [
      { kind: 'hero', hpFrac: 0.41 },
      { kind: 'vicar_beast', hpFrac: 0.46 },
      { kind: 'blood_cultist', hpFrac: 0.7 },
      { kind: 'hero', hpFrac: 0.41 },
      { kind: 'vicar_beast', hpFrac: 0.46 },
      { kind: 'blood_cultist', hpFrac: 0.7 },
    ],
    plates: [
      { x: beast.plate.x - 118, y: 62, rank: 0, name: 'Vicar Sanguis', hpFrac: shot ? 0.46 : 0.52, parts: { ...OK, armL: cut ? 'severed' : 'hurt', torso: 'hurt', head: 'hurt' }, statuses: ['bleed', 'frenzy', 'marked'], intent: 'attack', focused: true },
      { x: cultist.plate.x, y: cultist.plate.y, rank: 2, name: 'Blood Cultist', hpFrac: 0.7, parts: { ...OK }, statuses: ['hallowed'], intent: 'buff' },
    ],
    damageNumbers: shot
      ? [
          { x: chest.x, y: chest.y, value: 19, kind: 'pierce', ageMs: clock - SHOT },
          { x: chest.x + 44, y: chest.y - 24, value: 8, kind: 'bleed', ageMs: Math.max(0, clock - SHOT + 200) },
        ]
      : [{ x: chest.x + 44, y: chest.y - 24, value: 8, kind: 'bleed', ageMs: 300 }],
    hero: { hp: 22, maxHp: 55, essence: 6, maxEssence: 20, stress: 141, parts: { ...OK, torso: 'mangled', armL: 'hurt' }, eyes: ['intact', 'intact'] },
    belt: [{ id: 'blood_vial' }, null, { id: 'fire_bomb', rarity: 'magic' }, { id: 'holy_water', rarity: 'rare' }],
    scrolls: [
      { name: 'Pyre', charges: 0, maxCharges: 3, element: 'fire' },
      { name: 'Grave Chill', charges: 1, maxCharges: 2, element: 'frost' },
      { name: 'Hemoplague', charges: 1, maxCharges: 2, element: 'blood', cooldown: 0.3 },
    ],
    speed: 1,
    log: shot
      ? ['Your longsword *shears off* its left arm. It does not slow.', 'The cultist opens a vein: the Vicar is *hallowed*.', 'You fire the flintlock into its chest: *19*. The beast *howls*.']
      : ['The Vicar *sheds his skin*. Something older stands up in it.', 'Your longsword *shears off* its left arm. It does not slow.', 'The cultist opens a vein: the Vicar is *hallowed*.'],
    light,
    round: 7,
  };
}

function cathedralBattle(tMs: number): ComposedScene {
  const light = 34;
  const map = cathedralNaveMap();
  const clock = (((tMs + BOSS_T0) % BOSS_LOOP) + BOSS_LOOP) % BOSS_LOOP;
  const st = new Stage(map, BOSS_CAMERA, light, tMs, { dungeon: 'crimson_cathedral' });
  const hands = handsOf({
    origin: 'hunter',
    light,
    tMs,
    main: { anim: 'attack', tMs: clock - (ARM - 220) },
    off: { anim: clock >= SHOT ? 'shoot' : 'idle', tMs: clock >= SHOT ? clock - SHOT : tMs },
  });
  st.hero(LIGHT.torch, { power: 0.75 });
  const flash = muzzleLight(hands, BOSS_CAMERA);
  if (flash) st.lights.push(flash);
  dressNave(st, { pews: [3.05, 3.95] });

  // the arm is off from ARM on (no `hit` clip: its flash frames would hide the wound the frame is about)
  const beast = st.enemy('vicar_sanguis_beast', 0, clock >= ARM ? 'severed_arm' : 'idle', { seed: 1 });
  const cultist = st.enemy('blood_cultist', 2, 'idle', { lane: -1.05, seed: 4 });

  const spot = ahead(BOSS_CAMERA, 2, 0);
  const live = bossWorld(map, spot).at(clock);
  st.gore(live, mergeDecals(channelDecals(map), live.decals, bossMerged));
  st.fog({ x0: 3.4, y0: 2.2, x1: 7.6, y1: 4.8 }, 6, 91, { z: 0.26, strength: 1.1 });

  const hud = bossHud(light, clock, beast, cultist);
  return {
    scene: st.scene(FOG.crimson_cathedral),
    overlay(frame) {
      drawHands(frame, hands, handsTint(flash ? 100 : light));
      drawBattleHud(frame, hud);
    },
  };
}

export const CATHEDRAL_SCENES: FpSceneDef[] = [
  { id: 'cathedral_nave', label: 'Crimson Cathedral nave: pews, blood-red lancets and their pools, banners, hooks on chains, the blood channel, the vicar at the altar', animated: true, compose: cathedralNave },
  { id: 'cathedral_battle_vicar', label: 'boss: Vicar Sanguis (beast form, size 2, at 2.0) with a blood cultist; severed arm, the flintlock firing (the muzzle flash lights the nave), battle HUD', animated: true, compose: cathedralBattle },
];
