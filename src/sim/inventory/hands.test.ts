/**
 * Equipment vs a broken body: sim/body's `usableHands` is mocked here so the rule can be tested before (and
 * independently of) sim-character's implementation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hands = { mainHand: true, offHand: true, twoHanded: true };
vi.mock('../body', () => ({ usableHands: () => ({ ...hands }) }));

const { canEquip, equip } = await import('.');
const { villageKit } = await import('./testkit');

describe('usable hands', () => {
  beforeEach(() => {
    hands.mainHand = true;
    hands.offHand = true;
    hands.twoHanded = true;
  });

  it('a mangled right arm blocks the main hand; a two-hander needs both arms', () => {
    const k = villageKit();
    hands.mainHand = false;
    hands.twoHanded = false;
    expect(canEquip(k.hero, k.make('longsword'), 'mainHand')).toMatchObject({ ok: false, reason: 'hand_unusable' });
    expect(canEquip(k.hero, k.make('lantern'), 'offHand')).toMatchObject({ ok: true });
    hands.mainHand = true;
    expect(canEquip(k.hero, k.make('longsword'), 'mainHand')).toMatchObject({ ok: true });
    expect(canEquip(k.hero, k.make('zweihander'), 'mainHand')).toMatchObject({ ok: false, reason: 'hand_unusable' });
  });

  it('a severed left arm blocks the off hand, also through equip()', () => {
    const k = villageKit();
    hands.offHand = false;
    const lantern = k.make('lantern');
    k.put(k.hero.inventory.equipment.backpack?.contents as never, lantern, 0, 0);
    const before = JSON.stringify(k.state);
    expect(equip(k.state, lantern.id)).toMatchObject({ ok: false, reason: 'hand_unusable' });
    expect(JSON.stringify(k.state)).toBe(before);
  });
});
