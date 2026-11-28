// Battle in the Ossuary: four enemies by rank (RANK_DIST / RANK_LANE) in a pillared hall, the rank-1 soldier
// decapitated by the hero's longsword — the head in the air, the spray on the pier beside it running down the stone,
// old pools on the flags — under the battle HUD (turn order, plates on the projected heads, damage number, log).
//
// Time: the scene loops every LOOP ms; the blow lands at BLOW and t = 0 of the catalog is 140 ms after it, on the
// first smear frame of the swing (the blade still crossing the frame).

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

// north aisle, a row of piers, a two-cell nave (the camera stands in its north half), the south wall
const ROWS = [
  '#LBNLBNL#',
  '#...v...#',
  '#..P..P.#',
  '#..d..v.D',
  '#.......#',
  '#LBNBLNB#',
];

const halls = new Map<string, FpMap>();

export function ossuaryHallMap(band: FpLightBand = 'radiant'): FpMap {
  const rows = nicheRows(ROWS, band, { cx: 3, cy: 5 });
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
const T0 = BLOW + 140;
/** the swing starts this long before the blow (the smear frames are 200–400 ms into the clip) */
const SWING_LEAD = 150;

/** the earlier kill lies at rank-2 depth on the right, so its rank-2 sprite blits 1:1 */
const CORPSE = { x: BATTLE_CAMERA.x + RANK_DIST[1], y: 4.45 };

const LINEUP: readonly SceneEnemyId[] = ['skeleton_soldier', 'ghoul', 'skeleton_soldier', 'bone_rat_swarm'];
/**
 * The swarm is ~1.5 units wide with its tails: at RANK_LANE[3] (+0.28) it would lie behind the ghoul and run its
 * left end into the pier line, so it takes the open south half of the nave instead.
 */
const RANK4_LANE: Partial<Record<SceneEnemyId, number>> = { bone_rat_swarm: 0.8 };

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
  // a kill from earlier in the fight: the pool under the corpse on the right, a drag mark, spatter
  w.addDecal(0, { surface: 'floor', x: CORPSE.x, y: CORPSE.y, material: 'blood', amount: 900, durationMs: 1200, jitter: 5 });
  w.addDecal(0, { surface: 'floor', x: 2.5, y: 3.95, material: 'blood', amount: 160, durationMs: 0, jitter: 6 });
  w.addDecal(0, { surface: 'floor', x: 4.6, y: 3.6, material: 'ichor', amount: 260, durationMs: 400, jitter: 4 });
  // a hand-high smear with long runs on the south wall, and an older one on the far pier
  w.addDecal(0, { surface: { cx: 4, cy: 5, side: 'n' }, x: 30, y: 34, material: 'blood', amount: 420, durationMs: 900, jitter: 9 });
  w.addDecal(0, { surface: { cx: 3, cy: 5, side: 'n' }, x: 16, y: 44, material: 'blood', amount: 160, durationMs: 300, jitter: 6 });
  w.addDecal(0, { surface: { cx: 6, cy: 2, side: 'w' }, x: 36, y: 40, material: 'blood', amount: 200, durationMs: 500, jitter: 7 });
  w.addEvent(100, { seed: 5, origin: [CORPSE.x, CORPSE.y, 0.5], dir: [0.3, 1, 0.3], kind: 'fresh', amount: 50 });
  const f = w.at(5000);
  // keep copies: the world is only a means to get them
  const wall = new Map<string, PixelBuffer>();
  for (const [k, v] of f.decals.wall ?? []) wall.set(k, v.clone());
  oldWorld = { decals: { floor: f.decals.floor?.clone(), wall } };
  return oldWorld;
}

/** The decapitation: fx burst with the gib's launch tamed for a 1.25-unit vault (it must stay in frame). */
function decapitation(victim: { x: number; y: number }, neckZ: number, id: SceneEnemyId, blood: 'fresh' | 'undead'): GoreBurst {
  const b = goreBurst({ seed: 9, origin: [victim.x + 0.02, victim.y, neckZ], dir: [0.42, -1, 0.55], kind: blood, amount: 130, severed: 'head', gibSprite: sceneGib(id, 'head', 0, 0), spread: 0.55, speed: 2.8 });
  for (const p of b.particles) {
    if (p.kind !== 'gib') continue;
    p.vx = 0.25;
    p.vy = -1.25;
    p.vz = 1.15;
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
  const names = ['Skeleton Soldier', 'Ghoul', 'Skeleton Soldier', 'Bone Rat Swarm'];
  const plates: EnemyPlate[] = foes.map((f, r) => ({
    // the struck soldier's plate steps aside: what happens over its shoulders is the frame
    // … and the swarm's hangs over the half of it the ghoul does not hide
    x: f.plate.x + (r === 0 && struck ? 34 : r === 3 ? 22 : 0),
    y: f.plate.y,
    rank: r,
    name: names[r]!,
    hpFrac: r === 0 ? (struck ? 0 : 0.3) : [0, 0.85, 1, 0.6][r]!,
    parts: r === 0 ? { ...OK, head: struck ? 'severed' : 'hurt', torso: 'hurt', armL: 'mangled' } : r === 1 ? { ...OK, armR: 'hurt' } : { ...OK },
    statuses: r === 0 ? ['bleed', 'marked'] : r === 1 ? ['blight'] : r === 2 ? ['guard'] : [],
    intent: r === 0 ? undefined : r === 1 ? 'attack' : r === 2 ? 'defend' : 'attack',
    focused: r === 0,
  }));
  const neck = foes[0]!.at(0.86);
  return {
    turnOrder: [
      { kind: 'hero', hpFrac: 0.62 },
      { kind: 'ghoul', hpFrac: 0.85 },
      { kind: 'skeleton_soldier', hpFrac: struck ? 0 : 0.3 },
      { kind: 'bone_rat_swarm', hpFrac: 0.6 },
      { kind: 'skeleton_soldier', hpFrac: 1 },
      { kind: 'hero', hpFrac: 0.62 },
      { kind: 'ghoul', hpFrac: 0.85 },
    ],
    plates: stackPlates(plates),
    damageNumbers: struck
      ? [
          { x: neck.x + 16, y: neck.y - 4, value: 31, kind: 'crit', ageMs: clock - BLOW },
          ...(clock - BLOW > 240 ? [{ x: neck.x + 30, y: neck.y + 26, value: 6, kind: 'bleed' as const, ageMs: clock - BLOW - 240 }] : []),
        ]
      : [],
    hero: { hp: 34, maxHp: 55, essence: 12, maxEssence: 20, stress: 92, parts: { ...OK, torso: 'hurt', legL: 'mangled' }, eyes: ['intact', 'injured'] },
    belt: [{ id: 'blood_vial' }, 'bandage', { id: 'fire_bomb', rarity: 'magic' }, { id: 'holy_water', rarity: 'rare' }],
    scrolls: [
      { name: 'Pyre', charges: 2, maxCharges: 3, element: 'fire' },
      { name: 'Grave Chill', charges: 1, maxCharges: 2, element: 'frost', cooldown: 0.5 },
      { name: 'Hemoplague', charges: 0, maxCharges: 2, element: 'blood' },
    ],
    speed: 2,
    log: struck
      ? ['The ghoul rakes your thigh: 7. You are *bleeding*.', 'You set your feet and swing for the neck.', 'CRIT! Your longsword *takes its head*: *31*. Marrow dust and black ichor.']
      : ['The skeleton soldier raises its rusted blade.', 'The ghoul rakes your thigh: 7. You are *bleeding*.', 'You set your feet and swing for the neck.'],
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
  // the templar's torch is in the left hand: its pool falls on the pier and the soldier beside it
  if (light > 0) {
    const hand = ahead(BATTLE_CAMERA, 0.3, -0.4);
    const k = Math.min(1, light / 50);
    const torch: FpLightEx = { x: hand.x, y: hand.y, z: 0.5, radius: 1.4 + 1.6 * k, color: LIGHT.torch, intensity: 0.5 + 0.45 * k, flicker: 0.12, seed: 2, falloff: 1.3, shadow: false };
    st.lights.push(torch);
  }

  // fixtures: sconces on the far pier and the walls, candles in the aisle and at the door, the niches' stubs
  st.sconce(5.91, 2.5, 0.5, { seed: 3 });
  st.sconce(4.5, 4.91, 0.5, { seed: 5 });
  st.sconce(7.91, 2.2, 0.5, { seed: 7 });
  st.sconce(7.91, 4.5, 0.5, { seed: 8 });
  const t = ossuaryTex();
  if (map.rows![5]![3] === 'N') st.nicheGlow(3, 5, 'n', t.nicheFlame);
  if (map.rows![5]![6] === 'N') st.nicheGlow(6, 5, 'n', t.nicheFlame);
  st.fixture('candle_cluster', 5.2, 1.5, 0, { seed: 3, index: 0, guttering: true });
  st.fixture('candle_cluster', 7.55, 3.9, 0, { seed: 6, index: 1 });
  st.prop('bone_pile', 6.9, 4.68);
  st.fixture('skull_pile', 7.45, 1.45, 0, { seed: 2, index: 1 });
  st.prop('bone_pile', 4.5, 1.3, 0, { flipX: true });
  st.prop('coffin_upright', 6.1, 4.74, 0, { seed: 3 });
  st.prop('gibbet', 5.4, 4.3, map.wallHeight);
  st.prop('chain', 4.6, 2.2, map.wallHeight);

  // the enemies by rank; rank 1 loses its head at BLOW
  const states: FpEnemyState[] = [struck ? 'decapitated' : 'idle', 'idle', 'idle', 'idle'];
  const foes = LINEUP.map((id, r) => st.enemy(id, r as 0 | 1 | 2 | 3, states[r]!, { seed: r * 5 + 1, lane: RANK4_LANE[id] !== undefined && r === 3 ? RANK4_LANE[id] : undefined }));
  // the one that fell earlier
  const corpse = sceneEnemy('ghoul', 1, 'dead', 0);
  st.sprites.push({ sprite: corpse.sprite, x: CORPSE.x, y: CORPSE.y, actor: true, flipX: true });

  // gore
  const victim = foes[0]!;
  const live = liveGore(map, rankSpot(0), victim.height * 0.86, LINEUP[0]!, victim.blood).at(clock);
  st.gore(live, mergeDecals(oldStains(map).decals, live.decals, merged));

  st.fog({ x0: 2.5, y0: 1.2, x1: 7.5, y1: 4.8 }, 6, 33, { strength: 0.9 });

  const hands = handsOf({ origin: 'templar', light, tMs, main: { anim: 'attack', tMs: clock - (BLOW - SWING_LEAD) } });
  const hud = battleHud(light, clock, foes);
  return {
    scene: st.scene(FOG.ossuary),
    overlay(frame: PixelBuffer) {
      drawHands(frame, hands, handsTint(light));
      drawBattleHud(frame, hud);
    },
  };
}

export const BATTLE_SCENES: FpSceneDef[] = [
  {
    id: 'ossuary_battle_decapitation',
    label: 'battle vs 4 ranks: rank 1 decapitated ~200 ms ago (head gib, spray, blood running down the pier), longsword mid-swing, battle HUD with plates on the projected heads',
    animated: true,
    compose: (t) => battle(64, t),
  },
  { id: 'ossuary_battle_light10', label: 'the same fight at light 10 (dark): sconces out, one guttering candle, the actor light floor keeps the ranks readable', animated: true, compose: (t) => battle(10, t) },
];
