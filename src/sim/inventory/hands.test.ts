/**
 * Equipment vs a broken body, through the real sim/body (`usableHands`): mangled / severed arms.
 */
import { describe, expect, it } from 'vitest';
import { addWound, fitProsthetic, severLimb } from '../body';
import type { Grid } from '../types';
import { canEquip, equip } from '.';
import { villageKit } from './testkit';

describe('usable hands', () => {
  it('a mangled right arm blocks the main hand and two-handers, not the off hand', () => {
    const k = villageKit();
    addWound(k.hero.body, 'mangled', k.ctx, { part: 'armR' });
    expect(canEquip(k.hero, k.make('longsword'), 'mainHand')).toMatchObject({ ok: false, reason: 'hand_unusable' });
    expect(canEquip(k.hero, k.make('zweihander'), 'mainHand')).toMatchObject({ ok: false, reason: 'hand_unusable' });
    expect(canEquip(k.hero, k.make('lantern'), 'offHand')).toMatchObject({ ok: true });
  });

  it('a severed left arm blocks the off hand (also through equip) and two-handers; a hook gives a grip back', () => {
    const k = villageKit(1, { attributes: 18 });
    severLimb(k.hero.body, 'armL', k.ctx);
    const lantern = k.put(k.hero.inventory.equipment.backpack?.contents as Grid, k.make('lantern'), 0, 0);
    const before = JSON.stringify(k.state);
    expect(equip(k.state, lantern.id)).toMatchObject({ ok: false, reason: 'hand_unusable' });
    expect(JSON.stringify(k.state)).toBe(before);
    expect(canEquip(k.hero, k.make('zweihander'), 'mainHand')).toMatchObject({ ok: false, reason: 'hand_unusable' });
    expect(canEquip(k.hero, k.make('longsword'), 'mainHand')).toMatchObject({ ok: true });
    expect(fitProsthetic(k.hero.body, 'armL', 'hook_hand').ok).toBe(true);
    expect(canEquip(k.hero, k.make('lantern'), 'offHand')).toMatchObject({ ok: true });
  });
});
