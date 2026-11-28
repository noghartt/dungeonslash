import { describe, expect, it } from 'vitest';
import { createRng, seedRng } from '../../core/rng';
import { BODY_PARTS, EYES, LIMBS, PROSTHETICS, PROSTHETIC_SOCKETS, WOUNDS } from '../../data/ids';
import type { BodyPartId, DamageType, LimbId, WoundId } from '../../data/ids';
import { SEPSIS_AFTER_ROOMS, WOUND_DEFS } from '../../data/body';
import { blankHero, partHpSplit } from '../defaults';
import type { Body, GenContext } from '../types';
import {
  addWound,
  adjustBodyMax,
  applyDamageToPart,
  bodyModifiers,
  canFlee,
  clampBody,
  createBody,
  damageEye,
  eyeState,
  fitProsthetic,
  healBody,
  healWound,
  heartAttack,
  injuryChance,
  removeProsthetic,
  isBlind,
  partMaxHp,
  severLimb,
  tickPersistentStatuses,
  tickWounds,
  totalHp,
  treatWoundWithItem,
  usableHands,
  validateBody,
} from './index';
import type { PartDamageOptions } from './index';

const ctx = (seed = 1): GenContext => ({ rng: seedRng(seed), ids: { next: 1 } });
const opts = (o: Partial<PartDamageOptions> = {}): PartDamageOptions => ({
  maxHp: 100,
  damageType: 'fire',
  injuryResist: 0,
  deathblowResist: 60,
  ...o,
});

describe('part HP', () => {
  it('splits max HP by share and sums to max', () => {
    for (const max of [10, 37, 100, 101, 123, 999]) {
      let sum = 0;
      for (const p of BODY_PARTS) sum += partMaxHp(max, p);
      expect(sum).toBe(max);
      for (const p of BODY_PARTS) expect(partMaxHp(max, p)).toBe(partHpSplit(max)[p]);
    }
    expect(partMaxHp(100, 'head')).toBe(12);
    expect(partMaxHp(100, 'torso')).toBe(36);
    expect(partMaxHp(100, 'armL')).toBe(13);
  });

  it('creates a full body and clamps to a lower max', () => {
    const body = createBody(100);
    expect(totalHp(body)).toBe(100);
    expect(validateBody(body)).toEqual([]);
    clampBody(body, 50);
    expect(totalHp(body)).toBe(50);
    expect(validateBody(body)).toEqual([]);
  });
});

describe('applyDamageToPart', () => {
  it('removes HP from the part without side effects for non-physical damage', () => {
    const body = createBody(100);
    const r = applyDamageToPart(body, 'armL', 5, opts(), ctx());
    expect(r).toMatchObject({ dealt: 5, overflow: 0, previous: 'ok', condition: 'ok', wounds: [], dead: false });
    expect(body.parts.armL.hp).toBe(7); // 1 + (13 − 7)
  });

  it('mangles a limb at 0 and overflows half the excess to the torso', () => {
    const body = createBody(100);
    const r = applyDamageToPart(body, 'legR', 23, opts(), ctx());
    expect(r.dealt).toBe(13);
    expect(r.condition).toBe('mangled');
    expect(r.overflow).toBe(5);
    expect(body.parts.torso.hp).toBe(31);
    expect(r.wounds.map((w) => w.type)).toEqual(['mangled']);
    expect(canFlee(body)).toBe(false);
    expect(validateBody(body)).toEqual([]);
  });

  it('overflows 50% of damage to a mangled limb', () => {
    const body = createBody(100);
    addWound(body, 'mangled', ctx(), { part: 'armR' });
    const r = applyDamageToPart(body, 'armR', 10, opts(), ctx());
    expect(r.dealt).toBe(0);
    expect(r.overflow).toBe(5);
    expect(body.parts.torso.hp).toBe(31);
    expect(usableHands(body)).toEqual({ mainHand: false, offHand: true, twoHanded: false });
  });

  it('severs a mangled limb on big hits (and never with cannotBeSevered)', () => {
    let severed = 0;
    let ironSevered = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const body = createBody(100);
      const c = ctx(seed);
      addWound(body, 'mangled', c, { part: 'armL' });
      const r = applyDamageToPart(body, 'armL', 10, opts({ damageType: 'slash', crit: true }), c);
      if (r.condition === 'severed') {
        severed++;
        expect(r.wounds.some((w) => w.type === 'severed')).toBe(true);
        expect(body.wounds.some((w) => w.type === 'mangled')).toBe(false);
      }
      expect(validateBody(body)).toEqual([]);
      const b2 = createBody(100);
      addWound(b2, 'mangled', c, { part: 'armL' });
      if (applyDamageToPart(b2, 'armL', 10, opts({ damageType: 'slash', crit: true, cannotBeSevered: true, severChance: 1 }), c).condition === 'severed') ironSevered++;
    }
    expect(severed).toBeGreaterThan(50);
    expect(severed).toBeLessThan(150);
    expect(ironSevered).toBe(0);
  });

  it('severChance 1 always severs a mangled limb; injuryResist lowers it', () => {
    const body = createBody(100);
    addWound(body, 'mangled', ctx(), { part: 'legL' });
    expect(applyDamageToPart(body, 'legL', 1, opts({ damageType: 'blunt', severChance: 1 }), ctx()).condition).toBe('severed');
    let resisted = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const b = createBody(100);
      addWound(b, 'mangled', ctx(seed), { part: 'legL' });
      if (applyDamageToPart(b, 'legL', 1, opts({ damageType: 'blunt', severChance: 1, injuryResist: 90 }), ctx(seed)).condition !== 'severed') resisted++;
    }
    expect(resisted).toBeGreaterThan(70);
  });

  it('enters Death’s Door when head or torso reaches 0, then rolls deathblows', () => {
    const body = createBody(100);
    const r = applyDamageToPart(body, 'head', 50, opts(), ctx());
    expect(r.dealt).toBe(12);
    expect(r.enteredDeathsDoor).toBe(true);
    expect(body.deathsDoor).toBe(true);
    expect(r.dead).toBe(false);
    expect(validateBody(body)).toEqual([]);

    const certain = applyDamageToPart(structuredClone(body), 'torso', 5, opts({ deathblowResist: 0 }), ctx());
    expect(certain.dead).toBe(true);
    expect(certain.deathblowResisted).toBe(false);

    let survived = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const r2 = applyDamageToPart(structuredClone(body), 'torso', 5, opts({ deathblowResist: 60 }), ctx(seed));
      if (r2.deathblowResisted) survived++;
      expect(r2.dead).toBe(!r2.deathblowResisted);
    }
    expect(survived / 400).toBeGreaterThan(0.5);
    expect(survived / 400).toBeLessThan(0.7);
  });

  it('clamps deathblowResist to 95%', () => {
    const body = createBody(100);
    applyDamageToPart(body, 'torso', 99, opts(), ctx());
    let dead = 0;
    for (let seed = 1; seed <= 400; seed++) if (applyDamageToPart(structuredClone(body), 'torso', 1, opts({ deathblowResist: 500 }), ctx(seed)).dead) dead++;
    expect(dead).toBeGreaterThan(5);
  });

  it('overflow from a limb can trigger the deathblow roll', () => {
    const body = createBody(100);
    applyDamageToPart(body, 'torso', 36, opts(), ctx());
    addWound(body, 'mangled', ctx(), { part: 'armL' });
    const r = applyDamageToPart(body, 'armL', 10, opts({ deathblowResist: 0 }), ctx());
    expect(r.overflow).toBe(0); // the torso had no HP left to lose
    expect(r.dead).toBe(true);
  });

  it('reports the HP the torso actually lost to overflow', () => {
    const body = createBody(100);
    applyDamageToPart(body, 'torso', 35, opts(), ctx());
    addWound(body, 'mangled', ctx(), { part: 'armL' });
    const r = applyDamageToPart(body, 'armL', 10, opts(), ctx());
    expect(r.overflow).toBe(1);
    expect(r.enteredDeathsDoor).toBe(true);
    expect(body.parts.torso.hp).toBe(0);
  });

  it('injuryResist is percent points off the chance', () => {
    expect(injuryChance(0.1, 20)).toBe(0);
    expect(injuryChance(0.35, 10)).toBeCloseTo(0.25);
    expect(injuryChance(0.1, -20)).toBeCloseTo(0.3);
    expect(injuryChance(1.5, 0)).toBe(1);
    let fractures = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const body = createBody(100);
      if (applyDamageToPart(body, 'legL', 5, opts({ damageType: 'slash', injuryResist: 20 }), ctx(seed)).wounds.length) fractures++;
    }
    expect(fractures).toBe(0);
  });

  it('physical head hits can injure eyes and concuss; fire does not', () => {
    const wounds = new Set<WoundId>();
    for (let seed = 1; seed <= 300; seed++) {
      const body = createBody(100);
      const r = applyDamageToPart(body, 'head', 5, opts({ damageType: 'blunt', crit: true }), ctx(seed));
      for (const w of r.wounds) wounds.add(w.type);
      expect(validateBody(body)).toEqual([]);
      const b2 = createBody(100);
      expect(applyDamageToPart(b2, 'head', 5, opts({ damageType: 'fire', crit: true }), ctx(seed)).wounds).toEqual([]);
    }
    expect(wounds.has('eyeInjured')).toBe(true);
    expect(wounds.has('concussion')).toBe(true);
  });

  it('big blunt limb hits fracture', () => {
    let fractures = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const body = createBody(100);
      const r = applyDamageToPart(body, 'legL', 5, opts({ damageType: 'blunt' }), ctx(seed));
      if (r.wounds.some((w) => w.type === 'fracture')) fractures++;
    }
    expect(fractures / 300).toBeGreaterThan(0.25);
    expect(fractures / 300).toBeLessThan(0.45);
  });

  it('ignores zero, negative and NaN damage', () => {
    const body = createBody(100);
    for (const amount of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(applyDamageToPart(body, 'torso', amount, opts(), ctx()).dealt).toBe(0);
    }
    expect(totalHp(body)).toBe(100);
  });
});

describe('healing', () => {
  it('heals a part up to its max, never a mangled limb', () => {
    const body = createBody(100);
    applyDamageToPart(body, 'armL', 10, opts(), ctx());
    expect(healBody(body, 50, 100, ctx(), 'armL')).toEqual({ healed: 10, leftDeathsDoor: false });
    addWound(body, 'mangled', ctx(), { part: 'armR' });
    expect(healBody(body, 50, 100, ctx(), 'armR').healed).toBe(0);
  });

  it('spreads over damaged parts, worst first', () => {
    const body = createBody(100);
    applyDamageToPart(body, 'torso', 18, opts(), ctx()); // 50%
    applyDamageToPart(body, 'legL', 3, opts(), ctx()); // 77%
    const r = healBody(body, 10, 100, ctx());
    expect(r.healed).toBe(10);
    expect(body.parts.torso.hp).toBe(28);
    expect(body.parts.legL.hp).toBe(10);
    healBody(body, 1000, 100, ctx());
    expect(totalHp(body)).toBe(100);
  });

  it("leaves Death's Door when head and torso are above 0 and adds recovery", () => {
    const body = createBody(100);
    applyDamageToPart(body, 'head', 12, opts(), ctx());
    applyDamageToPart(body, 'torso', 36, opts(), ctx());
    const c = ctx();
    expect(healBody(body, 1, 100, c, 'head').leftDeathsDoor).toBe(false);
    const r = healBody(body, 5, 100, c, 'torso');
    expect(r.leftDeathsDoor).toBe(true);
    expect(body.deathsDoor).toBe(false);
    const rec = body.wounds.find((w) => w.type === 'deathsDoorRecovery');
    expect(rec?.roomsLeft).toBe(3);
    expect(validateBody(body)).toEqual([]);
    tickWounds(body, c);
    tickWounds(body, c);
    expect(tickWounds(body, c).removed.map((w) => w.type)).toEqual(['deathsDoorRecovery']);
  });

  it('heart attack puts the hero on Death’s Door, a second one kills', () => {
    const body = createBody(100);
    expect(heartAttack(body)).toEqual({ dead: false, enteredDeathsDoor: true });
    expect(body.deathsDoor).toBe(true);
    expect(validateBody(body)).toEqual([]);
    expect(heartAttack(body).dead).toBe(true);
  });
});

describe('adjustBodyMax', () => {
  it('moves ok parts by the change of their maximum, never below 1, leaves parts at 0', () => {
    const body = createBody(100);
    body.parts.armL.hp = 2;
    addWound(body, 'mangled', ctx(), { part: 'legL' });
    adjustBodyMax(body, 100, 50);
    expect(body.parts.torso.hp).toBe(partMaxHp(50, 'torso'));
    expect(body.parts.armL.hp).toBe(1);
    expect(body.parts.legL.hp).toBe(0);
    adjustBodyMax(body, 50, 100);
    expect(body.parts.head.hp).toBe(12);
    expect(body.parts.armL.hp).toBe(7); // 1 + (13 − 7)
    expect(validateBody(body)).toEqual([]);
  });
});

describe('eyes, limbs and prosthetics', () => {
  it('eyes go intact → injured → lost and both lost is Blind', () => {
    const body = createBody(100);
    const c = ctx();
    expect(damageEye(body, c, 'eyeL')?.type).toBe('eyeInjured');
    expect(damageEye(body, c, 'eyeL')?.type).toBe('eyeLost');
    expect(damageEye(body, c, 'eyeL')).toBeNull();
    expect(body.wounds.filter((w) => w.eye === 'eyeL').map((w) => w.type)).toEqual(['eyeLost']);
    expect(isBlind(body)).toBe(false);
    damageEye(body, c);
    damageEye(body, c);
    expect(isBlind(body)).toBe(true);
    expect(damageEye(body, c)).toBeNull();
    expect(validateBody(body)).toEqual([]);
    expect(fitProsthetic(body, 'eyeR', 'glass_eye').ok).toBe(true);
    expect(isBlind(body)).toBe(true);
    expect(fitProsthetic(body, 'eyeL', 'glass_eye').ok).toBe(true);
    expect(isBlind(body)).toBe(true);
    // Upgrade: the transplant replaces the glass eye.
    expect(fitProsthetic(body, 'eyeL', 'eldritch_eye').ok).toBe(true);
    expect(body.prosthetics.eyeL).toBe('eldritch_eye');
    expect(eyeState(body, 'eyeL')).toBe('intact');
    expect(isBlind(body)).toBe(false);
    expect(validateBody(body)).toEqual([]);
  });

  it('severed arms need a prosthetic; hooks hold one-handers only', () => {
    const body = createBody(100);
    const c = ctx();
    severLimb(body, 'armR', c);
    expect(usableHands(body)).toEqual({ mainHand: false, offHand: true, twoHanded: false });
    expect(fitProsthetic(body, 'armR', 'peg_leg')).toMatchObject({ ok: false, reason: 'wrong_slot' });
    expect(fitProsthetic(body, 'armL', 'hook_hand')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(fitProsthetic(body, 'armR', 'hook_hand').ok).toBe(true);
    expect(fitProsthetic(body, 'armR', 'hook_hand')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(usableHands(body)).toEqual({ mainHand: true, offHand: true, twoHanded: false });
    expect(body.wounds.find((w) => w.type === 'severed')?.treated).toBe(true);
    expect(validateBody(body)).toEqual([]);
    const b2 = createBody(100);
    severLimb(b2, 'armL', c);
    fitProsthetic(b2, 'armL', 'clockwork_arm');
    expect(usableHands(b2).twoHanded).toBe(true);
    expect(removeProsthetic(b2, 'armL')).toEqual({ ok: true, value: { removed: 'clockwork_arm' } });
    expect(removeProsthetic(b2, 'armL')).toMatchObject({ ok: false, reason: 'not_found' });
    expect(usableHands(b2).offHand).toBe(false);
    expect(validateBody(b2)).toEqual([]);
  });

  it('legs: mangled / severed stop fleeing, a peg leg restores it', () => {
    const body = createBody(100);
    const c = ctx();
    addWound(body, 'fracture', c, { part: 'legL' });
    expect(canFlee(body)).toBe(true);
    severLimb(body, 'legL', c);
    expect(body.wounds.some((w) => w.type === 'fracture')).toBe(false);
    expect(canFlee(body)).toBe(false);
    fitProsthetic(body, 'legL', 'peg_leg');
    expect(canFlee(body)).toBe(true);
  });
});

describe('wounds', () => {
  it('addWound refuses duplicates and wrong places', () => {
    const body = createBody(100);
    const c = ctx();
    expect(addWound(body, 'fracture', c, { part: 'head' })).toBeNull();
    expect(addWound(body, 'fracture', c)).toBeNull();
    expect(addWound(body, 'fracture', c, { part: 'armL' })).not.toBeNull();
    expect(addWound(body, 'fracture', c, { part: 'armL' })).toBeNull();
    expect(addWound(body, 'concussion', c)).not.toBeNull();
    expect(addWound(body, 'concussion', c)).toBeNull();
    expect(addWound(body, 'infection', c)).not.toBeNull();
    expect(addWound(body, 'infection', c)).toBeNull();
    expect(addWound(body, 'sepsis', c)).not.toBeNull();
    expect(body.wounds.some((w) => w.type === 'infection')).toBe(false);
    expect(addWound(body, 'infection', c)).toBeNull();
    expect(addWound(body, 'mangled', c, { part: 'armL' })?.type).toBe('mangled');
    expect(body.wounds.some((w) => w.type === 'fracture')).toBe(false);
    expect(addWound(body, 'fracture', c, { part: 'armL' })).toBeNull();
    expect(validateBody(body)).toEqual([]);
  });

  it('field treatment: splint marks treated, surgery kit turns mangled into fracture, antiseptic cures', () => {
    const body = createBody(100);
    const c = ctx();
    const frac = addWound(body, 'fracture', c, { part: 'legR' })!;
    expect(treatWoundWithItem(body, frac.id, 'bandage')).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(treatWoundWithItem(body, frac.id, 'splint')).toEqual({ ok: true, value: { removed: false } });
    expect(frac.treated).toBe(true);
    expect(treatWoundWithItem(body, frac.id, 'splint')).toMatchObject({ ok: false, reason: 'invalid' });
    const mangled = addWound(body, 'mangled', c, { part: 'armL' })!;
    expect(treatWoundWithItem(body, mangled.id, 'field_surgery_kit')).toEqual({ ok: true, value: { removed: false, became: 'fracture' } });
    expect(body.parts.armL).toEqual({ hp: 1, condition: 'ok' });
    expect(validateBody(body)).toEqual([]);
    const inf = addWound(body, 'infection', c)!;
    expect(treatWoundWithItem(body, inf.id, 'antiseptic')).toEqual({ ok: true, value: { removed: true } });
    expect(treatWoundWithItem(body, 'nope', 'antiseptic')).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('surgeon heals wounds but not severed limbs or lost eyes', () => {
    const body = createBody(100);
    const c = ctx();
    const m = addWound(body, 'mangled', c, { part: 'legL' })!;
    expect(healWound(body, m.id).ok).toBe(true);
    expect(body.parts.legL).toEqual({ hp: 1, condition: 'ok' });
    const s = severLimb(body, 'armL', c);
    expect(healWound(body, s.id)).toMatchObject({ ok: false, reason: 'unavailable' });
    const e = damageEye(body, c, 'eyeR')!;
    expect(healWound(body, e.id).ok).toBe(true);
    expect(body.eyes.eyeR).toBe('intact');
    expect(validateBody(body)).toEqual([]);
  });

  it('untreated wounds infect after N rooms, infection becomes sepsis', () => {
    const body = createBody(100);
    const c = ctx();
    addWound(body, 'mangled', c, { part: 'armL' });
    const after = WOUND_DEFS.mangled.infectsAfterRooms;
    for (let i = 1; i < after; i++) expect(tickWounds(body, c).added).toEqual([]);
    expect(tickWounds(body, c).added.map((w) => w.type)).toEqual(['infection']);
    for (let i = 1; i < SEPSIS_AFTER_ROOMS; i++) expect(tickWounds(body, c).added).toEqual([]);
    const r = tickWounds(body, c);
    expect(r.added.map((w) => w.type)).toEqual(['sepsis']);
    expect(r.removed.map((w) => w.type)).toEqual(['infection']);
    expect(tickWounds(body, c).added).toEqual([]);
    expect(validateBody(body)).toEqual([]);
  });

  it('treated wounds do not infect', () => {
    const body = createBody(100);
    const c = ctx();
    const f = addWound(body, 'fracture', c, { part: 'armL' })!;
    treatWoundWithItem(body, f.id, 'splint');
    for (let i = 0; i < 10; i++) expect(tickWounds(body, c).added).toEqual([]);
  });
});

describe('validateBody catches broken invariants', () => {
  const broken: [string, (b: Body) => void][] = [
    ['mangled without wound', (b) => (b.parts.armL = { hp: 0, condition: 'mangled' })],
    ['wound without condition', (b) => b.wounds.push({ id: 'x', type: 'severed', part: 'legL', roomsUntreated: 0, treated: false })],
    ['eye state without wound', (b) => (b.eyes.eyeL = 'lost')],
    ['deaths door with hp', (b) => (b.deathsDoor = true)],
    ['head at 0 without deaths door', (b) => (b.parts.head.hp = 0)],
    ['prosthetic on a healthy limb', (b) => (b.prosthetics.armL = 'hook_hand')],
    ['negative hp', (b) => (b.parts.torso.hp = -1)],
    ['missing part', (b) => delete (b.parts as Partial<Body['parts']>).head],
    ['missing wounds', (b) => delete (b as Partial<Body>).wounds],
    ['duplicate ids', (b) => b.wounds.push({ id: 'a', type: 'concussion', part: 'head', roomsUntreated: 0, treated: false }, { id: 'a', type: 'infection', roomsUntreated: 0, treated: false })],
  ];
  for (const [name, breakIt] of broken) {
    it(name, () => {
      const body = createBody(100);
      breakIt(body);
      expect(validateBody(body).length).toBeGreaterThan(0);
    });
  }
});

describe('bodyModifiers', () => {
  it('reports wounds per part, prosthetics replacing limb penalties, blindness, traumas, affliction', () => {
    const hero = blankHero();
    const c = ctx();
    severLimb(hero.body, 'legL', c);
    const before = bodyModifiers(hero).filter((m) => m.target === 'speed');
    expect(before.some((m) => m.kind === 'more' && m.value === -50)).toBe(true);
    fitProsthetic(hero.body, 'legL', 'iron_leg');
    const after = bodyModifiers(hero);
    expect(after.some((m) => m.target === 'speed' && m.value === -50)).toBe(false);
    expect(after.some((m) => m.source.kind === 'prosthetic')).toBe(true);
    for (const e of EYES) {
      damageEye(hero.body, c, e);
      damageEye(hero.body, c, e);
    }
    expect(bodyModifiers(hero).some((m) => m.source.kind === 'eye' && m.source.id === 'blind')).toBe(true);
    hero.mind.traumas.push('tremors');
    hero.mind.affliction = 'hopeless';
    const kinds = new Set(bodyModifiers(hero).map((m) => m.source.kind));
    expect(kinds).toEqual(new Set(['wound', 'prosthetic', 'eye', 'trauma', 'affliction']));
  });
});

describe('persistent statuses', () => {
  it('bleed hurts its part each room, blight the torso, durations count down', () => {
    const hero = blankHero();
    hero.statuses = [
      { status: 'bleed', duration: 2, stacks: 1, potency: 3, severity: 'light', part: 'armL' },
      { status: 'blight', duration: -1, stacks: 2, potency: 2 },
    ];
    const c = ctx();
    expect(tickPersistentStatuses(hero, 100, c)).toEqual({ damage: 7, expired: [] });
    expect(hero.body.parts.armL.hp).toBe(10);
    expect(hero.body.parts.torso.hp).toBe(32);
    expect(tickPersistentStatuses(hero, 100, c)).toEqual({ damage: 7, expired: ['bleed'] });
    expect(hero.statuses.map((s) => s.status)).toEqual(['blight']);
  });

  it('cannot kill outside combat', () => {
    const hero = blankHero();
    hero.statuses = [{ status: 'blight', duration: -1, stacks: 10, potency: 10 }];
    const c = ctx();
    for (let i = 0; i < 5; i++) tickPersistentStatuses(hero, 100, c);
    expect(hero.body.deathsDoor).toBe(true);
    expect(hero.body.parts.torso.hp).toBe(0);
    expect(validateBody(hero.body)).toEqual([]);
  });
});

describe('fuzz: random body operations keep the invariant', () => {
  const TYPES: DamageType[] = ['slash', 'pierce', 'blunt', 'fire', 'occult'];
  it('holds over thousands of seeded operations, is deterministic and JSON-clean', () => {
    const run = (seed: number): Body => {
      const rng = createRng(`fuzz-${seed}`);
      const c: GenContext = { rng: seedRng(seed), ids: { next: 1 } };
      const maxHp = rng.int(40, 300);
      const body = createBody(maxHp);
      for (let step = 0; step < 300; step++) {
        const op = rng.int(0, 9);
        const part = rng.pick(BODY_PARTS) as BodyPartId;
        if (op <= 3) {
          applyDamageToPart(body, part, rng.int(0, 40), {
            maxHp,
            damageType: rng.pick(TYPES),
            injuryResist: rng.int(-20, 60),
            deathblowResist: 101,
            crit: rng.chance(0.2),
            severChance: rng.chance(0.1) ? 0.5 : 0,
            cannotBeSevered: rng.chance(0.1),
          }, c);
        } else if (op === 4) healBody(body, rng.int(0, 60), maxHp, c, rng.chance(0.5) ? part : undefined);
        else if (op === 5) addWound(body, rng.pick(WOUNDS), c, { part: rng.pick(BODY_PARTS), eye: rng.pick(EYES) });
        else if (op === 6) tickWounds(body, c);
        else if (op === 7 && body.wounds.length) {
          const w = rng.pick(body.wounds);
          if (rng.chance(0.5)) healWound(body, w.id);
          else treatWoundWithItem(body, w.id, rng.pick(['bandage', 'splint', 'antiseptic', 'field_surgery_kit', 'smelling_salts', 'tourniquet'] as const));
        } else if (op === 8) fitProsthetic(body, rng.pick(PROSTHETIC_SOCKETS), rng.pick(PROSTHETICS));
        else if (op === 9) {
          if (rng.chance(0.3)) severLimb(body, rng.pick(LIMBS) as LimbId, c);
          else if (rng.chance(0.3)) clampBody(body, maxHp);
          else damageEye(body, c);
        }
        const errors = validateBody(body);
        if (errors.length) throw new Error(`seed ${seed} step ${step} op ${op}: ${errors.join('; ')}`);
        for (const p of BODY_PARTS) expect(body.parts[p].hp).toBeLessThanOrEqual(partMaxHp(maxHp, p));
      }
      return body;
    };
    for (let seed = 1; seed <= 40; seed++) {
      const a = run(seed);
      expect(JSON.parse(JSON.stringify(a))).toEqual(a);
      expect(run(seed)).toEqual(a);
    }
  });
});
