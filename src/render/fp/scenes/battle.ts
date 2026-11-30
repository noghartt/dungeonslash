// Battle in the Ossuary: four enemies fanned by rank (RANK_DIST / RANK_LANE) across a three-cell hall — the rank-1
// ghoul decapitated by the hero's longsword (the head arcing away, an arterial spray and mist in the air, the wall
// beside it taking the blood), a skeleton soldier at rank 2 with its sword arm already off (black ichor, the arm on
// the flags), another behind, the rat swarm at rank 4 — under the battle HUD (turn order, plates on the projected
// heads, damage number, a two-line log).
//
// Time: the scene loops every LOOP ms; the blow lands at BLOW and t = 0 of the catalog is 220 ms after it, inside
// the hit-stop that holds the sword on its strike frame (see swingTime).

import { onArtChange } from '../../v2/store';
import type { PixelBuffer } from '../../pixel/buffer';
import { LIGHT } from '../../pixel/light';
import { RANK_DIST, RANK_LANE, lightBand, type FpDecals, type FpLightBand } from '../types';
import { FACING, FOG, ahead, buildFpMap, isSolid, type FpCamera, type FpLightEx, type FpMap } from '../core';
import { GoreWorld, goreBurst, type GoreBurst } from '../fx';
import { drawBattleHud, type BattleHud, type EnemyPlate } from '../hud/battle';
import type { FpEnemyState } from '../actors';
import { ossuaryTex, sceneEnemy, sceneGib, type SceneEnemyId } from './assets';
import { nicheRows } from './corridor';
import { Stage, drawHands, handsOf, handsTint, mergeDecals, stackPlates, type StageEnemy } from './kit';
import type { ComposedScene, FpSceneDef } from './scene';

// a hall three cells wide (the camera stands in the middle row), two piers and the crypt door at its far end
const ROWS = [
  '##########',
  '#BLNBLBNL#',
  '#..d..P..#',
  '#....v...D',
  '#.....P..#',
  '#LNBLNBLB#',
  '##########',
];

const halls = new Map<string, FpMap>();
// assets v2 (ADR 0036): maps hold textures; another art set, other maps
onArtChange(() => halls.clear());

export function ossuaryHallMap(band: FpLightBand = 'radiant'): FpMap {
  const rows = nicheRows(ROWS, band, { cx: 2, cy: 5 });
  const key = rows.join('');
  let hall = halls.get(key);
  if (hall) return hall;
  const t = ossuaryTex();
  hall = buildFpMap({
    rows,
    legend: { '#': { wall: t.wall }, B: { wall: t.bones }, N: { wall: t.niche }, n: { wall: t.nicheDark }, L: { wall: t.loculi }, P: { wall: t.pillar }, D: { wall: t.door }, d: { floor: t.floorAlt }, v: { ceiling: t.ceilingAlt } },
    floor: t.floor,
    ceiling: t.ceiling,
    wallHeight: t.wallHeight,
  });
  halls.set(key, hall);
  return hall;
}

export const BATTLE_CAMERA: FpCamera = { x: 1.3, y: 3.5, angle: FACING.e };

const LOOP = 2600;
const BLOW = 300;
/** scene clock at catalog t = 0 */
const T0 = BLOW + 220;
/**
 * Time in the longsword's attack clip at scene clock `clock`: wind-up (clip 0–200 ms) before the blow, the blow on
 * the first strike frame, which is then HELD for a quarter of a second (a hit-stop on the crit: the blade stays
 * across the frame while the head leaves), then the rest of the clip at speed. Negative = not swinging yet.
 */
export function swingTime(clock: number): number {
  const c = clock - BLOW;
  if (c < 0) return 200 + c;
  if (c < HIT_STOP) return 200 + (c / HIT_STOP) * 99;
  return 300 + (c - HIT_STOP);
}
const HIT_STOP = 250;
/**
 * The main hand is pushed right so the blade clears rank 2 (the fan leaves the view model the right fifth of the
 * frame): a little at rest, further while the blade is up across the frame in the strike.
 */
const SWORD_REST: readonly [number, number] = [38, 10];
const SWORD_NUDGE: readonly [number, number] = [86, 4];
/** … and the torch hand down-left, off the rank-1 enemy */
const TORCH_NUDGE: readonly [number, number] = [-86, 46];

const LINEUP: readonly SceneEnemyId[] = ['ghoul', 'skeleton_soldier', 'skeleton_soldier', 'bone_rat_swarm'];
const NAMES = ['Ghoul', 'Skeleton Soldier', 'Skeleton Soldier', 'Bone Rat Swarm'];
/** where the ghoul's neck is (fraction of its standing height) */
const NECK = 0.86;

/** an earlier kill slumped by the south wall at rank-2 depth (its rank-2 sprite blits 1:1) */
const CORPSE = { x: BATTLE_CAMERA.x + RANK_DIST[1], y: 4.62 };

// ---- gore: the old stains of the room (simulated once) and the blow (replayed every loop) ----------------------

let oldWorld: { decals: FpDecals } | undefined;
let liveWorld: GoreWorld | undefined;
const merged: FpDecals = {};

function rankSpot(rank: number): { x: number; y: number } {
  return ahead(BATTLE_CAMERA, RANK_DIST[rank]!, RANK_LANE[rank]!);
}

function oldStains(map: FpMap): { decals: FpDecals } {
  if (oldWorld) return oldWorld;
  const w = new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => isSolid(map, cx, cy), map.wallHeight, 77);
  // a kill from earlier in the fight: the pool under the corpse by the south wall, the wall it was cut down against
  w.addDecal(0, { surface: 'floor', x: CORPSE.x, y: CORPSE.y - 0.1, material: 'blood', amount: 900, durationMs: 1200, jitter: 5 });
  w.addDecal(0, { surface: { cx: 3, cy: 5, side: 'n' }, x: 20, y: 30, material: 'blood', amount: 460, durationMs: 900, jitter: 9 });
  w.addDecal(0, { surface: { cx: 4, cy: 5, side: 'n' }, x: 44, y: 40, material: 'blood', amount: 200, durationMs: 400, jitter: 7 });
  w.addEvent(100, { seed: 5, origin: [CORPSE.x, CORPSE.y - 0.2, 0.55], dir: [0.3, 1, 0.3], kind: 'fresh', amount: 60 });
  // the rank-2 soldier's sword arm came off a turn ago: black ichor under it and where the arm lies
  const r2 = rankSpot(1);
  w.addDecal(0, { surface: 'floor', x: r2.x - 0.05, y: r2.y + 0.2, material: 'ichor', amount: 380, durationMs: 600, jitter: 4 });
  w.addDecal(0, { surface: 'floor', x: r2.x - 0.3, y: r2.y + 0.42, material: 'ichor', amount: 120, durationMs: 0, jitter: 3 });
  // spatter from the hero's own wounds near the camera
  w.addDecal(0, { surface: 'floor', x: 3.2, y: 3.6, material: 'blood', amount: 140, durationMs: 0, jitter: 7 });
  const f = w.at(5000);
  // keep copies: the world is only a means to get them
  const wall = new Map<string, PixelBuffer>();
  for (const [k, v] of f.decals.wall ?? []) wall.set(k, v.clone());
  oldWorld = { decals: { floor: f.decals.floor?.clone(), wall } };
  return oldWorld;
}

/**
 * The decapitation: an fx burst thrown left, forward and up (onto the north wall, in view beside the ghoul), with
 * the gib's launch tamed for a 1.25-unit vault so the head is still in frame a fifth of a second later.
 */
function decapitation(victim: { x: number; y: number }, neckZ: number, id: SceneEnemyId, blood: 'fresh' | 'undead'): GoreBurst {
  const b = goreBurst({ seed: 9, origin: [victim.x + 0.03, victim.y, neckZ], dir: [0.85, -1, 0.75], kind: blood, amount: 150, severed: 'head', gibSprite: sceneGib(id, 'head', 0, 0), spread: 0.6, speed: 2.9 });
  for (const p of b.particles) {
    if (p.kind !== 'gib') continue;
    p.vx = 0.3;
    p.vy = -0.95;
    p.vz = 1.5;
    p.spin = -8;
  }
  return b;
}

function liveGore(map: FpMap, victim: { x: number; y: number }, neckZ: number, id: SceneEnemyId, blood: 'fresh' | 'undead'): GoreWorld {
  if (liveWorld) return liveWorld;
  liveWorld = new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => isSolid(map, cx, cy), map.wallHeight, 31);
  liveWorld.addEvent(BLOW, decapitation(victim, neckZ, id, blood));
  return liveWorld;
}

// ---- the scene ---------------------------------------------------------------------------------------------------

const OK = { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'ok', legR: 'ok' } as const;

function battleHud(light: number, clock: number, foes: readonly StageEnemy[]): BattleHud {
  const struck = clock >= BLOW;
  const plates: EnemyPlate[] = foes.map((f, r) => ({
    // the struck ghoul's plate steps aside: what happens over its shoulders is the frame
    x: f.plate.x + (r === 0 && struck ? 50 : 0),
    y: f.plate.y,
    rank: r,
    name: NAMES[r]!,
    hpFrac: r === 0 ? (struck ? 0 : 0.3) : [0, 0.45, 1, 0.6][r]!,
    parts: r === 0 ? { ...OK, head: struck ? 'severed' : 'hurt', torso: 'hurt' } : r === 1 ? { ...OK, armR: 'severed', torso: 'hurt' } : { ...OK },
    statuses: r === 0 ? ['bleed', 'marked'] : r === 1 ? ['stun'] : r === 2 ? ['guard'] : [],
    intent: r === 0 ? undefined : r === 1 ? 'defend' : 'attack',
    focused: r === 0,
  }));
  const neck = foes[0]!.at(NECK);
  return {
    turnOrder: [
      { kind: 'hero', hpFrac: 0.62 },
      { kind: 'skeleton_soldier', hpFrac: 0.45 },
      { kind: 'ghoul', hpFrac: struck ? 0 : 0.3 },
      { kind: 'bone_rat_swarm', hpFrac: 0.6 },
      { kind: 'skeleton_soldier', hpFrac: 1 },
      { kind: 'hero', hpFrac: 0.62 },
      { kind: 'skeleton_soldier', hpFrac: 0.45 },
    ],
    plates: stackPlates(plates),
    damageNumbers: struck
      ? [
          { x: neck.x + 30, y: neck.y + 6, value: 31, kind: 'crit', ageMs: clock - BLOW },
          ...(clock - BLOW > 240 ? [{ x: neck.x + 42, y: neck.y + 36, value: 6, kind: 'bleed' as const, ageMs: clock - BLOW - 240 }] : []),
        ]
      : [],
    hero: { hp: 34, maxHp: 55, essence: 12, maxEssence: 20, stress: 92, parts: { ...OK, torso: 'hurt', legL: 'mangled' }, eyes: ['intact', 'injured'] },
    belt: [{ id: 'blood_vial', count: 3 }, 'bandage', { id: 'fire_bomb', count: 2, rarity: 'magic' }, { id: 'holy_water', rarity: 'rare' }],
    scrolls: [
      { name: 'Pyre', charges: 2, maxCharges: 3, element: 'fire' },
      { name: 'Grave Chill', charges: 1, maxCharges: 2, element: 'frost', cooldown: 0.5 },
      { name: 'Hemoplague', charges: 0, maxCharges: 2, element: 'blood' },
    ],
    speed: 2,
    // two short lines: the log strip sits over the enemies' shins, the less of it the better
    log: struck ? ['The ghoul rakes your thigh: *7*.', 'CRIT! Your longsword *takes its head*: *31*.'] : ['The ghoul rakes your thigh: *7*.', 'You swing for its neck.'],
    light,
    round: 3,
  };
}

function battle(light: number, tMs: number): ComposedScene {
  const map = ossuaryHallMap(lightBand(light));
  const clock = (((tMs + T0) % LOOP) + LOOP) % LOOP;
  const struck = clock >= BLOW;
  const st = new Stage(map, BATTLE_CAMERA, light, tMs);
  st.hero(LIGHT.torch, { power: 0.9, falloff: 1.0 });
  // the templar's torch is in the left hand: its pool falls on the wall and the ghoul beside it
  if (light > 0) {
    const hand = ahead(BATTLE_CAMERA, 0.3, -0.45);
    const k = Math.min(1, light / 50);
    const torch: FpLightEx = { x: hand.x, y: hand.y, z: 0.5, radius: 1.6 + 1.8 * k, color: LIGHT.torch, intensity: 0.55 + 0.5 * k, flicker: 0.12, seed: 2, falloff: 1.3, shadow: false };
    st.lights.push(torch);
  }

  // fixtures: a sconce on the south wall and on each pier, candles at the door, the niches' stubs
  st.sconce(5.0, 4.91, 0.5, { seed: 5 });
  st.sconce(5.91, 2.5, 0.5, { seed: 3 });
  st.sconce(5.91, 4.5, 0.5, { seed: 7 });
  const t = ossuaryTex();
  for (const [cx, cy, side] of [
    [3, 1, 's'],
    [2, 5, 'n'],
  ] as const) {
    if (map.rows![cy]![cx] === 'N') st.nicheGlow(cx, cy, side, t.nicheFlame);
  }
  st.fixture('candle_cluster', 8.5, 3.95, 0, { seed: 6, index: 1 });
  // candles on the flags behind the swarm: the rats read as shapes against their pool
  st.fixture('candle_cluster', 6.85, 3.72, 0, { seed: 4, index: 0, guttering: true, power: 1.3 });
  st.fixture('candle_cluster', 7.6, 2.3, 0, { seed: 3, index: 1, noLight: true });
  st.prop('bone_pile', 8.3, 4.6);
  st.prop('bone_pile', 7.5, 2.75, 0, { flipX: true });
  st.prop('coffin_upright', 8.75, 2.5, 0, { seed: 3 });
  st.prop('gibbet', 7.4, 4.35, map.wallHeight);
  st.prop('chain', 4.3, 4.6, map.wallHeight);

  // the fan: rank 1 loses its head at BLOW; the rank-2 soldier fights on one-armed
  const states: FpEnemyState[] = [struck ? 'decapitated' : 'idle', 'severed_arm', 'idle', 'idle'];
  const foes = LINEUP.map((id, r) => st.enemy(id, r as 0 | 1 | 2 | 3, states[r]!, { seed: r === 3 ? 5 : r * 5 + 1 }));
  // its arm on the flags in front of it, and the one that fell earlier by the wall
  const r2 = foes[1]!;
  st.sprites.push({ sprite: sceneGib('skeleton_soldier', 'arm', 1, 2), x: r2.x - 0.32, y: r2.y + 0.42, z: 0.035 });
  const corpse = sceneEnemy('ghoul', 1, 'dead', 0);
  st.sprites.push({ sprite: corpse.sprite, x: CORPSE.x, y: CORPSE.y, actor: true, flipX: true });

  // gore
  const victim = foes[0]!;
  const live = liveGore(map, rankSpot(0), victim.height * NECK, LINEUP[0]!, victim.blood).at(clock);
  st.gore(live, mergeDecals(oldStains(map).decals, live.decals, merged));

  st.fog({ x0: 3.5, y0: 2.2, x1: 8.5, y1: 4.8 }, 6, 33, { strength: 0.9 });

  const swing = swingTime(clock);
  const hands = handsOf({ origin: 'templar', light, tMs, main: swing >= 0 ? { anim: 'attack', tMs: swing } : undefined });
  // the nudge follows the clip: full while the blade is up in the strike, none once the hand is back at rest
  const k = swing < 0 || swing >= 600 ? 0 : swing < 400 ? 1 : (600 - swing) / 200;
  const hud = battleHud(light, clock, foes);
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame: PixelBuffer) {
      const sword: [number, number] = [Math.round(SWORD_REST[0] + (SWORD_NUDGE[0] - SWORD_REST[0]) * k), Math.round(SWORD_REST[1] + (SWORD_NUDGE[1] - SWORD_REST[1]) * k)];
      drawHands(frame, hands, handsTint(light), [TORCH_NUDGE, sword]);
      drawBattleHud(frame, hud);
    },
  };
}

export const BATTLE_SCENES: FpSceneDef[] = [
  {
    id: 'ossuary_battle_decapitation',
    label: 'battle vs 4 ranks in a fan: the rank-1 ghoul decapitated 220 ms ago (head gib, arterial spray and mist, blood on the wall), a one-armed skeleton at rank 2 (ichor), longsword mid-swing, battle HUD with plates on the projected heads',
    animated: true,
    compose: (t) => battle(64, t),
  },
  { id: 'ossuary_battle_light10', label: 'the same fight at light 10 (dark): sconces out, one guttering candle, the actor light floor keeps the ranks readable', animated: true, compose: (t) => battle(10, t) },
];
