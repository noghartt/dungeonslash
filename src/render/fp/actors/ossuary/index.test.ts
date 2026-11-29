import { describe, expect, it } from 'vitest';
import { isOnPalette, PAL } from '../../../pixel/palette';
import { FP_FOCAL, RANK_PX_PER_UNIT, type FpSprite } from '../../types';
import {
  FP_ACTOR_POSES,
  FP_ENEMY_STATES,
  FP_RANKS,
  bodyKey,
  fpActorClip,
  fpBodyFromCombatant,
  fpEnemyFrame,
  fpEnemyFrames,
  fpGibParts,
  isOssuaryEnemy,
  OSSUARY_ENEMY_BLOOD,
  OSSUARY_ENEMY_HEIGHT,
  OSSUARY_ENEMY_IDS,
  OSSUARY_ENEMY_SIZE,
  ossuaryEnemyDistance,
  renderFpActor,
  renderFpEnemy,
  renderFpGib,
  stanceOf,
  type FpBodyState,
  type OssuaryEnemyId,
} from './index';
import { ratCount } from './rats';
import { GlowBuffer, Painter, finish, hitFlash } from './paint';
import { ik2, len3, restPose, solveRig, sub, humanDims } from './rig';
import { legacyToActor } from './state';

const opaque = (c: number) => c >>> 24 !== 0;
const HUMANOIDS: readonly OssuaryEnemyId[] = ['skeleton_soldier', 'skeleton_archer', 'ghoul', 'crypt_acolyte', 'grave_knight', 'bone_warden'];
const same = (a: FpSprite, b: FpSprite) => a.buf.w === b.buf.w && a.buf.h === b.buf.h && a.buf.data.every((c, i) => c === b.buf.data[i]);
const lowest = (sp: FpSprite) => {
  for (let y = sp.buf.h - 1; y >= 0; y--) for (let x = 0; x < sp.buf.w; x++) if (opaque(sp.buf.get(x, y))) return y;
  return -1;
};
const emissiveCount = (sp: FpSprite) => (sp.emissive ? sp.emissive.reduce((a, b) => a + b, 0) : 0);

describe('ossuary fp enemies', () => {
  it('has all nine Ossuary creatures', () => {
    expect([...OSSUARY_ENEMY_IDS].sort()).toEqual(['bone_rat_swarm', 'bone_warden', 'choir_of_teeth', 'crypt_acolyte', 'ghoul', 'grave_knight', 'rat_mother', 'skeleton_archer', 'skeleton_soldier']);
    for (const b of ['bone_warden', 'rat_mother', 'choir_of_teeth'] as const) {
      expect(OSSUARY_ENEMY_SIZE[b]).toBe(2);
      expect(ossuaryEnemyDistance(b, 0)).toBe(2);
      expect(ossuaryEnemyDistance(b, 1)).toBe(2.5);
    }
    expect(OSSUARY_ENEMY_BLOOD.skeleton_soldier).toBe('undead');
    expect(OSSUARY_ENEMY_BLOOD.ghoul).toBe('fresh');
    expect(OSSUARY_ENEMY_BLOOD.crypt_acolyte).toBe('fresh');
  });

  it('renders every enemy, pose and rank on-palette, authored for its distance', { timeout: 120_000 }, () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      for (const pose of FP_ACTOR_POSES) {
        for (const rank of FP_RANKS) {
          const sp = renderFpActor(id, { rank, pose, tMs: 300 });
          expect(sp.pxPerUnit).toBeCloseTo(FP_FOCAL / ossuaryEnemyDistance(id, rank));
          let n = 0;
          for (const c of sp.buf.data) {
            if (!opaque(c)) continue;
            n++;
            expect(isOnPalette(c)).toBe(true);
          }
          expect(n, `${id} ${pose} r${rank}`).toBeGreaterThan(40);
          if (pose === 'idle' || pose === 'dead') {
            // feet (or the heap) on the origin row, the contact shadow a sliver under them; a boss's paws, tongue or
            // spilled blood may reach across the floor toward the camera (nearer = lower on screen)
            const tol = Math.ceil((OSSUARY_ENEMY_SIZE[id] === 2 ? 0.35 : 0.12) * sp.pxPerUnit);
            expect(Math.abs(lowest(sp) - sp.oy), `${id} ${pose} r${rank}`).toBeLessThanOrEqual(tol);
          }
        }
      }
    }
  });

  it('is generated natively per rank: standing heights follow pxPerUnit × world height', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      for (const rank of FP_RANKS) {
        const sp = renderFpActor(id, { rank, pose: 'idle', tMs: 0 });
        const h = sp.oy / sp.pxPerUnit;
        expect(h, `${id} r${rank}`).toBeGreaterThan(OSSUARY_ENEMY_HEIGHT[id] * 0.85);
        expect(h, `${id} r${rank}`).toBeLessThan(OSSUARY_ENEMY_HEIGHT[id] * 1.25);
      }
    }
    const big = renderFpActor('skeleton_soldier', { rank: 0, pose: 'idle', tMs: 0 });
    const small = renderFpActor('skeleton_soldier', { rank: 3, pose: 'idle', tMs: 0 });
    expect(big.buf.h).toBeGreaterThan(small.buf.h * 2.5);
  });

  it('keeps humanoid proportions: humans 7–7.5 heads, the knight 8 (STYLE RULES v2 §9)', () => {
    expect(humanDims(85, 7.5).head).toBeCloseTo(85 / 7.5);
    const d = humanDims(85, 7.5);
    // hanging hands reach mid-thigh, elbows the waist
    expect(d.shoulderY - (d.upperArm + d.foreArm)).toBeLessThan(d.hipY);
    expect(d.shoulderY - (d.upperArm + d.foreArm)).toBeGreaterThan(d.hipY * 0.5);
  });

  it('marks eyes / lights emissive; they go out with the head', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      if (id === 'rat_mother') continue; // blind: her eyes were sealed long ago
      expect(emissiveCount(renderFpActor(id, { rank: 0, pose: 'idle', tMs: 0 })), id).toBeGreaterThan(0);
    }
    for (const id of ['skeleton_soldier', 'skeleton_archer', 'ghoul', 'grave_knight'] as const) {
      expect(emissiveCount(renderFpActor(id, { rank: 0, pose: 'idle', tMs: 0, body: { parts: { head: 'severed' } } })), id).toBe(0);
    }
    const sk = (body?: FpBodyState) => emissiveCount(renderFpActor('skeleton_soldier', { rank: 0, pose: 'idle', tMs: 0, body }));
    expect(sk({ eyes: { eyeR: 'lost' } })).toBeLessThan(sk());
    // emissive pixels of the skeleton are the ghost-teal eyes only
    const sp = renderFpActor('skeleton_soldier', { rank: 0, pose: 'idle', tMs: 0 });
    sp.emissive!.forEach((m, i) => {
      if (m) expect(PAL.teal).toContain(sp.buf.data[i]);
    });
  });

  it('shows every part the sim can destroy, alone and combined', { timeout: 60_000 }, () => {
    const cases: FpBodyState[] = [
      { parts: { armL: 'severed' } },
      { parts: { armR: 'severed' } },
      { parts: { armR: 'mangled' } },
      { parts: { legL: 'severed' } },
      { parts: { legR: 'mangled' } },
      { parts: { head: 'severed' } },
      { parts: { head: 'mangled' } },
      { parts: { torso: 'mangled' } },
      { eyes: { eyeR: 'lost' } },
      { eyes: { eyeL: 'injured' } },
      { jaw: true },
      { burn: 0.7 },
      { parts: { armL: 'severed' }, eyes: { eyeR: 'lost' } },
    ];
    for (const id of HUMANOIDS) {
      const idle = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0 });
      for (const body of cases) {
        const s = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body });
        expect(same(s, idle), `${id} ${JSON.stringify(body)}`).toBe(false);
      }
    }
    // boss parts
    const boss: [OssuaryEnemyId, FpBodyState][] = [
      ['rat_mother', { parts: { foreL: 'severed' } }],
      ['rat_mother', { parts: { tail: 'severed' } }],
      ['rat_mother', { parts: { mass: 'mangled' } }],
      ['rat_mother', { parts: { head: 'severed' } }],
      ['choir_of_teeth', { parts: { tentacle: 'severed' } }],
      ['choir_of_teeth', { parts: { core: 'mangled' } }],
      ['choir_of_teeth', { parts: { maw: 'mangled' } }],
      ['choir_of_teeth', { parts: { extraHead: 'mangled' } }],
      ['choir_of_teeth', { parts: { mass: 'mangled' } }],
      ['bone_rat_swarm', { parts: { mass: 'mangled' } }],
    ];
    for (const [id, body] of boss) {
      const idle = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0 });
      expect(same(renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body }), idle), `${id} ${JSON.stringify(body)}`).toBe(false);
    }
  });

  it('a lost leg kneels, two lost legs crawl', () => {
    for (const id of ['skeleton_soldier', 'ghoul', 'grave_knight'] as const) {
      const stand = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0 });
      const kneel = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body: { parts: { legL: 'severed' } } });
      const crawl = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body: { parts: { legL: 'severed', legR: 'severed' } } });
      expect(kneel.oy, id).toBeLessThan(stand.oy * 0.88);
      expect(crawl.oy, id).toBeLessThan(stand.oy * 0.6);
    }
    expect(stanceOf({ parts: { legR: 'mangled' } })).toBe('limp');
    expect(stanceOf({ parts: { legR: 'severed' } })).toBe('kneel');
    expect(stanceOf({ parts: { legR: 'severed', legL: 'severed' } })).toBe('crawl');
  });

  it('clips: attack telegraphs before it lands, one-shots hold their last frame, dying ends on the floor', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      const atk = fpActorClip(id, 'attack');
      expect(atk.loop).toBe(false);
      expect(atk.impactMs, id).toBeGreaterThanOrEqual(400); // ≥ 300 ms of anticipation before the blow
      expect(fpActorClip(id, 'idle').loop).toBe(true);
      const end = renderFpActor(id, { rank: 2, pose: 'attack', tMs: atk.ms - 50 });
      expect(renderFpActor(id, { rank: 2, pose: 'attack', tMs: atk.ms + 5000 })).toBe(end);
      const dyingEnd = renderFpActor(id, { rank: 2, pose: 'dying', tMs: 5000 });
      const stand = renderFpActor(id, { rank: 2, pose: 'idle', tMs: 0 });
      expect(dyingEnd.oy, id).toBeLessThan(stand.oy * (id === 'bone_rat_swarm' ? 0.95 : 0.7));
    }
    expect(fpActorClip('crypt_acolyte', 'attack').releaseMs).toBe(500);
    expect(fpActorClip('crypt_acolyte', 'cast').releaseMs).toBeGreaterThan(0);
    expect(fpActorClip('skeleton_archer', 'attack').releaseMs).toBeGreaterThan(0);
    // the strike frames differ from the wind-up (the smear and the blade moved)
    const a = renderFpActor('skeleton_soldier', { rank: 1, pose: 'attack', tMs: 300 });
    const b = renderFpActor('skeleton_soldier', { rank: 1, pose: 'attack', tMs: 600 });
    expect(same(a, b)).toBe(false);
  });

  it('holds the guard: block raises once then loops (free-running time)', () => {
    const c = fpActorClip('grave_knight', 'block');
    expect(c.loop).toBe(true);
    const a = renderFpActor('grave_knight', { rank: 1, pose: 'block', tMs: 250 });
    const b = renderFpActor('grave_knight', { rank: 1, pose: 'block', tMs: 250 + (c.frames - 2) * 100 * 7 });
    expect(b).toBe(a);
    const idle = renderFpActor('grave_knight', { rank: 1, pose: 'idle', tMs: 0 });
    expect(same(renderFpActor('grave_knight', { rank: 1, pose: 'block', tMs: 99999 }), idle)).toBe(false);
  });

  it('accumulates wounds as hp drops and crushes the head (registry hpFrac / pulped)', () => {
    for (const id of HUMANOIDS) {
      const full = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body: { hpFrac: 1 } });
      const low = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body: { hpFrac: 0.25 } });
      expect(same(full, renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0 })), id).toBe(true);
      expect(same(low, full), id).toBe(false);
      const pulped = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body: { pulped: true } });
      const decap = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, body: { parts: { head: 'severed' } } });
      expect(same(pulped, decap), id).toBe(false);
    }
  });

  it('maps sim state to a body state (pure, stable cache key)', () => {
    const body = fpBodyFromCombatant(
      { parts: [{ id: 'head', condition: 'ok' }, { id: 'armL', condition: 'severed' }, { id: 'legR', condition: 'mangled' }], statuses: [{ id: 'bleed' }] },
      { eyes: { eyeR: 'lost' }, statuses: ['burn'] },
    );
    expect(body.parts).toEqual({ armL: 'severed', legR: 'mangled' });
    expect(body.eyes).toEqual({ eyeR: 'lost' });
    expect(body.bleed).toBe(true);
    expect(body.burn).toBeGreaterThan(0);
    expect(bodyKey({ parts: { armL: 'severed', legR: 'mangled' } })).toBe(bodyKey({ parts: { legR: 'mangled', armL: 'severed' } }));
    expect(bodyKey({})).toBe(bodyKey(undefined));
    expect(fpBodyFromCombatant({ parts: [{ id: 'torso', condition: 'ok' }] })).toEqual({});
  });

  it('keeps the legacy states working', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      for (const state of FP_ENEMY_STATES) {
        const sp = renderFpEnemy(id, { rank: 2, state, tMs: 0 });
        expect(sp.buf.data.some(opaque)).toBe(true);
      }
    }
    expect(legacyToActor('severed_arm').body?.parts?.armL).toBe('severed');
    expect(fpEnemyFrame('ghoul', 'idle', 0)).toBe(0);
    expect(fpEnemyFrame('ghoul', 'idle', 100)).toBe(1);
    expect(fpEnemyFrame('ghoul', 'idle', 100 * fpEnemyFrames('ghoul', 'idle'))).toBe(0);
    expect(fpEnemyFrames('ghoul', 'dead')).toBe(1);
    const head = renderFpEnemy('skeleton_soldier', { rank: 0, state: 'idle', tMs: 0 });
    const headless = renderFpEnemy('skeleton_soldier', { rank: 0, state: 'decapitated', tMs: 0 });
    expect(headless.oy).toBeLessThan(head.oy - 0.08 * RANK_PX_PER_UNIT[0]);
  });

  it('hit frames flash toward bone white', () => {
    const count = (pose: 'idle' | 'hit') => renderFpActor('skeleton_soldier', { rank: 1, pose, tMs: 0 }).buf.data.filter((c) => c === PAL.bone[7]).length;
    expect(count('hit')).toBeGreaterThan(count('idle') * 2);
  });

  it('gibs render in 8 native rotations', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      for (const part of fpGibParts(id)) {
        const sizes = new Set<string>();
        for (let r = 0; r < 8; r++) {
          const sp = renderFpGib(id, part, 1, r);
          expect(sp.buf.data.some(opaque), `${id} ${part}`).toBe(true);
          expect(sp.buf.data.every((c) => !opaque(c) || isOnPalette(c))).toBe(true);
          sizes.add(`${sp.buf.w}x${sp.buf.h}`);
        }
        expect(sizes.size, `${id} ${part}`).toBeGreaterThan(1);
        expect(renderFpGib(id, part, 1, 9)).toBe(renderFpGib(id, part, 1, 1));
      }
    }
  });

  it('swarms hold 3–7 rats and the seed varies the swarm', () => {
    expect(ratCount(0)).toBe(5);
    for (let s = 1; s < 40; s++) {
      expect(ratCount(s)).toBeGreaterThanOrEqual(3);
      expect(ratCount(s)).toBeLessThanOrEqual(7);
    }
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => renderFpActor('bone_rat_swarm', { rank: 2, pose: 'idle', tMs: 0, seed }).buf.w);
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });

  it('shares cels across seeds unless the seed changes the drawing (the swarm)', () => {
    expect(renderFpActor('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, seed: 123 })).toBe(renderFpActor('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0 }));
    expect(renderFpActor('bone_rat_swarm', { rank: 1, pose: 'idle', tMs: 0, seed: 3 })).not.toBe(renderFpActor('bone_rat_swarm', { rank: 1, pose: 'idle', tMs: 0 }));
  });

  it('knows its ids', () => {
    expect(isOssuaryEnemy('ghoul')).toBe(true);
    expect(isOssuaryEnemy('choir_of_teeth')).toBe(true);
    expect(isOssuaryEnemy('vicar_sanguis')).toBe(false);
  });
});

describe('rig', () => {
  it('two-bone IK reaches reachable targets and keeps bone lengths', () => {
    const { mid, end } = ik2([0, 0, 0], [10, 20, 5], 15, 14, [0, 0, -1]);
    expect(len3(sub(mid, [0, 0, 0]))).toBeCloseTo(15, 3);
    expect(len3(sub(end, mid))).toBeCloseTo(14, 3);
    expect(len3(sub(end, [10, 20, 5]))).toBeLessThan(1e-6);
  });

  it('plants the feet on the floor and projects nearer things bigger', () => {
    const d = humanDims(85, 7.5);
    const r = solveRig(d, restPose(d), 1.5);
    expect(r.legL.c[1]).toBeCloseTo(-d.ankleH, 3);
    expect(r.legR.c[1]).toBeCloseTo(-d.ankleH, 3);
  });
});

describe('front-view painter', () => {
  it('rasterises natively: the same capsule is proportionally bigger at a bigger scale', () => {
    const area = (ppu: number) => {
      const g = new GlowBuffer(200, 200);
      const p = new Painter(g, ppu, 100, 100, 3);
      p.capsule(-10, -20, 10, 20, 4, 4, { ramp: 'bone', base: 4 });
      return g.data.filter(opaque).length;
    };
    const a = area(100);
    const b = area(200);
    expect(b / a).toBeGreaterThan(3.4);
    expect(b / a).toBeLessThan(4.6);
  });

  it('tracks emissive pixels and clears them when overdrawn', () => {
    const g = new GlowBuffer(20, 20);
    const p = new Painter(g, 100, 10, 10, 3);
    p.glow(() => p.dot(0, 0, PAL.teal[7]!));
    p.dot(2, 2, PAL.bone[4]!);
    expect(g.glow[10 * 20 + 10]).toBe(1);
    const out = finish(g, 10, 10);
    expect(out.emissive?.reduce((a, b) => a + b, 0)).toBe(1);
    const g2 = new GlowBuffer(20, 20);
    const p2 = new Painter(g2, 100, 10, 10, 3);
    p2.glow(() => p2.dot(0, 0, PAL.teal[7]!));
    p2.dot(0, 0, PAL.bone[4]!);
    expect(g2.glow[10 * 20 + 10]).toBe(0);
  });

  it('casts a shadow of a part onto what is behind it', () => {
    const g = new GlowBuffer(40, 40);
    const p = new Painter(g, 100, 20, 20, 3);
    p.ellipse(0, 0, 15, 15, PAL.bone[5]!);
    p.shadowed(() => p.ellipse(-4, -4, 3, 3, PAL.bone[5]!));
    // down-right of the small disc the big one darkened
    expect(g.data.some((c) => c === PAL.bone[4])).toBe(true);
  });

  it('rotates about a pivot and clips', () => {
    const g = new GlowBuffer(40, 40);
    const p = new Painter(g, 100, 20, 20, 3);
    p.with({ angle: Math.PI / 2 }, () => p.dot(10, 0, PAL.bone[4]!));
    expect(opaque(g.get(20, 30))).toBe(true);
    p.clipTo((u) => u < 0, () => p.capsule(-8, 0, 8, 0, 2, 2, { ramp: 'bone', base: 4 }));
    expect(opaque(g.get(14, 20))).toBe(true);
    expect(opaque(g.get(26, 20))).toBe(false);
  });

  it('finish crops to the art, outlines in ink (or a fogged dark), adds a contact shadow, keeps the origin', () => {
    const g = new GlowBuffer(50, 50);
    const p = new Painter(g, 100, 25, 40, 3);
    p.capsule(0, 0, 0, -20, 3, 3, { ramp: 'bone', base: 4 });
    const out = finish(g, 25, 40);
    expect(out.buf.w).toBeLessThan(15);
    expect(out.buf.get(0, Math.floor(out.buf.h / 2))).toBe(PAL.stone[0]);
    expect(out.oy).toBeGreaterThanOrEqual(out.buf.h - 5);
    const g2 = new GlowBuffer(50, 50);
    const p2 = new Painter(g2, 100, 25, 40, 3);
    p2.capsule(0, 0, 0, -20, 3, 3, { ramp: 'bone', base: 4 });
    const out2 = finish(g2, 25, 40, { outlineColor: PAL.stone[1]!, contact: { cx: 0, rx: 12, ry: 2 } });
    expect(out2.buf.w).toBeGreaterThan(20);
    expect(out2.buf.data.includes(PAL.stone[1]!)).toBe(true);
  });

  it('hit flash brightens and rims the silhouette in bone white', () => {
    const g = new GlowBuffer(30, 30);
    const p = new Painter(g, 100, 15, 15, 3);
    p.ellipse(0, 0, 10, 10, PAL.stone[5]!);
    hitFlash(g, 0.55);
    expect(g.get(15, 6)).toBe(PAL.bone[7]);
    expect(g.get(15, 15)).toBe(PAL.stone[7]);
  });
});
