/** Room prompts: risks telegraphed and disabled choices explained (R8, contract-10, #907). */
import { describe, expect, it } from 'vitest';
import { EVENTS, FLAG_NEEDS } from '../../data/events';
import { ROOM_EVENTS } from '../../data/dungeons';
import { newGame } from '../run';
import { heroStats } from './checks';
import { choiceFromDef, choiceRisks, woundNotes } from './rooms';
import { addWound } from '../body';
import { stow } from '../inventory';
import { createItem } from '../items';
import type { EventDef, GameState } from '../types';

const ALL: readonly EventDef[] = [...EVENTS, ...ROOM_EVENTS];
const ev = (id: string): EventDef => ALL.find((e) => e.id === id)!;
const choice = (state: GameState, eventId: string, choiceId: string) =>
  choiceFromDef(state, heroStats(state), ev(eventId).choices.find((c) => c.id === choiceId)!);

describe('choices telegraph their risks (R8)', () => {
  it('the Quicksilver Trail inspection says a fight on failure; the toll gate force too', () => {
    const state = newGame({ seed: 3, origin: 'hunter' });
    expect(choice(state, 'hunter_blood_trail', 'inspect_footlocker')).toMatchObject({ risks: expect.arrayContaining(['fight']), risksOnFailureOnly: true });
    expect(choice(state, 'charnel_tollgate', 'force_portcullis').risks).toContain('fight');
  });

  it('every choice of every event whose outcomes can fight, wound, stress, take or curse lists it', () => {
    for (const e of ALL) {
      for (const c of e.choices) {
        const kinds = new Set([...(c.success ?? []), ...(c.failure ?? [])].flatMap((o) => o.effects.map((x) => x.kind)));
        const r = choiceRisks(c).all;
        if (kinds.has('combat')) expect(r.has('fight'), `${e.id}/${c.id}`).toBe(true);
        if (kinds.has('damage') || kinds.has('wound')) expect(r.has('wound'), `${e.id}/${c.id}`).toBe(true);
        if (kinds.has('removeItem')) expect(r.has('loss'), `${e.id}/${c.id}`).toBe(true);
      }
    }
  });

  it('a chain counts everything it can reach: the crypt mason leads to a vault that can raise a grave knight (rev-sim #943)', () => {
    const state = newGame({ seed: 3, origin: 'gravedigger' });
    const vault = ev('crypt_mason_vault');
    expect(vault.choices.some((c) => choiceRisks(c).all.has('fight'))).toBe(true);
    for (const id of ['unlock_niche', 'pry_slab_open']) expect(choice(state, 'crypt_mason_cache', id).risks, id).toContain('fight');
  });

  it('a safe choice lists nothing', () => {
    const state = newGame({ seed: 3, origin: 'hunter' });
    const safe = ALL.flatMap((e) => e.choices.map((c) => ({ e, c }))).find(({ c }) => choiceRisks(c).all.size === 0)!;
    expect(choiceFromDef(state, heroStats(state), safe.c).risks).toBeUndefined();
  });
});

describe('a disabled choice states the missing requirement (#907)', () => {
  it('every disabled choice of every event has a text, never "Not here"', () => {
    const state = newGame({ seed: 3, origin: 'hunter' });
    state.hero!.inventory.equipment.belt = null;
    state.hero!.inventory.pockets.items = [];
    let disabled = 0;
    for (const e of ALL) {
      for (const c of e.choices) {
        const rc = choiceFromDef(state, heroStats(state), c);
        if (rc.enabled) continue;
        disabled++;
        expect(rc.disabledText, `${e.id}/${c.id}`).toBeTruthy();
        expect(rc.disabledText).not.toMatch(/not here/i);
      }
    }
    expect(disabled).toBeGreaterThan(10);
  });

  it('names items and story tokens', () => {
    const state = newGame({ seed: 3, origin: 'hunter' });
    expect(choice(state, 'hunter_blood_trail', 'use_hunter_token').disabledText).toBe("Needs the dying hunter's wax-sealed tin");
    const keyed = ALL.flatMap((e) => e.choices.map((c) => ({ e, c }))).find(({ c }) => c.requires?.item === 'crypt_key')!;
    state.hero!.inventory.pockets.items = [];
    state.hero!.inventory.equipment.belt = null;
    state.hero!.inventory.equipment.backpack = null;
    expect(choice(state, keyed.e.id, keyed.c.id).disabledText).toMatch(/^Needs a .*Key/i);
  });

  it('every story flag a choice can require has player words (data)', () => {
    const flags = ALL.flatMap((e) => e.choices.map((c) => c.requires?.flag).filter((f): f is string => !!f));
    for (const f of flags) expect(FLAG_NEEDS[f], f).toBeTruthy();
  });
});

describe('the rest says what it cannot mend (#1059)', () => {
  it('a mangled leg names the field surgery kit, carried or not; sepsis names the Surgeon; a passing condition is silent', () => {
    const state = newGame({ seed: 3, origin: 'templar' });
    const ctx = { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids };
    addWound(state.hero!.body, 'mangled', ctx, { part: 'legR' });
    const kitless = woundNotes(state);
    expect(kitless).toContainEqual('Right leg mangled: a Field Surgery Kit could treat it — you carry none.');
    stow(state.hero!, createItem('field_surgery_kit', ctx, {}));
    expect(woundNotes(state)).toContainEqual('Right leg mangled: your Field Surgery Kit could treat it — use it before you move on.');
    addWound(state.hero!.body, 'sepsis', ctx, {});
    expect(woundNotes(state).some((l) => /Sepsis: no rest mends it — only the Surgeon can\./.test(l))).toBe(true);
    addWound(state.hero!.body, 'deathsDoorRecovery', ctx, {});
    expect(woundNotes(state).some((l) => /Death/.test(l))).toBe(false);
  });

  it('permanent losses: a stump or socket is dressed, not mended; the prosthetic restores it; fitted ones are silent (rev-sim #1064)', () => {
    const state = newGame({ seed: 4, origin: 'hunter' });
    const ctx = { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids };
    const arm = addWound(state.hero!.body, 'severed', ctx, { part: 'armL' })!;
    expect(woundNotes(state)).toContainEqual('Left arm severed: a Tourniquet could dress the stump (you carry none) — only a Hook Hand or better, fitted by the Surgeon, restores it.');
    arm.treated = true;
    expect(woundNotes(state)).toContainEqual('Left arm severed: the stump is dressed; only a Hook Hand or better, fitted by the Surgeon, restores it.');
    state.hero!.body.prosthetics.armL = 'hook_hand';
    expect(woundNotes(state).some((l) => l.startsWith('Left arm'))).toBe(false);
    const eye = addWound(state.hero!.body, 'eyeLost', ctx, { eye: 'eyeR' })!;
    eye.treated = true;
    expect(woundNotes(state)).toContainEqual('Right eye lost: the socket is dressed; only a Glass Eye or better, fitted by the Surgeon, restores it.');
    expect(woundNotes(state).some((l) => /only the Surgeon removes it/.test(l))).toBe(false);
    state.hero!.body.prosthetics.eyeR = 'glass_eye';
    expect(woundNotes(state).some((l) => l.startsWith('Right eye'))).toBe(false);
  });
});
