import { describe, expect, it } from 'vitest';
import type { RunEvent, RunSummary } from '../../sim/types';
import { describeRunEvent, describeRunEvents } from './feed';
import { deathFeeText, deathLine, humanizeHint, hungerText, repaymentText } from './labels';

const summary: RunSummary = {
  outcome: 'dead',
  dungeon: 'ossuary',
  depth: 1,
  counters: { roomsEntered: 1, roomsCleared: 0, fights: 1, kills: 0, bossesKilled: 0, xpGained: 0, deepest: 1 },
  gold: 0,
  items: [],
  itemsValue: 0,
  levelsGained: 0,
  traumasGained: [],
  wounds: [],
};

/** One of every RunEvent type (the switch in feed.ts must stay exhaustive). */
const ALL: RunEvent[] = [
  { type: 'runStarted', dungeon: 'ossuary', depth: 1 },
  { type: 'roomEntered', nodeId: 'r0c0', roomType: 'curio' },
  { type: 'light', delta: -6, light: 94, band: 'radiant' },
  { type: 'hunger', ate: true, starving: false, rationsLeft: 1 },
  { type: 'stress', delta: 3, stress: 3, reason: 'darkness' },
  { type: 'resolveTest', virtueChance: 25 },
  { type: 'affliction', affliction: 'paranoid' },
  { type: 'virtue', virtue: 'stalwart' },
  { type: 'damage', part: 'armL', amount: 4, damageType: 'slash', hp: 6 },
  { type: 'heal', amount: 5, hp: 20 },
  { type: 'wound', wound: 'fracture', part: 'legL' },
  { type: 'woundTreated', wound: 'fracture', part: 'legL', removed: false },
  { type: 'statusApplied', status: 'bleed', severity: 'heavy' },
  { type: 'statusExpired', status: 'bleed' },
  { type: 'deathsDoor', entered: true },
  { type: 'check', check: { attributes: ['PER', 'LCK'], difficulty: 20 }, chance: 55, success: false },
  { type: 'ambush', kind: 'heroSurprised' },
  { type: 'combatStarted', encounter: { encounterId: 'x', enemies: [{ id: 'ghoul', rank: 1, level: 1 }] } },
  { type: 'combatEnded', outcome: 'victory' },
  { type: 'trapSprung', detected: false, avoided: false },
  { type: 'mimicRevealed' },
  { type: 'loot', items: ['a', 'b'] },
  { type: 'itemGained', itemId: 'i1', baseId: 'ruby', count: 2 },
  { type: 'itemLost', baseId: 'ration', count: 1, reason: 'used' },
  { type: 'gold', delta: 12, reason: 'found' },
  { type: 'xp', amount: 9 },
  { type: 'levelUp', level: 2, skillPoints: 1 },
  { type: 'trauma', trauma: 'hemophobia', gained: true },
  { type: 'buff', buff: { id: 'b', name: 'Blessing of Ash', bonus: {}, positive: true }, gained: true },
  { type: 'reveal', what: 'map' },
  { type: 'roomCleared', nodeId: 'r0c0' },
  { type: 'bossDefeated', boss: 'bone_warden' },
  { type: 'descended', depth: 2 },
  { type: 'extracted', method: 'boss', summary: { ...summary, outcome: 'extracted', method: 'boss' } },
  { type: 'died', cause: 'bleed', summary },
  { type: 'log', text: 'The lid groans open.', tone: 'info' },
];

describe('run feed', () => {
  it('words every event (bookkeeping aside) without throwing', () => {
    for (const e of ALL) {
      const line = describeRunEvent(e);
      if (e.type === 'roomCleared') expect(line).toBeNull();
      else {
        expect(line, e.type).not.toBeNull();
        expect(line!.text.length).toBeGreaterThan(2);
        expect(line!.text).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });

  it('is gory and clear where it matters', () => {
    expect(describeRunEvent({ type: 'wound', wound: 'severed', part: 'armR' })).toMatchObject({ tone: 'gore' });
    expect(describeRunEvent({ type: 'damage', part: 'torso', amount: 9, damageType: 'pierce', hp: 0 })!.text).toContain('torso');
    expect(describeRunEvent({ type: 'check', check: { attributes: ['STR'], difficulty: 13 }, chance: 70, success: true })!.text).toMatch(/Strength check, 70%: SUCCESS/);
  });

  it('drops empty lines from a batch', () => {
    expect(describeRunEvents([{ type: 'roomCleared', nodeId: 'x' }, { type: 'xp', amount: 0 }, { type: 'xp', amount: 3 }])).toHaveLength(1);
  });

  it('labels: hints in words, not rule shorthand', () => {
    expect(humanizeHint('PER+LCK (+searchPower) check')).toBe('Perception + Luck + Search Power check');
    expect(humanizeHint('Uses ration · WIL check')).toBe('Uses ration · Willpower check');
    expect(humanizeHint('Needs STR 14, AGI 12')).toBe('Needs Strength 14, Agility 12');
    expect(humanizeHint('STR/AGI check')).toBe('Strength or Agility check');
  });

  it('the Gravedigger\'s receipt (R7): normal, capped slate, nothing owed', () => {
    const normal = deathFeeText({ deathFee: 191, feePaid: 5, debtAdded: 186, debt: 186 })!;
    expect(normal.bill).toMatch(/bills 191 gold .* half of what the Vault holds: 5 paid, 186 owed\./);
    expect(normal.owed).toMatch(/^Debt 186 \(never more than 300\): half of every later income repays it/);
    // the cap wrote the fee off (fee 0) but the debt stands: the receipt must still show it
    const capped = deathFeeText({ deathFee: 0, feePaid: 0, debtAdded: 0, debt: 300 })!;
    expect(capped.bill).toMatch(/already at the most he lets you owe \(300\)/);
    expect(capped.owed).toMatch(/^Debt 300/);
    // the debt is taken from the summary, not inferred from what was added
    expect(deathFeeText({ deathFee: 40, feePaid: 40, debtAdded: 0, debt: 120 })!.owed).toMatch(/^Debt 120/);
    expect(deathFeeText({ deathFee: 40, feePaid: 40, debtAdded: 0, debt: 0 })!.owed).toBeNull();
    expect(deathFeeText({})).toBeNull();
  });

  it('the repayment line never promises a share that was not taken', () => {
    expect(repaymentText({ debtRepaid: 1, debt: 0 })).toBe('1 repaid · debt cleared');
    expect(repaymentText({ debtRepaid: 50, debt: 70 })).toBe('50 repaid (half of what came home) · 70 still owed');
    expect(repaymentText({ debtRepaid: 0, debt: 70 })).toBeNull();
  });

  it('labels: death line and hunger clock', () => {
    expect(deathLine('bleed', 'Grave Knight')).toBe('Bled out by the Grave Knight');
    expect(deathLine('starvation', undefined)).toBe('Starved in the dark');
    expect(hungerText(2, 6, false)).toBe('Meal in 4 rooms');
    expect(hungerText(5, 6, false)).toBe('Meal next room');
    expect(hungerText(6, 6, true)).toBe('Starving');
  });
});
