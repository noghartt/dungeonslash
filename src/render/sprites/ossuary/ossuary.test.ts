import { describe, expect, it } from 'vitest';
import type { CreatureId, CreaturePartId } from '../../../data/ids';
import { PAL, PALETTE_U32 } from '../../pixel/palette';
import type { PixelBuffer } from '../../pixel/buffer';
import { getEnemy } from '../../../data/enemies';
import { getSkill } from '../../../data/skills';
import { createEnemyActor } from '../index';
import { ACTOR_ANIMS, type ActorAnim, type ActorEvent } from '../types';
import { FRAMES, OssuaryActor } from './actor';
import { actors } from './actors';
import { animOf, frameState, renderFrame, rootIn } from './kit/model';
import { MODELS } from './models';
import { ratsFor } from './rat-swarm';

/**
 * What the sim asks of each creature, read from its registry (src/data/enemies, src/data/skills): the SkillAnim of
 * every skill it can use in any phase, the parts it can lose, its forms and its footprint.
 */
interface Ask {
  anims: ActorAnim[];
  severable: CreaturePartId[];
  /** parts that cannot come off but can be destroyed, and that are not vital (the body dies with a vital one) */
  destroyable: CreaturePartId[];
  forms: string[];
  ranks: 1 | 2;
}
const OSSUARY_IDS: CreatureId[] = [
  'skeleton_soldier', 'skeleton_archer', 'ghoul', 'bone_rat_swarm', 'crypt_acolyte', 'grave_knight', 'mimic', 'summoned_bone_thrall',
  'bone_warden', 'rat_mother', 'choir_of_teeth',
];
const SIM: Record<string, Ask> = Object.fromEntries(
  OSSUARY_IDS.map((id) => {
    const def = getEnemy(id);
    const uses = [...def.skills, ...(def.phases ?? []).flatMap((p) => p.skills ?? [])];
    const anims = [...new Set(uses.map((u) => getSkill(u.skillId).anim))];
    return [
      id,
      {
        anims,
        severable: def.parts.filter((p) => p.severable).map((p) => p.id),
        destroyable: def.parts.filter((p) => !p.severable && !p.vital).map((p) => p.id),
        forms: ['', ...(def.phases ?? []).map((p) => p.form ?? '')],
        ranks: def.size,
      } satisfies Ask,
    ];
  }),
);
const BASE: ActorAnim[] = ['idle', 'walk', 'advance', 'retreat', 'hit', 'stagger', 'dodge', 'death', 'dead'];
const IDS = Object.keys(SIM) as CreatureId[];
const PALETTE = new Set(PALETTE_U32);

function opaque(buf: PixelBuffer): number {
  let n = 0;
  for (const c of buf.data) if (c >>> 24) n++;
  return n;
}

function offPalette(buf: PixelBuffer): number {
  let n = 0;
  for (const c of buf.data) if (c >>> 24 && (c >>> 24 !== 255 || !PALETTE.has(c))) n++;
  return n;
}

/** opaque pixels on the outermost ring of the frame = the art is cut off by its canvas */
function clipped(buf: PixelBuffer): number {
  let n = 0;
  for (let x = 0; x < buf.w; x++) if (buf.get(x, 0) >>> 24 || buf.get(x, buf.h - 1) >>> 24) n++;
  for (let y = 0; y < buf.h; y++) if (buf.get(0, y) >>> 24 || buf.get(buf.w - 1, y) >>> 24) n++;
  return n;
}

/** the same for an actor's trimmed frame: where its box sits on the full canvas tells whether the art reached an edge */
function cutOff(a: OssuaryActor): boolean {
  const f = a.frame();
  const [rx, ry] = rootIn(a.model, a.facing);
  const x0 = rx - f.anchor[0];
  const y0 = ry - f.anchor[1];
  return x0 <= 0 || y0 <= 0 || x0 + f.buf.w >= a.size.w || y0 + f.buf.h >= a.size.h;
}

const same = (a: PixelBuffer, b: PixelBuffer): boolean => a.w === b.w && a.h === b.h && a.data.every((c, i) => c === b.data[i]);

function at(id: CreatureId, anim: ActorAnim, ms: number, opts = {}): OssuaryActor {
  const a = createEnemyActor(id, opts) as OssuaryActor;
  a.play(anim, { loop: false });
  if (ms > 0) a.update(ms);
  return a;
}

describe('ossuary actors: registry and coverage', () => {
  it('registers all eleven creatures with real art', () => {
    expect(Object.keys(actors).sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      const a = createEnemyActor(id);
      expect(a.placeholder, id).toBeFalsy();
      expect(a).toBeInstanceOf(OssuaryActor);
      expect(a.id).toBe(id);
      expect(a.ranks, id).toBe(SIM[id]!.ranks);
    }
  });

  it('implements every base anim and every anim the sim skills use, without fallback', () => {
    for (const id of IDS) {
      const a = createEnemyActor(id);
      for (const anim of [...BASE, ...SIM[id]!.anims]) expect(a.anims, `${id} ${anim}`).toContain(anim);
      if (SIM[id]!.forms.length > 1) expect(a.anims, `${id} transform`).toContain('transform');
      // the model's forms are the sim's phases, by name and in order
      expect(MODELS.find((m) => m.id === id)!.forms ?? [''], `${id} forms`).toEqual(SIM[id]!.forms);
      for (const anim of a.anims) expect(ACTOR_ANIMS).toContain(anim);
    }
  });

  it('gives every attack a wind-up before and a recovery after its impact or release', () => {
    for (const id of IDS) {
      const a = createEnemyActor(id);
      for (const anim of SIM[id]!.anims) {
        const tm = a.timing(anim);
        const moment = tm.impact ?? tm.release;
        expect(moment, `${id} ${anim} has no impact/release`).toBeDefined();
        expect(moment!, `${id} ${anim}`).toBeGreaterThan(0.15);
        expect(moment!, `${id} ${anim}`).toBeLessThan(0.8);
        expect(tm.loop).toBe(false);
        expect(tm.duration).toBeGreaterThanOrEqual(500);
      }
    }
  });

  it('faces the hero (left) except the summoned thrall, which stands on the hero side', () => {
    for (const id of IDS) expect(createEnemyActor(id).facing, id).toBe(id === 'summoned_bone_thrall' ? 'right' : 'left');
    expect(createEnemyActor('summoned_bone_thrall', { facing: 'left' }).facing).toBe('left');
  });
});

describe('ossuary actors: frames', () => {
  it('draws every animation of every creature and form on-palette, unclipped and deterministic', () => {
    for (const m of MODELS) {
      for (const form of m.forms ?? ['']) {
        for (const name of Object.keys(m.anims)) {
          const a = animOf(m, name);
          const times = new Set([0, a.duration * 0.25, a.duration * 0.5, a.duration * 0.75, a.duration, ...Object.values(a.marks ?? {})]);
          for (const t of times) {
            const s = frameState(name, t, { form, clock: 4321 + t });
            const buf = renderFrame(m, s);
            const where = `${m.id}${form ? '/' + form : ''} ${name}@${Math.round(t)}`;
            expect(opaque(buf), where).toBeGreaterThan(40);
            expect(offPalette(buf), `${where} off-palette`).toBe(0);
            expect(clipped(buf), `${where} clipped by its ${m.w}x${m.h} canvas`).toBe(0);
          }
        }
      }
      const s = frameState('idle', 777);
      expect(same(renderFrame(m, s), renderFrame(m, s)), `${m.id} deterministic`).toBe(true);
    }
  }, 60_000);

  it('keeps its feet on the floor line while standing', () => {
    for (const id of IDS) {
      const a = createEnemyActor(id);
      a.update(100);
      const f = a.frame();
      let lowest = -1;
      for (let y = f.buf.h - 1; y >= 0 && lowest < 0; y--) for (let x = 0; x < f.buf.w; x++) if (f.buf.get(x, y) >>> 24) lowest = y;
      // the ink outline may sit one pixel below the anchor row
      expect(Math.abs(lowest - f.anchor[1]), id).toBeLessThanOrEqual(2);
    }
  });

  it('mirrors the anchor and the attach points with the facing', () => {
    for (const id of IDS) {
      const a = createEnemyActor(id);
      const l = a.frame({ flip: true });
      const r = a.frame({ flip: false });
      // frames are trimmed to the art: the anchor lies inside each, and the two are mirror images about it
      for (const f of [l, r]) {
        expect(f.anchor[0]).toBeGreaterThanOrEqual(0);
        expect(f.anchor[0]).toBeLessThan(f.buf.w);
        expect(f.anchor[1]).toBeLessThan(f.buf.h);
        expect(f.buf.w).toBeLessThanOrEqual(a.size.w);
        expect(f.buf.h).toBeLessThanOrEqual(a.size.h);
      }
      expect(l.buf.w).toBe(r.buf.w);
      expect(l.anchor[0]).toBe(r.buf.w - 1 - r.anchor[0]);
      const hl = a.attach('head', { flip: true })!;
      const hr = a.attach('head', { flip: false })!;
      expect(hl[0]).toBe(-hr[0] || 0);
      expect(hl[1]).toBe(hr[1]);
      for (const p of ['chest', 'mouth', 'weapon', 'weaponTip', 'overhead', 'muzzle'] as const) expect(a.attach(p), `${id} ${p}`).toBeDefined();
      expect(a.attach('anchor')).toEqual([0, 0]);
    }
  });

  it('draws into a scene buffer and flags emissive and occlusion masks', () => {
    const scene = new (createEnemyActor('skeleton_soldier').frame().buf.constructor as new (w: number, h: number) => PixelBuffer)(320, 200);
    const emissive = new Uint8Array(320 * 200);
    const occlusion = new Uint8Array(320 * 200);
    createEnemyActor('skeleton_soldier').draw(scene, 160, 180, { emissive, occlusion });
    expect(occlusion.reduce((n, v) => n + v, 0)).toBe(opaque(scene));
    const glow = emissive.reduce((n, v) => n + v, 0);
    expect(glow).toBeGreaterThan(0);
    expect(glow).toBeLessThan(12);
  });

  it('gives the lit ones lights', () => {
    expect(createEnemyActor('crypt_acolyte').lights(100, 200)).toHaveLength(1);
    expect(createEnemyActor('bone_warden').lights(100, 200)[0]!.radius).toBeLessThan(createEnemyActor('bone_warden', { phase: 1 }).lights(100, 200)[0]!.radius);
    expect(createEnemyActor('skeleton_soldier').lights(0, 0)).toEqual([]);
    const l = createEnemyActor('crypt_acolyte').lights(100, 200)[0]!;
    // the candle is in front of an actor facing left
    expect(l.x).toBeLessThan(100);
  });
});

describe('ossuary actors: timing and events', () => {
  it('fires impact/release then done in order, at the moment itself, and returns to idle', () => {
    for (const id of IDS) {
      for (const anim of SIM[id]!.anims) {
        const a = createEnemyActor(id) as OssuaryActor;
        const tm = a.timing(anim);
        const seen: [ActorEvent['type'], number][] = [];
        a.play(anim, { onEvent: (e) => seen.push([e.type, a.time]) });
        // one coarse step past the end: the events must still come in order, each at its own time
        a.update(tm.duration + 50);
        const expected: ActorEvent['type'][] = [];
        const moments = ([['release', tm.release], ['impact', tm.impact]] as const).filter(([, v]) => v !== undefined).sort((x, y) => x[1]! - y[1]!);
        for (const [type] of moments) expected.push(type);
        expected.push('done');
        expect(seen.map(([type]) => type), `${id} ${anim}`).toEqual(expected);
        moments.forEach(([, frac], i) => expect(seen[i]![1], `${id} ${anim}`).toBeCloseTo(frac! * tm.duration, 3));
        expect(a.anim, `${id} ${anim}`).toBe('idle');
      }
    }
  });

  it('shows the strike pose inside the impact callback (not the wind-up, not the end of the step)', () => {
    const a = createEnemyActor('skeleton_soldier') as OssuaryActor;
    const tm = a.timing('swing_light');
    const impactMs = tm.impact! * tm.duration;
    const windup = at('skeleton_soldier', 'swing_light', impactMs - 90).attach('weaponTip')!;
    // reference: walked there in small steps and stopped on the impact frame
    const ref = createEnemyActor('skeleton_soldier') as OssuaryActor;
    ref.play('swing_light');
    for (let t = 0; t < impactMs - 0.01; t += impactMs / 40) ref.update(impactMs / 40);
    const strike = ref.attach('weaponTip')!;
    const strikeFrame = ref.frame().buf;
    let tip: readonly [number, number] | undefined;
    let frame: PixelBuffer | undefined;
    a.play('swing_light', { onEvent: (e) => e.type === 'impact' && ((tip = a.attach('weaponTip')), (frame = a.frame().buf)) });
    // one coarse step far past the end of the clip
    a.update(5000);
    expect(tip).toEqual(strike);
    expect(same(frame!, strikeFrame)).toBe(true);
    // facing left: the strike reaches further toward the hero (smaller x) and lower than the raised blade
    expect(tip![0]).toBeLessThan(windup[0] - 15);
    expect(tip![1]).toBeGreaterThan(windup[1] + 15);
  });

  it('keeps its frames: an idle loop is rendered once, corpses once, and actors of a kind share them', () => {
    FRAMES.clear();
    const a = createEnemyActor('ghoul') as OssuaryActor;
    const first = new Set<PixelBuffer>();
    for (let i = 0; i < 400; i++) {
      a.update(1000 / 60);
      first.add(a.frame().buf);
    }
    const size = FRAMES.size;
    // 12 fps: never more than one render per animation frame
    expect(first.size).toBeLessThanOrEqual(Math.ceil((400 / 60) * 12) + 1);
    for (let i = 0; i < 1200; i++) {
      a.update(1000 / 60);
      a.frame();
    }
    // the loop has come round: nothing new was rendered after its first cycle
    expect(FRAMES.size).toBeLessThanOrEqual(size + 12);
    const settled = FRAMES.size;
    const b = createEnemyActor('ghoul') as OssuaryActor;
    for (let i = 0; i < 600; i++) {
      b.update(1000 / 60);
      b.frame();
    }
    expect(FRAMES.size).toBe(settled);
    // a marked actor does not pollute the shared frames of the unmarked one
    b.setParts({ armL: 'severed' });
    expect(b.frame().buf).not.toBe(a.frame().buf);
    const dead = createEnemyActor('ghoul') as OssuaryActor;
    dead.play('death');
    dead.update(10_000);
    const corpse = dead.frame().buf;
    for (let i = 0; i < 60; i++) {
      dead.update(50);
      expect(dead.frame().buf).toBe(corpse);
    }
    expect(FRAMES.byteLength).toBeLessThanOrEqual(32 * 1024 * 1024);
    // a trimmed ghoul frame is a fraction of its 216x128 canvas
    expect(a.frame().buf.data.byteLength).toBeLessThan(216 * 128 * 4 * 0.5);
  });

  it('renders the same frames however finely time is stepped', () => {
    for (const id of ['ghoul', 'mimic', 'choir_of_teeth'] as const) {
      const coarse = createEnemyActor(id, { seed: 3 }) as OssuaryActor;
      const fine = createEnemyActor(id, { seed: 3 }) as OssuaryActor;
      coarse.play('bite');
      fine.play('bite');
      coarse.update(300);
      for (let i = 0; i < 20; i++) fine.update(15);
      expect(same(coarse.frame().buf, fine.frame().buf), id).toBe(true);
      expect(coarse.attach('mouth')).toEqual(fine.attach('mouth'));
    }
  });

  it('lets a listener chain the next animation, respects speed, loops on request', () => {
    const a = createEnemyActor('ghoul') as OssuaryActor;
    let done = 0;
    a.play('claw', { speed: 2, onEvent: (e) => e.type === 'done' && (done++, a.play('hit')) });
    a.update(a.timing('claw').duration / 2 + 1);
    expect(done).toBe(1);
    expect(a.anim).toBe('hit');
    const b = createEnemyActor('ghoul') as OssuaryActor;
    let impacts = 0;
    b.play('claw', { loop: true, onEvent: (e) => e.type === 'impact' && impacts++ });
    for (let i = 0; i < 100; i++) b.update(b.timing('claw').duration / 20);
    expect(impacts).toBe(5);
    expect(b.anim).toBe('claw');
    expect(b.time).toBeLessThan(b.timing('claw').duration);
  });

  it('ends death on the dead pose and transform on the next form', () => {
    for (const id of IDS) {
      const a = createEnemyActor(id) as OssuaryActor;
      a.play('death');
      a.update(10000);
      expect(a.anim, id).toBe('dead');
      a.update(500);
      expect(a.anim, id).toBe('dead');
      const forms = SIM[id]!.forms.length;
      const b = createEnemyActor(id) as OssuaryActor;
      for (let p = 1; p < forms; p++) {
        const before = b.frame().buf;
        b.play('transform');
        b.update(10000);
        expect(b.phaseIndex, id).toBe(p);
        expect(b.anim).toBe('idle');
        expect(same(before, b.frame().buf), `${id} form ${p} looks different`).toBe(false);
      }
      expect(createEnemyActor(id, { phase: 9 })).toBeTruthy();
    }
  });

  it('falls back along the contract chain for anims it does not have', () => {
    const a = createEnemyActor('skeleton_soldier') as OssuaryActor;
    a.play('bite');
    expect(a.anim).toBe('bite');
    expect(a.playing).toBe('swing_light');
    expect(a.timing('bite')).toEqual(a.timing('swing_light'));
  });
});

describe('ossuary actors: parts, gibs, state', () => {
  it('severs every severable part: the frame changes, a gib comes off, the point is gone', () => {
    for (const id of IDS) {
      for (const part of SIM[id]!.severable) {
        const a = createEnemyActor(id) as OssuaryActor;
        a.update(50);
        const whole = a.frame().buf;
        expect(a.attach(part), `${id} ${part}`).toBeDefined();
        const gib = a.detach(part);
        expect(gib, `${id} ${part}`).toBeDefined();
        expect(opaque(gib!.buf), `${id} ${part} gib`).toBeGreaterThan(12);
        expect(offPalette(gib!.buf)).toBe(0);
        expect(gib!.pivot[0]).toBeGreaterThanOrEqual(-2);
        expect(gib!.pivot[0]).toBeLessThanOrEqual(gib!.buf.w + 2);
        expect(gib!.part).toBe(part);
        expect(gib!.blood).not.toBe('none');
        const cut = a.frame().buf;
        expect(same(whole, cut), `${id} -${part} looks the same`).toBe(false);
        expect(opaque(cut)).toBeLessThan(opaque(whole) + 40);
        expect(a.attach(part)).toBeUndefined();
        expect(a.detach(part)).toBeUndefined();
        // and it still animates through everything without the part
        for (const anim of a.anims) {
          const f = at(id, anim, a.timing(anim).duration * 0.45);
          f.setParts({ [part]: 'severed' });
          expect(opaque(f.frame().buf), `${id} -${part} ${anim}`).toBeGreaterThan(40);
          expect(cutOff(f), `${id} -${part} ${anim} clipped`).toBe(false);
        }
      }
    }
  }, 60_000);

  it('draws destroyed parts that cannot come off (lid, brood sac, mouths)', () => {
    for (const id of IDS) {
      for (const part of SIM[id]!.destroyable) {
        const a = createEnemyActor(id) as OssuaryActor;
        const whole = a.frame().buf;
        expect(a.detach(part), `${id} ${part} is not severable`).toBeUndefined();
        a.setParts({ [part]: 'mangled' });
        expect(same(whole, a.frame().buf), `${id} ${part} destroyed looks the same`).toBe(false);
      }
    }
  });

  it('decapitates: the head gib leaves, nothing is drawn above the neck', () => {
    const a = createEnemyActor('skeleton_soldier') as OssuaryActor;
    // how far above the feet the frame reaches (frames are trimmed to the art)
    const reach = () => a.frame().anchor[1];
    const before = reach();
    const head = a.detach('head')!;
    expect(head.from[1]).toBeLessThan(-55);
    expect(reach()).toBeLessThan(before - 8);
  });

  it('hands the strike to the other arm when the weapon arm is gone', () => {
    const whole = at('skeleton_soldier', 'swing_light', 334);
    const maimed = at('skeleton_soldier', 'swing_light', 334);
    maimed.setParts({ armR: 'severed' });
    expect(maimed.attach('weaponTip')).toBeUndefined();
    // the far hand is now where the strike is: well forward of where it idles
    expect(maimed.attach('offhand')![0]).toBeLessThan(whole.attach('offhand')![0] - 8);
  });

  it('thins the swarm with its health instead of severing', () => {
    expect([1, 0.8, 0.5, 0.3, 0.05].map(ratsFor)).toEqual([7, 6, 4, 3, 3]);
    const a = createEnemyActor('bone_rat_swarm') as OssuaryActor;
    const full = opaque(a.frame().buf);
    a.setHealth(0.3);
    expect(opaque(a.frame().buf)).toBeLessThan(full * 0.8);
  });

  it('wears statuses, wounds and blood on its own pixels, still on-palette', () => {
    const base = createEnemyActor('ghoul') as OssuaryActor;
    const plain = base.frame().buf;
    for (const status of ['burn', 'frostbite', 'blight', 'stun'] as const) {
      const a = createEnemyActor('ghoul') as OssuaryActor;
      a.setStatuses([status]);
      expect(same(plain, a.frame().buf), status).toBe(false);
      expect(offPalette(a.frame().buf), status).toBe(0);
    }
    const burning = createEnemyActor('ghoul');
    burning.setStatuses(['burn']);
    expect(burning.frame().emissive.length).toBeGreaterThan(base.frame().emissive.length);
    const hurt = createEnemyActor('ghoul');
    hurt.setParts({ armR: 'mangled' });
    hurt.setCondition({ bloodied: 0.6 });
    expect(same(plain, hurt.frame().buf)).toBe(false);
    expect(offPalette(hurt.frame().buf)).toBe(0);
    // shocked flickers: some frames differ
    const shocked = createEnemyActor('ghoul') as OssuaryActor;
    shocked.setStatuses(['shocked']);
    let differ = 0;
    for (let i = 0; i < 12; i++) {
      shocked.update(83);
      base.update(83);
      if (!same(base.frame().buf, shocked.frame().buf)) differ++;
    }
    expect(differ).toBeGreaterThan(0);
  });

  it('honours the gore setting: dry stumps and no soaking when off', () => {
    const cut = (gore: 'off' | 'reduced' | 'full') => {
      const a = createEnemyActor('ghoul') as OssuaryActor;
      a.setCondition({ gore, bloodied: 0.8 });
      a.setParts({ armR: 'severed', legL: 'mangled' });
      return a.frame().buf;
    };
    const blood = new Set([3, 4, 5, 6, 7].map((i) => PAL.blood[i]!));
    const wet = (b: PixelBuffer) => b.data.reduce((n, c) => n + (blood.has(c) ? 1 : 0), 0);
    const base = wet(createEnemyActor('ghoul').frame().buf);
    expect(wet(cut('full'))).toBeGreaterThan(wet(cut('reduced')));
    expect(wet(cut('reduced'))).toBeGreaterThan(wet(cut('off')));
    // off: nothing wetter than the creature's own design
    expect(wet(cut('off'))).toBeLessThanOrEqual(base);
  });

  it('follows the sim phase by index or by form key', () => {
    const a = createEnemyActor('choir_of_teeth') as OssuaryActor;
    a.setForm('crescendo');
    expect(a.phaseIndex).toBe(2);
    a.setPhase(0);
    expect(a.phaseIndex).toBe(0);
    a.setForm('nonsense');
    expect(a.phaseIndex).toBe(0);
  });

  it('picks variants by seed or by name', () => {
    const frames = ['helm', 'rags', 'veteran'].map((variant) => createEnemyActor('skeleton_soldier', { variant }).frame().buf);
    expect(same(frames[0]!, frames[1]!)).toBe(false);
    expect(same(frames[1]!, frames[2]!)).toBe(false);
    // actors of one kind are out of step, so compare the seeded variant at the same clock
    const bySeed = [0, 1, 2].map((seed) => renderFrame(MODELS[0]!, frameState('idle', 0, { variant: seed })));
    const byName = [0, 1, 2].map((variant) => renderFrame(MODELS[0]!, frameState('idle', 0, { variant })));
    bySeed.forEach((b, i) => expect(same(b, byName[i]!)).toBe(true));
    expect(same(createEnemyActor('skeleton_soldier', { seed: 4 }).frame().buf, createEnemyActor('skeleton_soldier', { seed: 4 }).frame().buf)).toBe(true);
  });
});
