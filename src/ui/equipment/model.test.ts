import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { EQUIP_SLOTS } from '../../data/ids';
import type { EquipSlot } from '../../data/ids';
import { emptyGameState } from '../../sim/defaults';
import { baseOf, equipmentSynergies } from '../../sim/items';
import { computeStats, createHero, effectiveEquipment } from '../../sim/stats';
import type { Hero } from '../../sim/types';
import { DOLL_BOXES, bodyLines, equipmentModel, handReason, handViews, neighbourSlot, slotView } from './model';

function hero(origin: 'templar' | 'hunter' | 'occultist' | 'gravedigger', seed = 3): Hero {
  const state = emptyGameState(seed);
  return createHero({ name: 'Test', origin }, { rng: seedRng(seed), ids: state.ids });
}

describe('ui/equipment model', () => {
  it('places every equipment slot on the doll without overlaps', () => {
    expect(Object.keys(DOLL_BOXES).sort()).toEqual([...EQUIP_SLOTS].sort());
    const slots = Object.keys(DOLL_BOXES) as EquipSlot[];
    for (const a of slots)
      for (const b of slots) {
        if (a >= b) continue;
        const [ax, ay, aw, ah] = DOLL_BOXES[a];
        const [bx, by, bw, bh] = DOLL_BOXES[b];
        const overlap = ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
        expect(overlap, `${a} overlaps ${b}`).toBe(false);
      }
  });

  it('a whole hero: every held item works, the pouch is full', () => {
    const h = hero('templar');
    const m = equipmentModel(h, null);
    expect(m.slots.find((s) => s.slot === 'mainHand')?.state).toBe('full');
    expect(m.slots.find((s) => s.slot === 'pouch')?.state).toBe('full');
    expect(m.hands.every((x) => x.usable)).toBe(true);
    expect(m.body).toEqual([]);
    expect(m.summary.find((s) => s.key === 'maxHp')?.value).toBeGreaterThan(0);
  });

  it('a mangled right arm makes the main hand unusable and says why', () => {
    const h = hero('templar');
    h.body.parts.armR = { hp: 0, condition: 'mangled' };
    const v = slotView(h, 'mainHand', computeStats(h));
    expect(v.state).toBe('unusable');
    expect(v.reason).toMatch(/right arm is mangled/);
    expect(bodyLines(h, computeStats(h).stats.maxHp).some((l) => l.id === 'armR' && l.tone === 'bad')).toBe(true);
  });

  it('a two-hander with a severed left arm: needs both hands; the off hand is blocked', () => {
    const h = hero('gravedigger', 5);
    expect(h.inventory.equipment.mainHand?.baseId).toBe('gravedigger_shovel');
    expect(slotView(h, 'offHand', computeStats(h)).state).toBe('blocked');
    h.body.parts.armL = { hp: 0, condition: 'severed' };
    expect(handReason(h, 'mainHand')).toMatch(/two-handed weapon needs both hands.*left arm is severed/);
    // the belt lantern still burns
    expect(equipmentModel(h, null).light.where).toBe('belt');
  });

  it('ADR 0024: a makeshift grip still swings the weapon in a fight (bonuses out), and the tab says how', () => {
    const g = hero('gravedigger', 5);
    g.body.parts.armL = { hp: 0, condition: 'severed' };
    const one = slotView(g, 'mainHand', computeStats(g));
    expect(one.state).toBe('makeshift');
    expect(one.reason).toMatch(/Swung one-armed \(right\): −10 accuracy, ×0\.75 damage, no stances/);
    expect(handViews(g).find((x) => x.slot === 'mainHand')).toMatchObject({ usable: true, makeshift: expect.stringMatching(/one-armed/) });
    expect(effectiveEquipment(g).mainHand).toBeFalsy();
    const t = hero('templar');
    t.inventory.equipment.offHand = null;
    t.body.parts.armR = { hp: 0, condition: 'mangled' };
    expect(slotView(t, 'mainHand', computeStats(t))).toMatchObject({ state: 'makeshift', reason: expect.stringMatching(/Taken up by the off hand/) });
    // with the shield still on the other arm the sword cannot be taken up
    const s = hero('templar');
    s.body.parts.armR = { hp: 0, condition: 'mangled' };
    expect(slotView(s, 'mainHand', computeStats(s)).state).toBe('unusable');
  });

  it('a severed arm with a hook hand holds one-handers only', () => {
    const h = hero('gravedigger', 5);
    h.body.parts.armR = { hp: 0, condition: 'severed' };
    h.body.prosthetics.armR = 'hook_hand';
    expect(handReason(h, 'mainHand')).toMatch(/Hook Hand on the right arm holds one-handed items only/);
  });

  it('both legs severed grey the legs and feet slots', () => {
    const h = hero('hunter');
    h.body.parts.legL = { hp: 0, condition: 'severed' };
    h.body.parts.legR = { hp: 0, condition: 'severed' };
    const c = computeStats(h);
    expect(slotView(h, 'feet', c).state).toBe('lost');
    expect(slotView(h, 'legs', c).reason).toMatch(/left leg and right leg severed/);
  });

  it('a useless hand: its lantern stops burning and its tags leave the bonds (effective loadout)', () => {
    const h = hero('gravedigger', 5);
    const belt = h.inventory.equipment.belt?.contents;
    const hung = belt?.items.find((p) => p.item.baseId === 'lantern');
    expect(hung).toBeDefined();
    // move the lantern from the belt into the off hand, under a one-handed weapon
    belt!.items = belt!.items.filter((p) => p !== hung);
    h.inventory.equipment.mainHand = null;
    h.inventory.equipment.offHand = hung!.item;
    expect(equipmentModel(h, null).light.where).toBe('held');
    h.body.parts.armL = { hp: 0, condition: 'mangled' };
    expect(equipmentModel(h, null).light.where).toBe('none');
    // the shovel's tags count only while it can be swung
    const g = hero('gravedigger', 5);
    const shovelTags = baseOf(g.inventory.equipment.mainHand!).tags;
    const before = equipmentModel(g, null).bonds.tags.join(' ');
    g.body.parts.armR = { hp: 0, condition: 'mangled' };
    const after = equipmentModel(g, null).bonds.tags.join(' ');
    if (shovelTags.length) expect(after).not.toEqual(before);
    expect(after).toEqual(
      Object.entries(equipmentSynergies(effectiveEquipment(g)).tagCounts)
        .filter(([, n]) => n > 0)
        .map(([t, n]) => `${t} ${n}`)
        .join(' '),
    );
  });

  it('arrow keys walk the doll', () => {
    expect(neighbourSlot('mainHand', 'right')).not.toBe('mainHand');
    expect(neighbourSlot('mainHand', 'up')).toBe('chest');
    expect(neighbourSlot('chest', 'down')).toBe('mainHand');
    expect(neighbourSlot('offHand', 'left')).toBe('mainHand');
    expect(neighbourSlot('head', 'up')).toBe('head');
    // every slot is reachable from the main hand
    const seen = new Set<EquipSlot>(['mainHand']);
    const todo: EquipSlot[] = ['mainHand'];
    while (todo.length) {
      const at = todo.pop() as EquipSlot;
      for (const d of ['up', 'down', 'left', 'right'] as const) {
        const n = neighbourSlot(at, d);
        if (!seen.has(n)) {
          seen.add(n);
          todo.push(n);
        }
      }
    }
    expect([...seen].sort()).toEqual([...EQUIP_SLOTS].sort());
  });

  it('lists run boons with their lifetime', () => {
    const h = hero('occultist');
    const state = emptyGameState(1);
    const run = { ...(state.run ?? {}), buffs: [{ id: 'b1', name: 'Blessing of Ash', bonus: { modifiers: [{ target: 'armor', kind: 'flat', value: 3 }] }, roomsLeft: 2, positive: true }] } as never;
    const m = equipmentModel(h, run);
    expect(m.boons[0]?.name).toBe('Blessing of Ash');
    expect(m.boons[0]?.left).toBe('2 rooms left');
    expect(m.boons[0]?.lines[0]).toMatch(/Armour|armor/i);
  });
});
