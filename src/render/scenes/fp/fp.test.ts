import { describe, expect, it } from 'vitest';
import { getDungeon } from '../../../data/dungeons';
import { CREATURES, DUNGEONS, ROOM_TYPES } from '../../../data/ids';
import { getItemBase } from '../../../data/items';
import { newGame } from '../../../sim/run';
import type { Hero, ItemInstance } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette } from '../../pixel/palette';
import { project } from '../../fp/core';
import { FP_ENEMY_IDS } from '../../fp/actors';
import { FP_FOCAL, RANK_DIST } from '../../fp/types';
import { billboardOf, enemyBlood, enemyClip, enemyDistance, enemyFace, enemyGib, enemyHeight, enemyPoseOf, enemySprite, partAnchor } from './actors';
import { addHeroLight, applyMind, darknessEdges, edgePulse, mindSway } from './common';
import { EffectLayer, SPELL_IMPACT_MS, SPELL_RELEASE_MS, flightMs, hitEffect, spellEffect, statusEffect } from './effects';
import { GAME_H, GAME_HORIZON, GAME_W, GameFrame, handOffset } from './frame';
import { bodyLurch, drawHero, handPlace, heroAnimOf, heroClip, heroFrames, heroLookOf } from './hero';
import { placeCamera, placeFog, placeGore, placeKey, placeMap, placeOf, stagePlace, type PlaceSpec } from './place';
import { creatureWarmSteps, creaturesOf, dungeonWarmSteps, heroWarmSteps, placeWarmSteps } from './warmup';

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

  it('hands authored in the 480 × 270 box hang from the game frame\'s bottom corners', () => {
    const buf = new PixelBuffer(60, 100);
    expect(handOffset({ buf, x: 380, y: 170 })).toEqual([160, 90]);
    expect(handOffset({ buf, x: 20, y: 170 })).toEqual([0, 90]);
    expect(handOffset({ buf, x: 20, y: 170, anchor: 'bc' } as never)).toEqual([80, 90]);
    expect(handOffset({ buf, x: 380, y: 170, anchor: 'bl' } as never)).toEqual([0, 90]);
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
  it('every creature of the sim resolves to a billboard that renders at all four ranks', () => {
    for (const id of CREATURES) {
      expect(FP_ENEMY_IDS as readonly string[]).toContain(billboardOf(id));
      for (const rank of [1, 2, 3, 4]) {
        const s = enemySprite(id, { rank, pose: 'idle', tMs: 0 });
        expect(s.buf.w).toBeGreaterThan(4);
        // authored for its distance: 1:1 on screen
        expect(s.pxPerUnit).toBeCloseTo(FP_FOCAL / enemyDistance(id, rank), 3);
      }
      expect(enemyHeight(id)).toBeGreaterThan(0.1);
      expect(['fresh', 'undead']).toContain(enemyBlood(id, []));
    }
    expect(billboardOf(undefined)).toBe('skeleton_soldier');
    expect(billboardOf('vicar_sanguis', 1)).toBe('vicar_sanguis_beast');
  });

  it('nearer ranks are bigger', () => {
    const h = [1, 2, 3, 4].map((rank) => enemySprite('ghoul', { rank, pose: 'idle', tMs: 0 }).buf.h);
    expect(h[0]!).toBeGreaterThan(h[1]!);
    expect(h[1]!).toBeGreaterThan(h[2]!);
    expect(h[2]!).toBeGreaterThan(h[3]!);
    expect(enemyDistance('ghoul', 1)).toBe(RANK_DIST[0]);
  });

  it('wounds and poses change the picture', () => {
    const whole = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0 });
    const part = (id: string, role: 'head' | 'arm', condition: 'ok' | 'severed') => ({ id, role, condition, hp: condition === 'ok' ? 5 : 0, maxHp: 5 }) as never;
    const headless = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: { parts: [part('head', 'head', 'severed')], hpFrac: 0.4 } });
    const dead = enemySprite('skeleton_soldier', { rank: 1, pose: 'dead', tMs: 0 });
    expect(headless.buf.data).not.toEqual(whole.buf.data);
    expect(dead.buf.h).toBeLessThan(whole.buf.h);
  });

  it('sim animation families map onto poses with timings', () => {
    expect(enemyPoseOf('swing_heavy')).toBe('attack');
    expect(enemyPoseOf('cast')).toBe('cast');
    expect(enemyPoseOf('guard')).toBe('block');
    expect(enemyPoseOf('death')).toBe('dying');
    expect(enemyPoseOf('advance')).toBe('idle');
    const attack = enemyClip('ghoul', 'attack');
    expect(attack.impactMs).toBeGreaterThan(0);
    expect(attack.impactMs).toBeLessThan(attack.ms);
  });

  it('part anchors, gibs and face chips', () => {
    expect(partAnchor({ id: 'head', role: 'head' }, 0.85).up).toBeGreaterThan(0.8);
    // the creature faces us: its left arm is on our right
    expect(partAnchor({ id: 'armL', role: 'arm' }, 0.85).right).toBeGreaterThan(0);
    expect(partAnchor({ id: 'armR', role: 'arm' }, 0.85).right).toBeLessThan(0);
    expect(partAnchor(undefined, 0.85)).toEqual({ right: 0, up: 0.62 });
    expect(enemyGib('ghoul', { role: 'head' }, 1, 3)).not.toBeNull();
    expect(enemyGib('ghoul', { role: 'leg' }, 1, 0)).toBeNull();
    const face = enemyFace('skeleton_soldier', 16);
    expect([face.w, face.h]).toEqual([16, 16]);
    expect(face.data.some((c) => c >>> 24 !== 0)).toBe(true);
  });
});

describe('the hero in first person', () => {
  it('the hands hold what the hero has equipped', () => {
    const templar = heroLookOf(heroOf('templar'));
    expect(templar.main).toBe('longsword');
    expect(templar.armR).toBe('ok');
    const digger = heroLookOf(heroOf('gravedigger'));
    expect(digger.main).toBe('gravedigger_shovel');
    expect(digger.off).toBeNull(); // a two-hander takes both hands
    expect(digger.key).not.toBe(templar.key);
  });

  it('the carried light source colours the hero light', () => {
    const hero = heroOf('templar');
    const bare = heroLookOf(hero);
    hero.inventory.equipment.offHand = item('lantern');
    const lantern = heroLookOf(hero);
    expect(lantern.off).toBe('lantern');
    expect(lantern.light.color).not.toEqual(bare.light.color);
    expect(lantern.light.power).toBeGreaterThan(bare.light.power);
    expect(lantern.key).not.toBe(bare.key);
    // the room relights with it
    const withLantern = stagePlace(spec(), 60, 0);
    const before = withLantern.lights.length;
    addHeroLight(withLantern, lantern);
    expect(withLantern.lights.length).toBe(before + 2); // the pool at the eye and the lantern in the hand
    expect(withLantern.lights[before]!.color).toEqual(lantern.light.color);
    const pitch = stagePlace(spec(), 0, 0);
    const n = pitch.lights.length;
    addHeroLight(pitch, lantern);
    expect(pitch.lights.length).toBe(n); // light 0: nothing burns
  });

  it('a ruined weapon arm drops the weapon; a one-hander goes to the free left hand', () => {
    const hero = heroOf('templar');
    hero.inventory.equipment.offHand = null;
    const look = heroLookOf(hero, [{ id: 'armR', condition: 'severed' }]);
    expect(look.armR).toBe('ruined');
    expect(look.main).toBeNull();
    expect(look.off).toBe('longsword');
    // both arms gone: nothing is held, an attack is a headbutt
    const none = heroLookOf(hero, [
      { id: 'armR', condition: 'severed' },
      { id: 'armL', condition: 'mangled' },
    ]);
    expect([none.main, none.off]).toEqual([null, null]);
    expect(heroClip(none, 'attack').anim).toBe('headbutt');
    // a prosthetic holds again
    hero.body.prosthetics.armR = 'hook_hand' as never;
    expect(heroLookOf(hero, [{ id: 'armR', condition: 'severed' }]).main).toBe('longsword');
  });

  it('which hand swings is the sim\'s grip rule (ADR 0024): a two-hander one-armed, a hook that cannot', () => {
    const digger = heroOf('gravedigger');
    // the shovel with the right arm gone: swung with the left alone
    const oneArm = heroLookOf(digger, [{ id: 'armR', condition: 'severed' }]);
    expect(oneArm.main).toBeNull();
    expect(oneArm.off).toBe('gravedigger_shovel');
    // a lone hook never swings a two-hander
    digger.body.prosthetics.armL = 'hook_hand' as never;
    const hook = heroLookOf(digger, [
      { id: 'armR', condition: 'severed' },
      { id: 'armL', condition: 'severed' },
    ]);
    expect([hook.main, hook.off]).toEqual([null, null]);
  });

  it('an oiled blade is an enchant', () => {
    const hero = heroOf('templar');
    hero.inventory.equipment.mainHand = { ...hero.inventory.equipment.mainHand!, coating: { oil: 'fire_oil', fightsLeft: 2 } };
    const look = heroLookOf(hero);
    expect(look.enchant).toBe('fire');
    const st = stagePlace(spec(), 60, 0);
    const n = st.lights.length;
    addHeroLight(st, look);
    expect(st.lights.length).toBe(n + 3); // the eye pool, the flame and the blade's glow
  });

  it('clips: sim anims and limb-cliff hints map onto hero clips with a blow inside them', () => {
    const look = heroLookOf(heroOf('templar'));
    expect(heroAnimOf('swing_light')).toBe('attack');
    expect(heroAnimOf('cast')).toBe('cast');
    expect(heroAnimOf('slam', 'kick')).toBe('kick');
    expect(heroAnimOf('bite', 'headbutt')).toBe('headbutt');
    expect(heroAnimOf('swing_light', 'off_hand')).toBe('attack');
    for (const anim of ['attack', 'shoot', 'cast', 'use_item', 'guard', 'dodge', 'kick', 'headbutt', 'bite', 'punch', 'stump_bash', 'shoulder_charge'] as const) {
      const c = heroClip(look, anim);
      expect(c.ms).toBeGreaterThan(0);
      expect(c.impactMs).toBeLessThan(c.ms);
    }
    expect(heroClip(look, 'attack').hand).toBe('main');
  });

  it('the hands draw into the game frame, lower right for the main hand, and a strike moves them', () => {
    const look = heroLookOf(heroOf('templar'));
    const idle = heroFrames(look, { tMs: 0, light: 80 });
    expect(idle).toHaveLength(1);
    const [dx, dy] = handPlace(idle[0]!);
    expect(dx).toBeGreaterThan(160);
    expect(dy).toBeGreaterThan(90);
    const clip = heroClip(look, 'attack');
    const strike = heroFrames(look, { tMs: 0, light: 80, clip: { clip, tMs: clip.impactMs } });
    expect(strike[0]!.buf.data).not.toEqual(idle[0]!.buf.data);
    expect(handPlace(strike[0]!, { clip, tMs: clip.impactMs })[0]).toBe(160);
    const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[0]!);
    drawHero(frame, look, { tMs: 0, light: 80 });
    let drawn = 0;
    for (let y = 0; y < GAME_H; y++) for (let x = 0; x < GAME_W; x++) if (frame.data[y * GAME_W + x] !== PAL.stone[0]) drawn += x > GAME_W / 2 && y > GAME_H / 3 ? 1 : -1000000;
    expect(drawn).toBeGreaterThan(500);
  });

  it('body clips lurch the view and settle', () => {
    const look = heroLookOf(heroOf('templar'));
    const kick = heroClip(look, 'kick');
    expect(bodyLurch({ clip: kick, tMs: kick.impactMs }).hands[1]).toBeGreaterThan(0);
    expect(bodyLurch({ clip: heroClip(look, 'headbutt'), tMs: heroClip(look, 'headbutt').impactMs }).view[1]).toBeGreaterThan(0);
    expect(bodyLurch(null)).toEqual({ view: [0, 0], hands: [0, 0] });
    expect(bodyLurch({ clip: heroClip(look, 'attack'), tMs: 100 })).toEqual({ view: [0, 0], hands: [0, 0] });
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

  it('the dark closes in below light 26 only', () => {
    const lit = fresh();
    darknessEdges(lit, 60);
    expect(changed(lit)).toBe(0);
    const dim = fresh();
    darknessEdges(dim, 20);
    const black = fresh();
    darknessEdges(black, 0);
    expect(changed(dim)).toBeGreaterThan(0);
    expect(changed(black)).toBeGreaterThan(changed(dim));
  });

  it('the mind: calm leaves the picture alone, stress and Death\'s Door mark it, tremor starts at high stress', () => {
    const hero = heroOf();
    const calm = fresh();
    applyMind(calm, hero, { stress: 10, deathsDoor: false }, 80, 0);
    expect(changed(calm)).toBe(0);
    const stressed = fresh();
    applyMind(stressed, hero, { stress: 150, deathsDoor: false }, 80, 0);
    expect(changed(stressed)).toBeGreaterThan(0);
    const door = fresh();
    applyMind(door, hero, { stress: 0, deathsDoor: true }, 80, 0);
    expect(changed(door)).toBeGreaterThan(0);
    expect(mindSway(hero, { stress: 10 }, 500)).toEqual({ dx: 0, dy: 0 });
    const moves = new Set<string>();
    for (let t = 0; t < 2000; t += 90) moves.add(JSON.stringify(mindSway(hero, { stress: 180 }, t)));
    expect(moves.size).toBeGreaterThan(1);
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

describe('warm-up', () => {
  it('covers the roster, the elites, the level\'s boss and the mimic', () => {
    for (const dungeon of DUNGEONS) {
      const def = getDungeon(dungeon);
      const ids = creaturesOf(dungeon, 1);
      for (const id of [...def.enemies, ...def.elites]) expect(ids).toContain(id);
      if (def.bosses.length) expect(ids).toContain(def.bosses[0]);
      expect(ids).toContain('mimic');
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(creaturesOf('ossuary', 2)).toContain(getDungeon('ossuary').bosses[1]);
  });

  it('is cut into small labelled steps, each of which runs', () => {
    const steps = [...placeWarmSteps('ossuary', 1, 3), ...heroWarmSteps(heroOf()), ...creatureWarmSteps('ghoul')];
    expect(steps.length).toBeGreaterThan(30);
    for (const s of steps) {
      expect(s.label.length).toBeGreaterThan(3);
      expect(() => s.run()).not.toThrow();
    }
    expect(dungeonWarmSteps('crimson_cathedral', 1, null).length).toBeGreaterThan(50);
  });

  it('after its steps a creature costs nothing to draw', () => {
    for (const s of creatureWarmSteps('skeleton_soldier')) s.run();
    const t0 = performance.now();
    for (let i = 0; i < 12; i++) for (const rank of [1, 2, 3, 4]) enemySprite('skeleton_soldier', { rank, pose: 'idle', tMs: i * 100, seed: 0 });
    expect(performance.now() - t0).toBeLessThan(40);
  });
});
