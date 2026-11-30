import { describe, expect, it } from 'vitest';
import { getDungeon } from '../../../data/dungeons';
import { CREATURES, DUNGEONS, ROOM_TYPES } from '../../../data/ids';
import { getItemBase } from '../../../data/items';
import { seedRng } from '../../../core/rng';
import { createCombat } from '../../../sim/combat';
import { newGame } from '../../../sim/run';
import type { Hero, ItemInstance } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette } from '../../pixel/palette';
import { project } from '../../fp/core';
import { FP_FOCAL, RANK_DIST } from '../../fp/types';
import { PRISTINE, billboardOf, enemyBlood, enemyBody, enemyCentred, enemyClip, enemyDistance, enemyFace, enemyGib, enemyHeight, enemyPoseOf, enemySprite, partAnchor } from './actors';
import { applyMind, edgePulse, mindOf, mindSway } from './common';
import { EffectLayer, SPELL_IMPACT_MS, SPELL_RELEASE_MS, flightMs, hitEffect, spellEffect, statusEffect } from './effects';
import { BATTLE_DECK_TOP, GAME_H, GAME_HORIZON, GAME_W, GameFrame, ROOM_HORIZON } from './frame';
import { addHeroLight, clipRuns, drawHeroView, heroAction, heroClip, heroLookOf, heroView, viewLight } from './hero';
import { composeGamePreview } from './preview';
import { placeCamera, placeFog, placeGore, placeKey, placeMap, placeOf, stagePlace, type PlaceSpec } from './place';
import { creatureWarmSteps, creaturesOf, dungeonWarmSteps, heroWarmSteps, placeWarmSteps, splitWarm } from './warmup';

function heroOf(origin: 'templar' | 'hunter' | 'occultist' | 'gravedigger' = 'templar'): Hero {
  const hero = newGame({ seed: 7, origin, name: 'Test' }).hero;
  if (!hero) throw new Error('no hero');
  return hero;
}

const item = (baseId: string): ItemInstance => ({ id: `t_${baseId}`, baseId: getItemBase(baseId as never).id, ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false });

const spec = (over: Partial<PlaceSpec> = {}): PlaceSpec => ({ dungeon: 'ossuary', roomType: 'combat', depth: 1, variant: 0, seed: 11, lane: true, ...over });

describe('game frame', () => {
  it('is the stage size, with the horizon a little below the middle', () => {
    expect([GAME_W, GAME_H]).toEqual([640, 360]);
    expect(GAME_HORIZON).toBeGreaterThan(GAME_H / 2 - 20);
    expect(GAME_HORIZON).toBeLessThan(GAME_H / 2 + 20);
  });

  it('the room view sits lower than the fight\'s', () => {
    expect(ROOM_HORIZON).toBeGreaterThan(GAME_HORIZON);
    expect(BATTLE_DECK_TOP).toBeGreaterThan(GAME_HORIZON + 100);
  });
});

describe('places', () => {
  it('every dungeon and room type stages a frame: on the palette, with a free lane for the battle fan', () => {
    const frame = new GameFrame();
    for (const dungeon of DUNGEONS) {
      for (const roomType of ROOM_TYPES) {
        const p = spec({ dungeon, roomType, seed: 3 + roomType.length, lane: roomType === 'combat' || roomType === 'elite' || roomType === 'boss' });
        const st = stagePlace(p, 70, 0);
        expect(st.map).toBe(placeMap(p));
        expect(st.camera.cx).toBe(GAME_W / 2);
        expect(st.camera.horizon).toBe(GAME_HORIZON);
        // no dressing in the lane of a fight room (RANK_DIST / RANK_LANE and a step to either side)
        if (roomType === 'combat' || roomType === 'elite' || roomType === 'boss') {
          const cam = placeCamera(p);
          for (const b of st.sprites) {
            if ((b.z ?? 0) > 0.45 || b.alpha !== undefined) continue; // hanging things and fog wisps
            if (Math.max(b.sprite.ox, b.sprite.buf.w - b.sprite.ox) / b.sprite.pxPerUnit >= 1.2) continue; // an arch across the hall
            const ahead = b.x - cam.x;
            const side = Math.abs(b.y - cam.y);
            expect(ahead < 5.2 && side < 0.95, `${dungeon}/${roomType}: a prop at ${b.x.toFixed(2)},${b.y.toFixed(2)}`).toBe(false);
          }
        }
        if (roomType === 'combat' || roomType === 'treasure') {
          const out = frame.render(st.scene(placeFog(p)));
          let bad = 0;
          for (let i = 0; i < out.data.length; i += 97) if (!isOnPalette(out.data[i]!)) bad++;
          expect(bad, `${dungeon}/${roomType}`).toBe(0);
        }
      }
    }
  });

  it('the same spec gives the same staging; room types differ', () => {
    const a = stagePlace(spec(), 70, 500);
    const b = stagePlace(spec(), 70, 500);
    expect(b.sprites.length).toBe(a.sprites.length);
    expect(b.lights).toEqual(a.lights);
    expect(placeMap(spec({ roomType: 'treasure', lane: false }))).not.toBe(placeMap(spec()));
    expect(placeMap(spec())).toBe(placeMap(spec()));
    expect(placeMap(spec({ dungeon: 'crimson_cathedral' }))).not.toBe(placeMap(spec()));
    expect(placeKey(spec({ opened: true }))).not.toBe(placeKey(spec()));
  });

  it('old blood in a place follows the gore setting', () => {
    const cleared = spec({ cleared: true });
    expect(placeGore(cleared)).toBeGreaterThan(0);
    expect(placeGore(cleared, 'off')).toBe(0);
    expect(placeGore(cleared, 'reduced')).toBeLessThan(placeGore(cleared, 'full'));
    expect(placeGore(spec(), 'full')).toBe(0);
    expect(placeGore(spec(), 'off', 1)).toBe(0);
    const stained = (level: 'off' | 'full'): number => {
      const floor = stagePlace(cleared, 60, 0, { goreLevel: level }).decals?.floor;
      return floor ? floor.data.reduce((k, c) => k + (PAL.blood.includes(c) ? 1 : 0), 0) : 0;
    };
    expect(stained('full')).toBeGreaterThan(0);
    expect(stained('off')).toBe(0);
  });

  it("the atlas's stand-in hero light is not in the stage (the scene adds the hero's own)", () => {
    const st = stagePlace(spec(), 70, 0);
    for (const l of st.lights) expect(Math.hypot(l.x - st.camera.x, l.y - st.camera.y)).toBeGreaterThan(0.5);
  });

  it('the light band puts fixtures out', () => {
    const bright = stagePlace(spec(), 90, 0);
    const dark = stagePlace(spec(), 5, 0);
    expect(dark.lights.length).toBeLessThan(bright.lights.length);
  });

  it('placeOf follows the run: dungeon, room type and the room\'s own state', () => {
    const s = newGame({ seed: 5, origin: 'templar' });
    expect(placeOf(s).dungeon).toBe('ossuary');
    expect(placeOf(s, 'boss').roomType).toBe('boss');
    s.run = { dungeon: 'crimson_cathedral', depth: 2, seed: 9, room: { nodeId: 'n', type: 'treasure', seed: 4, variant: 1, phase: 'prompt', detail: { type: 'treasure', eventId: 'e', locked: false, mimic: false, mimicRevealed: false, opened: true }, prompt: null, combat: null, loot: null, log: [] } } as never;
    const p = placeOf(s);
    expect(p).toMatchObject({ dungeon: 'crimson_cathedral', depth: 2, roomType: 'treasure', seed: 4, variant: 1, opened: true, lane: false });
  });
});

describe('enemy billboards', () => {
  const part = (id: string, condition: 'ok' | 'mangled' | 'severed', hp = condition === 'ok' ? 5 : 0) => ({ id, condition, hp, maxHp: 5 }) as never;

  it('every creature of the sim renders at all four ranks, authored for its distance', () => {
    for (const id of CREATURES) {
      for (const rank of [1, 2, 3, 4]) {
        const s = enemySprite(id, { rank, pose: 'idle', tMs: 0 });
        expect(s.buf.w, `${id} rank ${rank}`).toBeGreaterThan(4);
        // 1:1 on screen at its slot
        expect(s.pxPerUnit).toBeCloseTo(FP_FOCAL / enemyDistance(id, rank), 3);
      }
      expect(enemyHeight(id)).toBeGreaterThan(0.1);
      expect(['fresh', 'undead']).toContain(enemyBlood(id, []));
    }
    // no creature: the fallback billboard, not a crash
    expect(enemySprite(undefined, { rank: 1, pose: 'idle', tMs: 0 }).buf.w).toBeGreaterThan(4);
  }, 60000);

  it('a boss form with its own billboard resolves to it', () => {
    expect(billboardOf('vicar_sanguis', 'beast')).toBe('vicar_sanguis_beast');
    expect(billboardOf('vicar_sanguis')).toBe('vicar_sanguis');
    expect(billboardOf('ghoul', 'nonsense')).toBe('ghoul');
    expect(billboardOf('no_such_creature')).toBe('skeleton_soldier');
    expect(enemySprite('no_such_creature', { rank: 2, pose: 'idle', tMs: 0 }).buf.w).toBeGreaterThan(4);
    expect(enemyHeight('vicar_sanguis', 'beast')).toBeGreaterThan(enemyHeight('vicar_sanguis'));
    // the beast fills the frame: it stands on the axis, nearer than its rank
    expect(enemyCentred('vicar_sanguis', 1, 'beast')).toBe(true);
    expect(enemyCentred('ghoul', 1)).toBe(false);
  });

  it('the Drowned Abbey (ADR 0029): every creature the sim fields is drawn by its own billboard, in every pose, as wounded as the sim makes it', () => {
    const px = (s: { buf: PixelBuffer }): string => `${s.buf.w}x${s.buf.h}:${s.buf.data.reduce((k, c) => (k * 31 + c) >>> 0, 7)}`;
    const abbey = getDungeon('drowned_abbey');
    const ids = [...abbey.enemies, ...abbey.elites, ...abbey.bosses];
    expect(ids.sort()).toEqual(['abyssal_priest', 'drowned_monk', 'eel_horror', 'fishman', 'tidebound_abbess']);
    const state = newGame({ seed: 5, origin: 'templar', name: 'Test' });
    for (const id of ids) {
      // its own art, not the stand-in a creature unknown to the registry gets
      expect(billboardOf(id), id).toBe(id);
      const combat = createCombat(state.hero!, { enemies: [{ id, rank: 1, level: 1 }] }, { seed: 3, light: 80, dungeon: 'drowned_abbey', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true }, { rng: seedRng(3), ids: state.ids });
      const c = combat.combatants.find((x) => x.defId === id)!;
      const body = { parts: c.parts, statuses: c.statuses, hp: c.hp, maxHp: c.maxHp };
      const whole = px(enemySprite(id, { rank: c.rank, pose: 'idle', tMs: 0, body }));
      expect(whole, id).toBe(px(enemySprite(id, { rank: c.rank, pose: 'idle', tMs: 0, body: PRISTINE })));
      for (const pose of ['idle', 'attack', 'cast', 'hit', 'block', 'dodge', 'dying', 'dead'] as const) {
        const clip = enemyClip(id, pose);
        expect(clip.frames, `${id} ${pose}`).toBeGreaterThan(0);
        for (const rank of [1, 2, 3, 4]) {
          const sprite = enemySprite(id, { rank, pose, tMs: clip.impactMs || 300, body });
          expect(sprite.buf.w, `${id} ${pose} rank ${rank}`).toBeGreaterThan(8);
          expect(sprite.buf.data.every((col) => isOnPalette(col)), `${id} ${pose} rank ${rank} palette`).toBe(true);
        }
      }
      // every part the sim can ruin changes the picture, and has a place for blood and numbers
      for (const p of c.parts) {
        const anchor = partAnchor(id, c.rank, p.id);
        expect(Number.isFinite(anchor.right) && anchor.up > 0, `${id} ${p.id} anchor`).toBe(true);
        if (p.vital && p.id !== 'head') continue;
        const ruined = c.parts.map((q) => (q.id === p.id ? { ...q, hp: 0, condition: 'severed' as const } : q));
        expect(px(enemySprite(id, { rank: 1, pose: 'idle', tMs: 0, body: { ...body, parts: ruined, hp: c.hp - p.hp } })), `${id} without ${p.id}`).not.toBe(whole);
        if (p.severable) expect(enemyGib(id, p.id, 1, 2), `${id} ${p.id} gib`).not.toBeNull();
      }
      const face = enemyFace(id, 16);
      expect(face.data.filter((col) => col >>> 24 !== 0).length, `${id} face`).toBeGreaterThan(40);
    }
    // the Abbess fills two ranks: she stands on the axis, nearer than her rank, in every phase the sim gives her
    expect(enemyCentred('tidebound_abbess', 1)).toBe(true);
    for (const form of ['high_tide', 'pearl', 'deluge']) {
      expect(billboardOf('tidebound_abbess', form)).toBe('tidebound_abbess');
      expect(enemyCentred('tidebound_abbess', 1, form)).toBe(true);
      expect(enemySprite('tidebound_abbess', { rank: 1, pose: 'cast', tMs: 300, form }).buf.w).toBeGreaterThan(40);
    }
    expect(enemyCentred('eel_horror', 1)).toBe(false);
    // what they bleed: the drowned leak brine (the fx layer's dark ichor), the living spray red
    expect(enemyBlood('drowned_monk')).toBe('undead');
    expect(enemyBlood('tidebound_abbess')).toBe('undead');
    expect(enemyBlood('fishman')).toBe('fresh');
    expect(enemyBlood('eel_horror')).toBe('fresh');
  }, 120000);

  it('nearer ranks are bigger', () => {
    const h = [1, 2, 3, 4].map((rank) => enemySprite('ghoul', { rank, pose: 'idle', tMs: 0 }).buf.h);
    expect(h[0]!).toBeGreaterThan(h[1]!);
    expect(h[1]!).toBeGreaterThan(h[2]!);
    expect(h[2]!).toBeGreaterThan(h[3]!);
    expect(enemyDistance('ghoul', 1)).toBe(RANK_DIST[0]);
  });

  it('the presented combatant\'s wounds and the pose change the picture', () => {
    const whole = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0 });
    const same = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: { parts: [part('head', 'ok'), part('armR', 'ok')], hp: 20, maxHp: 20 } });
    const headless = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: { parts: [part('head', 'severed')], hp: 8, maxHp: 20 } });
    const oneArmed = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: { parts: [part('armR', 'severed')], hp: 12, maxHp: 20 } });
    const striking = enemySprite('skeleton_soldier', { rank: 1, pose: 'attack', tMs: enemyClip('skeleton_soldier', 'attack').impactMs });
    const dead = enemySprite('skeleton_soldier', { rank: 1, pose: 'dead', tMs: 0 });
    const px = (s: { buf: PixelBuffer }): string => `${s.buf.w}x${s.buf.h}:${s.buf.data.reduce((k, c) => (k * 31 + c) >>> 0, 7)}`;
    expect(px(same)).toBe(px(whole));
    expect(new Set([px(whole), px(headless), px(oneArmed), px(striking), px(dead)]).size).toBe(5);
    expect(enemyBody({ parts: [part('armR', 'severed')], statuses: [{ status: 'burn', stacks: 2 }], hp: 5, maxHp: 20 })).toMatchObject({ parts: { armR: 'severed' }, hpFrac: 0.25 });
    expect(enemyBody(undefined)).toBeUndefined();
  });

  it('sim animation families map onto poses with timings', () => {
    expect(enemyPoseOf('swing_heavy')).toBe('attack');
    expect(enemyPoseOf('cast')).toBe('cast');
    expect(enemyPoseOf('guard')).toBe('block');
    expect(enemyPoseOf('death')).toBe('dying');
    expect(enemyPoseOf('advance')).toBe('idle');
    for (const id of ['ghoul', 'blood_cultist', 'fishman', 'mimic']) {
      const attack = enemyClip(id, 'attack');
      expect(attack.impactMs).toBeGreaterThan(0);
      expect(attack.impactMs).toBeLessThan(attack.ms);
      expect(attack.frames).toBeGreaterThan(1);
      expect(enemyClip(id, 'idle').loop).toBe(true);
      expect(enemyClip(id, 'dying').loop).toBe(false);
    }
  });

  it('part anchors, gibs and face chips', () => {
    const h = enemyHeight('ghoul');
    expect(partAnchor('ghoul', 1, 'head').up).toBeGreaterThan(h * 0.7);
    // the creature faces us: its left arm is on our right
    expect(partAnchor('ghoul', 1, 'armL').right).toBeGreaterThan(0);
    expect(partAnchor('ghoul', 1, 'armR').right).toBeLessThan(0);
    expect(partAnchor('ghoul', 1, undefined).up).toBeGreaterThan(h * 0.4);
    expect(enemyGib('ghoul', 'head', 1, 3)).not.toBeNull();
    expect(enemyGib('ghoul', 'armL', 2, 0)).not.toBeNull();
    for (const id of ['skeleton_soldier', 'blood_cultist', 'fishman']) {
      const face = enemyFace(id, 16);
      expect([face.w, face.h]).toEqual([16, 16]);
      expect(face.data.filter((c) => c >>> 24 !== 0).length, id).toBeGreaterThan(40);
    }
  });
});

describe('the hero in first person', () => {
  const layerPixels = (v: { layers: readonly { buf: PixelBuffer }[] }): number => v.layers.reduce((k, l) => k + l.buf.data.reduce((m, c) => m + (c >>> 24 ? 1 : 0), 0), 0);
  const stamp = (v: { layers: readonly { buf: PixelBuffer; x: number; y: number }[] }): string => v.layers.map((l) => `${l.x},${l.y},${l.buf.w}x${l.buf.h}:${l.buf.data.reduce((k, c) => (k * 31 + c) >>> 0, 7)}`).join('|');

  it('the look is derived from the hero: what is held, by which arm, in which sleeves', () => {
    const templar = heroLookOf(heroOf('templar'));
    expect(templar.ap.main?.baseId).toBe(heroOf('templar').inventory.equipment.mainHand?.baseId);
    expect(templar.ap.arms.main.canHold).toBe(true);
    const digger = heroLookOf(heroOf('gravedigger'));
    expect(digger.ap.twoHanded).toBe(true);
    expect(digger.key).not.toBe(templar.key);
    // the same hero gives the same look; spending light does not change it, the dark does
    expect(heroLookOf(heroOf('templar')).key).toBe(templar.key);
    expect(heroLookOf(heroOf('templar'), { light: 37 }).key).toBe(templar.key);
    expect(heroLookOf(heroOf('templar'), { light: 0 }).ap.light.lit).toBe(false);
  });

  it('equipment changes the hands on screen', () => {
    const a = heroView(heroLookOf(heroOf('templar')), { tMs: 0, light: 100 });
    const b = heroView(heroLookOf(heroOf('gravedigger')), { tMs: 0, light: 100 });
    const hero = heroOf('templar');
    hero.inventory.equipment.mainHand = item('mace');
    const c = heroView(heroLookOf(hero), { tMs: 0, light: 100 });
    expect(layerPixels(a)).toBeGreaterThan(500);
    expect(new Set([stamp(a), stamp(b), stamp(c)]).size).toBe(3);
    // the layers are placed for the game's frame: they reach its bottom edge and stay inside it
    for (const l of a.layers) {
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.x + l.buf.w).toBeLessThanOrEqual(GAME_W);
      expect(l.y + l.buf.h).toBeLessThanOrEqual(GAME_H);
    }
    expect(Math.max(...a.layers.map((l) => l.y + l.buf.h))).toBeGreaterThan(GAME_H - 8);
  });

  it('in a fight the hands take the fight stance: above the deck, small, clear of the enemy lanes', () => {
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      const look = heroLookOf(heroOf(origin));
      const room = heroView(look, { tMs: 0, light: 100, horizon: ROOM_HORIZON });
      const fight = heroView(look, { tMs: 0, light: 100, deckTop: BATTLE_DECK_TOP });
      expect(stamp(fight), origin).not.toBe(stamp(room));
      // what shows above the deck is a small part of the view and stays out of the middle, where the ranks stand
      let above = 0;
      let lanes = 0;
      for (const l of fight.layers) {
        for (let y = 0; y < l.buf.h; y++) {
          const Y = l.y + y;
          if (Y >= BATTLE_DECK_TOP) continue;
          for (let x = 0; x < l.buf.w; x++) {
            if (l.buf.data[y * l.buf.w + x]! >>> 24 === 0) continue;
            above++;
            const X = l.x + x;
            if (Y < 230 && X > 190 && X < 440) lanes++;
          }
        }
      }
      expect(above, origin).toBeGreaterThan(200);
      expect(above / (GAME_W * BATTLE_DECK_TOP), origin).toBeLessThan(0.16);
      expect(lanes, origin).toBeLessThan(above * 0.05);
    }
  });

  it('the carried light source colours and widens the hero light; the room relights with it', () => {
    const hero = heroOf('templar');
    hero.inventory.equipment.offHand = null;
    const bare = heroLookOf(hero);
    hero.inventory.equipment.offHand = item('lantern');
    const lantern = heroLookOf(hero);
    expect(lantern.ap.light.kind).toBe('lantern');
    expect(lantern.key).not.toBe(bare.key);
    const lights = (look: typeof bare, light: number) => {
      const st = stagePlace(spec(), light, 0);
      const n = st.lights.length;
      addHeroLight(st, look, heroView(look, { tMs: 0, light }));
      return st.lights.slice(n);
    };
    const withLantern = lights(lantern, 60);
    const without = lights(bare, 60);
    // the pool at the eye and the flame (in the hand, or at the belt)
    expect(withLantern.length).toBeGreaterThanOrEqual(2);
    expect(without.length).toBeGreaterThanOrEqual(2);
    expect(withLantern[0]!.color).toEqual(lantern.ap.light.color);
    expect(withLantern[0]!.radius).toBeGreaterThan(without[0]!.radius);
    // the meter moves the pool; at 0 nothing burns
    expect(lights(lantern, 100)[0]!.radius).toBeGreaterThan(withLantern[0]!.radius);
    expect(lights(lantern, 0)).toHaveLength(0);
    // every light of the hero is by the camera
    const cam = stagePlace(spec(), 60, 0).camera;
    for (const l of withLantern) expect(Math.hypot(l.x - cam.x, l.y - cam.y)).toBeLessThan(1);
  });

  it('the carried light warms the stone beside the hero but never bleaches it: tan is the mark of a room\'s own fire', () => {
    // masonry (stone / night albedo) that comes out on the bone ramp = bleached to fire-lit limestone
    const frame = new GameFrame();
    const bleached = (dungeon: PlaceSpec['dungeon'], roomType: PlaceSpec['roomType'], origin: Parameters<typeof heroOf>[0], withHero: boolean): number => {
      const hero = heroOf(origin);
      const look = heroLookOf(hero, { light: 100 });
      const place = spec({ dungeon, roomType, lane: roomType === 'combat' });
      const st = stagePlace(place, 100, 0, { heroColor: look.ap.light.color });
      st.camera = { ...st.camera, horizon: ROOM_HORIZON };
      if (withHero) addHeroLight(st, look, heroView(look, { tMs: 0, light: 100, horizon: ROOM_HORIZON }));
      const out = frame.render(st.scene(placeFog(place)));
      const g = frame.renderer.g;
      let n = 0;
      for (let i = 0; i < out.data.length; i++) {
        const a = g.albedo.data[i]!;
        if (!PAL.stone.includes(a) && !PAL.night.includes(a)) continue;
        if (PAL.bone.includes(out.data[i]!)) n++;
      }
      return n;
    };
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      for (const [dungeon, roomType] of [['drowned_abbey', 'rest'], ['ossuary', 'combat'], ['crimson_cathedral', 'shrine']] as const) {
        const added = bleached(dungeon, roomType, origin, true) - bleached(dungeon, roomType, origin, false);
        // (a sliver where the hero's light tops up the skirt of a fixture's own pool is fine)
        expect(added, `${origin} in ${dungeon} ${roomType}`).toBeLessThan(GAME_W * GAME_H * 0.012);
      }
    }
  });

  it('a lost limb changes the look: the weapon arm gone, the hand that held the weapon is a stump', () => {
    const hero = heroOf('templar');
    const whole = heroLookOf(hero);
    const maimed = heroLookOf(hero, { parts: [{ id: 'armR', condition: 'severed' }] });
    expect(maimed.key).not.toBe(whole.key);
    expect(maimed.ap.arms.main.canHold).toBe(false);
    expect(maimed.ap.arms.main.state).toMatch(/stump/);
    expect(stamp(heroView(maimed, { tMs: 0, light: 100 }))).not.toBe(stamp(heroView(whole, { tMs: 0, light: 100 })));
    // a fight that presents no change gives the same look as the hero at rest
    expect(heroLookOf(hero, { parts: [{ id: 'armR', condition: 'ok' }] }).ap.arms.main.canHold).toBe(true);
  });

  it('an oiled blade is an enchant with its own light', () => {
    const hero = heroOf('templar');
    hero.inventory.equipment.mainHand = { ...hero.inventory.equipment.mainHand!, coating: { oil: 'fire_oil', fightsLeft: 2 } };
    const look = heroLookOf(hero);
    expect(look.ap.main?.enchant?.element).toBe('fire');
    expect(look.key).not.toBe(heroLookOf(heroOf('templar')).key);
    const view = heroView(look, { tMs: 0, light: 100 });
    expect(view.lights.length).toBeGreaterThan(0);
  });

  it('actions: timeline anims and the action\'s events become what the hands do', () => {
    expect(heroAction('hit')).toEqual({ kind: 'hit' });
    expect(heroAction('guard')).toEqual({ kind: 'defend' });
    expect(heroAction('dodge')).toEqual({ kind: 'dodge' });
    expect(heroAction('death')).toEqual({ kind: 'death' });
    expect(heroAction('swing_light')).toEqual({ kind: 'attack', anim: 'swing_light' });
    const kick = [{ type: 'skillUsed', actor: 'hero', skillId: 'kick', targets: ['e1'], anim: 'slam', source: 'tactic', bodyAnim: 'kick', limb: 'legR' }] as never;
    expect(heroAction('slam', kick, 'hero')).toEqual({ kind: 'attack', skillId: 'kick', anim: 'kick', limb: 'legR' });
    // another actor's skill is not the hero's
    expect(heroAction('slam', kick, 'someone')).toEqual({ kind: 'attack', anim: 'slam' });
    const cast = [{ type: 'spellCast', actor: 'hero', spellId: 'ember_volley', targets: ['e1'] }] as never;
    expect(heroAction('cast', cast, 'hero')).toEqual({ kind: 'cast', spellId: 'ember_volley' });
    const drink = [{ type: 'itemUsed', actor: 'hero', baseId: 'blood_vial', targets: ['hero'] }] as never;
    expect(heroAction('use_item', drink, 'hero')).toEqual({ kind: 'use_item', itemBase: 'blood_vial' });
  });

  it('clips have a blow inside them, play on the hands and settle', () => {
    const look = heroLookOf(heroOf('templar'));
    const idle = stamp(heroView(look, { tMs: 0, light: 100 }));
    for (const action of [{ kind: 'attack', anim: 'swing_light' }, { kind: 'cast' }, { kind: 'defend' }, { kind: 'dodge' }, { kind: 'hit' }, { kind: 'use_item', itemBase: 'blood_vial' }, { kind: 'attack', anim: 'kick' }, { kind: 'attack', anim: 'headbutt' }] as const) {
      const clip = heroClip(look, action);
      expect(clip.ms, clip.anim).toBeGreaterThan(0);
      expect(clip.impactMs).toBeLessThan(clip.ms);
      const mid = heroView(look, { tMs: 0, light: 100, clip: { clip, tMs: Math.max(100, clip.impactMs) } });
      expect(stamp(mid), clip.anim).not.toBe(idle);
      // over: back to the idle hands
      expect(clipRuns({ clip, tMs: clip.ms + 50 })).toBe(false);
      expect(stamp(heroView(look, { tMs: 0, light: 100, clip: { clip, tMs: clip.ms + 50 } }))).toBe(idle);
    }
    // an improvised blow is the body's: the camera takes part
    const butt = heroClip(look, { kind: 'attack', anim: 'headbutt' });
    const moved = [0, 100, 200, 300, 400].some((t) => {
      const v = heroView(look, { tMs: 0, light: 100, clip: { clip: butt, tMs: t } });
      return v.camera.dx !== 0 || v.camera.dy !== 0 || v.camera.shake !== 0;
    });
    expect(moved).toBe(true);
    // a death holds its last frame
    const death = heroClip(look, { kind: 'death' });
    expect(clipRuns({ clip: death, tMs: death.ms + 5000 })).toBe(true);
  });

  it('the view model is rendered for a few light grades, not for every point of light', () => {
    expect(viewLight(100)).toBe(100);
    expect(viewLight(94)).toBe(100);
    expect(viewLight(89)).toBe(viewLight(71));
    expect(viewLight(3)).toBe(20);
    expect(viewLight(0)).toBe(0);
    expect(new Set(Array.from({ length: 101 }, (_, i) => viewLight(i))).size).toBeLessThanOrEqual(6);
  });

  it('drawing the hands puts them in the lower part of the frame, on the palette', () => {
    const look = heroLookOf(heroOf('templar'));
    const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[0]!);
    drawHeroView(frame, heroView(look, { tMs: 0, light: 80 }), 80, { dx: 1, dy: 0 });
    let low = 0;
    let high = 0;
    for (let y = 0; y < GAME_H; y++) for (let x = 0; x < GAME_W; x++) if (frame.data[y * GAME_W + x] !== PAL.stone[0]) (y > GAME_H * 0.3 ? low++ : high++);
    expect(low).toBeGreaterThan(500);
    // a blade's point may reach up; the hands themselves hang low
    expect(high).toBeLessThan(low * 0.25);
    for (let i = 0; i < frame.data.length; i += 7) expect(isOnPalette(frame.data[i]!)).toBe(true);
  });
});

describe('screen passes', () => {
  const fresh = (): PixelBuffer => new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[5]!);
  const changed = (b: PixelBuffer): number => b.data.reduce((n, c) => n + (c !== PAL.stone[5] ? 1 : 0), 0);

  it('edge pulses touch the edges only, grow with strength and stay on the palette', () => {
    const a = fresh();
    edgePulse(a, PAL.blood[3]!, 0.5);
    const b = fresh();
    edgePulse(b, PAL.blood[3]!, 1);
    expect(changed(a)).toBeGreaterThan(0);
    expect(changed(b)).toBeGreaterThan(changed(a));
    expect(b.get(GAME_W / 2, GAME_H / 2)).toBe(PAL.stone[5]);
    expect(b.get(0, 0)).toBe(PAL.blood[3]);
    const none = fresh();
    edgePulse(none, PAL.blood[3]!, 0);
    expect(changed(none)).toBe(0);
  });

  it('the mind: a calm hero in good light leaves the picture alone; stress, the dark and Death\'s Door mark it', () => {
    const hero = heroOf();
    const calm = fresh();
    applyMind(calm, mindOf(hero, { stress: 0, deathsDoor: false }, 0), 100, 0);
    expect(changed(calm)).toBe(0);
    const marks = (live: Parameters<typeof mindOf>[1], light = 100): number => {
      const f = fresh();
      applyMind(f, mindOf(hero, live, 500), light, 500);
      for (let i = 0; i < f.data.length; i += 11) expect(isOnPalette(f.data[i]!)).toBe(true);
      return changed(f);
    };
    expect(marks({ stress: 160 })).toBeGreaterThan(0);
    expect(marks({ stress: 0, deathsDoor: true })).toBeGreaterThan(0);
    expect(marks({ stress: 0 }, 10)).toBeGreaterThan(0);
    expect(marks({ stress: 0, affliction: 'paranoid' })).toBeGreaterThan(0);
  });

  it('moments become stingers for their time, then pass', () => {
    const hero = heroOf();
    const at = 1000;
    const during = mindOf(hero, { moments: [{ kind: 'affliction', at }] }, at + 200);
    expect(during.stingers?.length).toBe(1);
    const long = mindOf(hero, { moments: [{ kind: 'affliction', at }] }, at + 60000);
    expect(long.stingers?.length ?? 0).toBe(0);
    // what the fight presents wins over the hero at rest
    expect(mindOf(hero, { stress: 123, virtue: null }, 0).stress).toBe(123);
    expect(mindOf(hero, null, 0).stress).toBe(hero.mind.stress);
  });

  it('nerves move the hands: no sway when calm, a tremor under heavy stress', () => {
    const hero = heroOf();
    const moves = (stress: number): number => {
      const seen = new Set<string>();
      for (let t = 0; t < 4000; t += 90) seen.add(JSON.stringify(mindSway(mindOf(hero, { stress }, t), 100, t)));
      return seen.size;
    };
    expect(moves(180)).toBeGreaterThan(1);
    expect(moves(180)).toBeGreaterThanOrEqual(moves(0));
    expect(mindSway(null, 100, 0)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('effects', () => {
  it('play for their time in world space, light the room and end', () => {
    const fx = new EffectLayer();
    const at = { x: 3, y: 3.5, z: 0.6 };
    fx.add({ id: hitEffect('slash', false), at, t0: 100 });
    fx.add({ id: 'ember_volley', at, from: { x: 1.6, y: 3.7, z: 0.4 }, t0: 100 });
    const before = stagePlace(spec(), 60, 0);
    const n = { sprites: before.sprites.length, lights: before.lights.length };
    fx.stage(before, 50); // not started yet
    expect(before.sprites.length).toBe(n.sprites);
    const during = stagePlace(spec(), 60, 0);
    fx.stage(during, 300);
    expect(during.sprites.length).toBeGreaterThan(n.sprites);
    expect(during.lights.length).toBe(n.lights + 2);
    // the bolt is on its way: between the hand and the target
    const bolt = during.lights[during.lights.length - 1]!;
    expect(bolt.x).toBeGreaterThan(1.6);
    expect(bolt.x).toBeLessThan(3);
    expect(project(bolt.x, bolt.y, bolt.z, during.camera)).not.toBeNull();
    expect(fx.count).toBe(2);
    const after = stagePlace(spec(), 60, 0);
    fx.stage(after, 5000);
    expect(after.sprites.length).toBe(n.sprites);
    expect(fx.count).toBe(0);
  });

  it('auras last while they are named each frame; screen effects draw at the edges and end', () => {
    const fx = new EffectLayer();
    const at = { x: 3, y: 3.5, z: 0.5 };
    fx.beginAuras();
    fx.keepAura('e1:burn', statusEffect('burn').aura!, at);
    fx.endAuras();
    const st = stagePlace(spec(), 60, 0);
    const n = st.sprites.length;
    fx.stage(st, 0, 400);
    expect(st.sprites.length).toBeGreaterThan(n);
    fx.beginAuras();
    fx.endAuras();
    expect(fx.count).toBe(0);

    const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[2]!);
    fx.drawScreen(frame, 100, ['bleed']);
    let edge = 0;
    let middle = 0;
    for (let y = 0; y < GAME_H; y++) for (let x = 0; x < GAME_W; x++) if (frame.data[y * GAME_W + x] !== PAL.stone[2]) (Math.abs(x - GAME_W / 2) > GAME_W * 0.3 ? edge++ : middle++);
    expect(edge).toBeGreaterThan(20);
    expect(middle).toBe(0);
    for (let i = 0; i < frame.data.length; i += 13) expect(isOnPalette(frame.data[i]!)).toBe(true);
  });

  it('sim → effect ids: improvised blows land as what they are, spells fly or spread', () => {
    expect(hitEffect('blunt', false, 'kick')).toBe('kick');
    expect(hitEffect('slash', true, 'off_hand')).toBe('slash');
    expect(hitEffect('fire', false)).toBe('pyre');
    expect(spellEffect('ember_volley').projectile).toBe('ember_volley');
    expect(flightMs('ember_volley')).toBeGreaterThan(0);
    expect(spellEffect('consecrate').area).toBe('consecrate');
    expect(flightMs('consecrate')).toBe(0);
  });

  it('the gore setting reaches the fx layer: a dry blow at `off`, no blood on the edges of the view', () => {
    const at = { x: 3, y: 3.5, z: 0.6 };
    const sample = (gore: 'off' | 'reduced' | 'full') => {
      const fx = new EffectLayer();
      fx.gore = gore;
      fx.add({ id: hitEffect('slash', false), at, t0: 0, seed: 5 });
      const st = stagePlace(spec(), 60, 0);
      const n = st.sprites.length;
      fx.stage(st, 150);
      return st.sprites.slice(n).map((b) => b.sprite.buf);
    };
    const wet = sample('full');
    const dry = sample('off');
    expect(wet.length).toBeGreaterThan(0);
    expect(dry.length).toBeGreaterThan(0);
    // not the same picture: the slash's spray is gone
    expect(dry[0]!.data).not.toEqual(wet[0]!.data);
    const blood = (bufs: PixelBuffer[]): number => bufs.reduce((k, b) => k + b.data.reduce((m, c) => m + (PAL.blood.includes(c) ? 1 : 0), 0), 0);
    expect(blood(dry)).toBeLessThan(blood(wet));

    const edges = (gore: 'off' | 'reduced' | 'full', statuses: ('bleed' | 'burn')[]): number => {
      const fx = new EffectLayer();
      fx.gore = gore;
      const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[2]!);
      fx.drawScreen(frame, 100, statuses);
      return frame.data.reduce((k, c) => k + (c !== PAL.stone[2] ? 1 : 0), 0);
    };
    expect(edges('full', ['bleed'])).toBeGreaterThan(0);
    expect(edges('off', ['bleed'])).toBe(0);
    // what is not blood still shows
    expect(edges('off', ['burn'])).toBeGreaterThan(0);
  });

  it('a spell plays as one sequence: gathering at the hand, crossing the hall, landing on the target', () => {
    const fx = new EffectLayer();
    const from = { x: 1.7, y: 3.7, z: 0.36 };
    const at = { x: 3.8, y: 4.1, z: 0.5 };
    fx.add({ id: spellEffect('sanguine_lance').impact, spell: 'sanguine_lance', at, from, t0: 0 });
    const lightAt = (clock: number) => {
      const st = stagePlace(spec(), 60, 0);
      const n = st.lights.length;
      fx.stage(st, clock);
      return st.lights[n];
    };
    const gathering = lightAt(SPELL_RELEASE_MS - 100)!;
    expect(Math.hypot(gathering.x - from.x, gathering.y - from.y)).toBeLessThan(0.05);
    const flying = lightAt((SPELL_RELEASE_MS + SPELL_IMPACT_MS) / 2)!;
    expect(flying.x).toBeGreaterThan(from.x + 0.5);
    expect(flying.x).toBeLessThan(at.x - 0.5);
    const landed = lightAt(SPELL_IMPACT_MS + 100)!;
    expect(Math.hypot(landed.x - at.x, landed.y - at.y)).toBeLessThan(0.05);
    expect(lightAt(10000)).toBeUndefined();
    expect(fx.count).toBe(0);
  });
});

describe('game previews (the catalog\'s `game` group)', () => {
  it('compose the game\'s frame for a described fight or room: on the palette, the same pixels every time', () => {
    const frame = new GameFrame();
    const fight = { dungeon: 'ossuary', roomType: 'combat', origin: 'templar', light: 94, enemies: ['skeleton_soldier', 'ghoul'] } as const;
    const room = { dungeon: 'crimson_cathedral', roomType: 'shrine', origin: 'occultist', light: 75 } as const;
    const a = composeGamePreview(fight, 400, frame).clone();
    const b = composeGamePreview(room, 400, frame).clone();
    const again = composeGamePreview(fight, 400, frame);
    expect(again.data).toEqual(a.data);
    expect(b.data).not.toEqual(a.data);
    for (const f of [a, b]) for (let i = 0; i < f.data.length; i += 53) expect(isOnPalette(f.data[i]!)).toBe(true);
    // the dark and a broken mind change the picture
    const dark = composeGamePreview({ ...fight, light: 10, stress: 160, affliction: 'paranoid' }, 400, frame);
    expect(dark.data).not.toEqual(a.data);
  }, 60000);
});

describe('warm-up', () => {
  it('covers the roster, the elites, the level\'s boss, the mimic and the hero\'s thrall', () => {
    for (const dungeon of DUNGEONS) {
      const def = getDungeon(dungeon);
      const ids = creaturesOf(dungeon, 1);
      for (const id of [...def.enemies, ...def.elites]) expect(ids).toContain(id);
      if (def.bosses.length) expect(ids).toContain(def.bosses[0]);
      expect(ids).toContain('mimic');
      expect(ids).toContain('summoned_bone_thrall');
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(creaturesOf('ossuary', 2)).toContain(getDungeon('ossuary').bosses[1]);
  });

  it('is cut into small labelled steps, each of which runs', () => {
    // the whole list of a room's hands and one creature; the battle hands are run by the test below
    const steps = [...placeWarmSteps('ossuary', 1, 3), ...heroWarmSteps(heroOf(), 'room'), ...creatureWarmSteps('ghoul')];
    expect(steps.length).toBeGreaterThan(30);
    for (const s of steps) {
      expect(s.label.length).toBeGreaterThan(3);
      expect(s.later).toBeGreaterThanOrEqual(0);
      expect(() => s.run()).not.toThrow();
    }
    expect(heroWarmSteps(heroOf(), 'battle').length).toBeGreaterThan(heroWarmSteps(heroOf(), 'room').length);
    expect(dungeonWarmSteps('crimson_cathedral', 1, null).length).toBeGreaterThan(50);
  }, 60000);

  it('what the loading screen waits for is small: the stones, one hall, a few cels of the hands, every creature standing', () => {
    const hero = heroOf();
    const steps = [...placeWarmSteps('ossuary', 1, 3), ...heroWarmSteps(hero, 'room'), ...heroWarmSteps(hero, 'battle'), ...creaturesOf('ossuary', 1).flatMap((id) => creatureWarmSteps(id))];
    const { now, later, all } = splitWarm(steps);
    expect(now.length + later.length).toBe(steps.length);
    expect(all).toHaveLength(steps.length);
    expect(now.length).toBeLessThan(steps.length * 0.2);
    // the background goes in the order a fight shows things
    const order = later.map((s) => s.later);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // every creature of the level stands ready at every rank after the waited part
    for (const s of now) s.run();
    const t0 = performance.now();
    for (const id of creaturesOf('ossuary', 1)) for (const rank of [1, 2, 3, 4]) enemySprite(id, { rank, pose: 'idle', tMs: 0, body: PRISTINE });
    expect(performance.now() - t0).toBeLessThan(40);
  }, 60000);

  it('what the warm-up makes is what the fight asks for: a presented actor hits the warmed cels (same object)', () => {
    // a real fight's combatant, as the battle scene passes it to the adapter
    const state = newGame({ seed: 7, origin: 'templar' });
    const hero = state.hero!;
    const fight = createCombat(hero, { enemies: [{ id: 'skeleton_soldier', rank: 1, level: 1 }, { id: 'ghoul', rank: 2, level: 1 }] }, { light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, seed: 7 } as never, { rng: seedRng(7), ids: state.ids });
    for (const c of fight.combatants.filter((x) => x.kind !== 'hero')) {
      const live = { parts: c.parts, ...(c.eyes ? { eyes: c.eyes } : {}), statuses: c.statuses, hp: c.hp, maxHp: c.maxHp };
      for (const pose of ['idle', 'attack', 'hit', 'dying'] as const) {
        const frames = enemyClip(c.defId, pose).frames;
        for (const f of [0, Math.min(frames - 1, 3)]) {
          const warmed = enemySprite(c.defId, { rank: c.rank, pose, tMs: f * 100, body: PRISTINE });
          const shown = enemySprite(c.defId, { rank: c.rank, pose, tMs: f * 100 + 37, body: live });
          expect(shown, `${c.defId} ${pose} cel ${f}`).toBe(warmed);
        }
      }
    }
  });

  it('the hands the warm-up makes are the hands a fight shows (same look, same cached frame)', () => {
    const state = newGame({ seed: 7, origin: 'templar' });
    const hero = state.hero!;
    const fight = createCombat(hero, { enemies: [{ id: 'ghoul', rank: 1, level: 1 }] }, { light: 94, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, seed: 7 } as never, { rng: seedRng(7), ids: state.ids });
    const me = fight.combatants.find((c) => c.kind === 'hero')!;
    const warm = heroLookOf(hero);
    // as the battle scene derives it from the presented combatant
    const live = heroLookOf(hero, { parts: me.parts, statuses: me.statuses.map((x) => x.status), buffs: me.buffs, light: 94 });
    expect(live.key).toBe(warm.key);
    const a = heroView(warm, { tMs: 300, light: 94, deckTop: BATTLE_DECK_TOP });
    const b = heroView(live, { tMs: 300, light: 94, deckTop: BATTLE_DECK_TOP });
    expect(b.layers.length).toBe(a.layers.length);
    b.layers.forEach((l, i) => expect(l.buf).toBe(a.layers[i]!.buf));
  });

  it('after its steps a creature costs nothing to draw', () => {
    for (const s of creatureWarmSteps('skeleton_soldier')) s.run();
    const t0 = performance.now();
    for (let i = 0; i < 12; i++) for (const rank of [1, 2, 3, 4]) enemySprite('skeleton_soldier', { rank, pose: 'idle', tMs: i * 100, body: PRISTINE });
    expect(performance.now() - t0).toBeLessThan(60);
    // and the hero's hands after theirs
    const hero = heroOf();
    for (const s of heroWarmSteps(hero, 'battle')) s.run();
    const look = heroLookOf(hero);
    const t1 = performance.now();
    for (let t = 0; t < 4000; t += 100) heroView(look, { tMs: t, light: 100, deckTop: BATTLE_DECK_TOP });
    expect(performance.now() - t1).toBeLessThan(60);
  }, 60000);
});
