import { expect, it } from 'vitest';
import { SPELLS } from '../../data/ids';
import { getSpell } from '../../data/spells';
import { PixelBuffer } from '../pixel/buffer';
import { FxSystem, fxForCombatEvent, signatureSkills, spellFx, type SignatureId } from './index';
import type { CombatEvent } from '../../sim/types';
const aim = {
  x: 151,
  y: 95,
  sx: 48,
  sy: 99,
  feet: 158,
  dir: 1 as const,
  targets: [
    { x: 151, y: 95, feet: 158 },
    { x: 213, y: 90, feet: 158 },
  ],
};
function image(f: FxSystem) {
  const b = new PixelBuffer(265, 180);
  f.drawBack(b);
  f.drawFront(b);
  f.drawGlow(b);
  return b;
}
function hash(g: PixelBuffer) {
  let r = 0x811c9dc5;
  for (const c of g.data) r = Math.imul(r ^ c, 0x01000193);
  return r >>> 0;
}
it('the eighteen sim spell definitions map to eighteen different releases, preserving chain order and duplicates', () => {
  for (const id of SPELLS) {
    const def = getSpell(id);
    const targets = ['rat', 'z', 'rat'];
    const release: CombatEvent = {
      type: 'spellCast',
      actor: 'hero',
      spellId: def.id,
      form: 'scroll',
      itemId: 's',
      slot: 0,
      targets,
      anim: 'cast',
    };
    expect(fxForCombatEvent(release)).toEqual([
      { op: 'signature', actor: 'hero', target: 'rat', part: undefined, id, targets, fluid: 'fresh' },
    ]);
  }
});
it('each named signature paints a distinct three-phase sequence', () => {
  const seen = new Set<string>();
  for (const id of [
    ...SPELLS,
    ...signatureSkills,
    'phase_change',
    'vicar_transform',
    'boss_death',
  ] as SignatureId[]) {
    const f = new FxSystem({ seed: 51, width: 265, height: 180, floorY: 158 });
    f.signature(id, aim);
    const stages: number[] = [];
    for (const dt of [160, 190, 220]) {
      f.update(dt);
      const g = image(f);
      expect(g.bounds(), id).toBeDefined();
      stages.push(hash(g));
    }
    expect(new Set(stages).size, id).toBeGreaterThan(1);
    const key = stages.join('/');
    expect(seen.has(key), id).toBe(false);
    seen.add(key);
  }
});
it('choreography is independent of render or update cadence; early and late marks survive', () => {
  const a = new FxSystem({ seed: 1, floorY: 158 }),
    b = new FxSystem({ seed: 1, floorY: 158 });
  for (const f of [a, b]) spellFx(f, 'ember_volley', aim);
  a.update(1200);
  for (let j = 0; j < 75; j++) b.update(16);
  expect(a.decals.count).toBe(5);
  expect(b.decals.count).toBe(5);
  expect(hash(image(a))).toBe(hash(image(b)));
});
it('gore-off never leaves a sanguine streak, camera-off cancels boss shake, dissolution is actor-local', () => {
  const f = new FxSystem({ gore: 'off', screenShake: 0, floorY: 158 });
  spellFx(f, 'sanguine_lance', aim);
  f.signature('boss_death', aim);
  f.update(800);
  expect(f.decals.count).toBe(0);
  expect(Math.abs(f.shake.x) + Math.abs(f.shake.y)).toBe(0);
  spellFx(f, 'umbral_step', aim);
  f.update(480);
  expect(f.actorOpacity(151, 158)).toBeLessThan(0.1);
  expect(f.actorOpacity(60, 158)).toBe(1);
  f.update(1500);
  expect(f.actorOpacity(151, 158)).toBe(1);
});
it('missed saws cannot produce on-body bleed and corpse explosions originate on the consumed corpse', () => {
  const saw: CombatEvent = {
    type: 'skillUsed',
    actor: 'hero',
    skillId: 'saw',
    targets: ['rat'],
    anim: 'swing_light',
    source: 'tactic',
  };
  const miss: CombatEvent = { type: 'miss', target: 'rat', actor: 'hero' };
  expect(fxForCombatEvent(saw, { batch: [saw, miss] })[0]).toMatchObject({
    op: 'signature',
    id: 'saw',
    contact: false,
  });
  const f = new FxSystem();
  f.signature('saw', { ...aim, contact: false });
  f.update(620);
  expect(f.particleCount).toBe(0);
  const cast: CombatEvent = {
    type: 'spellCast',
    actor: 'hero',
    spellId: 'corpse_explosion',
    form: 'scroll',
    slot: 0,
    itemId: 's',
    targets: ['rat'],
    anim: 'cast',
  };
  expect(
    fxForCombatEvent(cast, { batch: [cast, { type: 'corpseConsumed', target: 'oldbody', by: 'hero' }] })[0],
  ).toMatchObject({ target: 'oldbody', targets: ['rat'] });
});
it('a boss death requires boss tier; primary skill damage can skip a duplicate arc', () => {
  const ctx = { combatants: [{ id: 'v', defId: 'vicar_sanguis' as const, tags: [], tier: 'boss' as const }] };
  expect(
    fxForCombatEvent({ type: 'phaseChange', target: 'v', phase: 1, form: 'beast', text: '' }, ctx)[0],
  ).toMatchObject({ op: 'signature', id: 'vicar_transform' });
  expect(fxForCombatEvent({ type: 'death', target: 'v', cause: 'damage', leavesCorpse: true }, ctx)[0]).toMatchObject(
    { op: 'signature', id: 'boss_death' },
  );
  const damage = {
    type: 'damage',
    source: 'skill',
    actor: 'a',
    target: 'b',
    damageType: 'slash',
    amount: 3,
    crit: false,
    mitigated: 0,
    hp: 7,
  } as const;
  expect(fxForCombatEvent(damage, { signatureActive: true }).map((d) => d.op)).toEqual(['text']);
});
