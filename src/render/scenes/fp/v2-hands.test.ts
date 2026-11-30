/**
 * Which v2 view model every hand of the hero resolves to (its item's own, its base's, its class's; a bare fist for an
 * empty hand; a two-hander for both arms), the gestures that set the thing in hand aside (drink, throw, cast, pray,
 * the body's blows) and what the warm-up fetches. A synthetic pack painted in code (Node decodes no PNG).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { getItemBase } from '../../../data/items';
import { newGame } from '../../../sim/run';
import type { Hero, ItemInstance } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { buildPack, packFiles } from '../../v2/pack';
import { provideV2Images, setArtSet, setV2Pack } from '../../v2/store';
import { GAME_H, GAME_W } from './frame';
import { heroClip, heroLookOf, heroView } from './hero';
import { isV2Layer, v2ClipCast, v2HandClip, v2HandModels, v2HeroModelIds, v2ItemModelIds } from './v2-hands';

afterEach(() => {
  setArtSet('v2');
  setV2Pack(undefined);
});

const item = (baseId: string): ItemInstance => ({ id: `t_${baseId}`, baseId: getItemBase(baseId as never).id, ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false });
function heroWith(main: string | null, off: string | null, origin: 'templar' | 'hunter' = 'templar'): Hero {
  const hero = newGame({ seed: 7, origin, name: 'Test' }).hero!;
  hero.inventory.equipment.mainHand = main ? item(main) : null;
  hero.inventory.equipment.offHand = off ? item(off) : null;
  return hero;
}

type Rows = Record<string, number>;
const W = 40;
const H = 30;
/** A view model of the synthetic pack: clips by name → frame count, each row painted. */
function vm(id: string, hand: 'main' | 'off' | 'both', rows: Rows, extra: Record<string, unknown> = {}): [string, unknown] {
  const clips: Record<string, unknown> = {};
  Object.entries(rows).forEach(([name, frames], row) => (clips[name] = { row, frames, fps: 10, ...(name === 'idle' || name === 'walk' ? { loop: true } : { impactFrame: Math.min(frames - 1, 2) }) }));
  return [`/assets/v2/viewmodels/${id}/viewmodel.json`, { id, hand, corner: hand === 'off' ? 'bottom-left' : hand === 'both' ? 'bottom-center' : 'bottom-right', file: 'sheet.png', frameW: W, frameH: H, clips, ...extra }];
}
const MODELS = [
  vm('longsword', 'main', { idle: 2, slash: 6 }),
  vm('bastard_sword', 'both', { idle: 2, slash: 6, block: 4 }),
  vm('wooden_buckler', 'off', { idle: 2, block: 4, punch: 4 }),
  vm('torch', 'off', { idle: 2, raise_light: 3 }, { lights: [{ x: 20, y: 4, color: '#ffb35c', kind: 'torch', hero: true }] }),
  vm('hand_off', 'off', { idle: 2, punch: 4, cast: 5, cast_holy: 5, drink: 8, use_item: 6 }),
  vm('hand_main', 'main', { idle: 2, punch: 4, throw: 5, throw_knife: 5 }),
  vm('hands', 'both', { idle: 1, pray: 9, bandage: 9 }),
  vm('body_kick', 'both', { idle: 1, kick: 7 }),
];

function install(only: (id: string) => boolean = () => true): void {
  const json = Object.fromEntries(MODELS);
  const images = Object.fromEntries(MODELS.map(([p]) => [p.replace('viewmodel.json', 'sheet.png'), `blob:${p}`]));
  setV2Pack(buildPack(json, images));
  const sheets: [string, PixelBuffer][] = [];
  for (const [p, def] of MODELS) {
    const id = p.split('/')[4]!;
    if (!only(id)) continue;
    const rows = Object.keys((def as { clips: object }).clips).length;
    const cols = Math.max(...Object.values((def as { clips: Record<string, { frames: number }> }).clips).map((c) => c.frames));
    const buf = new PixelBuffer(W * cols, H * rows);
    // every cel its own colour: cels can be told apart by their pixels
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) buf.fillRect(c * W + 2, r * H + 2, W - 4, H - 4, PAL.bone[(r * 3 + c) % PAL.bone.length]!);
    sheets.push([`viewmodels/${id}/sheet.png`, buf]);
  }
  provideV2Images(sheets);
}

describe('v2 view models for every hand', () => {
  it('an item is drawn with its own model, else its base\'s, else its class\'s', () => {
    expect(v2ItemModelIds({ model: 'the_bell_mace', baseId: 'mace' as never, weaponType: 'mace' })).toEqual(['the_bell_mace', 'mace', 'warhammer']);
    expect(v2ItemModelIds({ model: 'zweihander', baseId: 'zweihander' as never, weaponType: 'greatsword' })).toEqual(['zweihander', 'bastard_sword']);
    install();
    // a rusted shortsword has no model of its own: the sword class's; a kite shield: the shield class's
    const look = heroLookOf(heroWith('rusted_shortsword', 'kite_shield'));
    const m = v2HandModels(look.ap);
    expect([m.main?.id, m.off?.id]).toEqual(['longsword', 'wooden_buckler']);
    // a two-hander (no model of its own): the greatsword class's two-armed model stands for both arms
    const two = v2HandModels(heroLookOf(heroWith('zweihander', null)).ap);
    expect(two.main?.id).toBe('bastard_sword');
    expect(two.main?.hand).toBe('both');
    expect(two.off).toBeUndefined();
    // a parry is the model's block, else a strike
    expect(v2HandClip(two.main!, 'main', { anim: 'parry', hand: 'main' })?.name).toBe('block');
    expect(v2HandClip(m.main!, 'main', { anim: 'parry', hand: 'main' })?.name).toBe('slash');
    // an empty hand is the bare fist; a weapon class the pack has no model for stays procedural
    const bare = v2HandModels(heroLookOf(heroWith('war_scythe', null)).ap);
    expect(bare).toEqual({});
    const fist = v2HandModels(heroLookOf(heroWith('longsword', null)).ap);
    expect([fist.main?.id, fist.off?.id]).toEqual(['longsword', 'hand_off']);
    // a torch only while it burns
    expect(v2HandModels(heroLookOf(heroWith('longsword', 'torch')).ap).off?.id).toBe('torch');
    expect(v2HandModels(heroLookOf(heroWith('longsword', 'torch'), { light: 0 }).ap).off).toBeUndefined();
    // a ruined arm stays procedural, bare or armed
    const maimed = heroLookOf(heroWith('longsword', null), { parts: [{ id: 'armL', condition: 'mangled' }] });
    expect(v2HandModels(maimed.ap).off).toBeUndefined();
  });

  it('a two-armed model replaces both arms of the procedural view, tagged `both`', () => {
    const hero = heroWith('zweihander', null);
    const plain = heroView(heroLookOf(hero), { tMs: 0, light: 100 });
    expect(plain.layers.some((l) => l.hand === 'both')).toBe(true);
    install();
    const view = heroView(heroLookOf(hero), { tMs: 0, light: 100 });
    const v2 = view.layers.filter(isV2Layer);
    expect(v2.map((l) => l.hand)).toEqual(['both']);
    expect(view.layers.some((l) => !isV2Layer(l) && (l.hand === 'both' || l.hand === 'main' || l.hand === 'off'))).toBe(false);
    // hung centred on the frame's bottom edge
    expect([v2[0]!.x, v2[0]!.y]).toEqual([(GAME_W - W) / 2, GAME_H - H]);
    // the off arm's block is the two-hander's
    const block = heroClip(heroLookOf(hero), { kind: 'defend' });
    expect(v2ClipCast(heroLookOf(hero).ap, v2HandModels(heroLookOf(hero).ap), block).acting).toMatchObject({ hand: 'main', name: 'block' });
  });

  it('a gesture sets the thing in hand aside: the bare hand of its side plays it, with its prop\'s or element\'s row', () => {
    install();
    const look = heroLookOf(heroWith('longsword', 'wooden_buckler'));
    const own = v2HandModels(look.ap);
    // a drink: the buckler has no row for it, the bare off hand has
    const drink = heroClip(look, { kind: 'use_item', itemBase: 'blood_vial' });
    expect(drink.anim).toBe('drink');
    const cast = v2ClipCast(look.ap, own, drink);
    expect(cast.models.off?.id).toBe('hand_off');
    expect(cast.models.main?.id).toBe('longsword');
    expect(cast.acting).toMatchObject({ hand: 'off', name: 'drink' });
    // its length is the row's (8 frames at 10 fps)
    expect(drink.ms).toBe(800);
    // the shield bashes with its own row (no gesture)
    expect(v2ClipCast(look.ap, own, { anim: 'punch', hand: 'off' }).acting).toMatchObject({ hand: 'off', name: 'punch' });
    expect(v2ClipCast(look.ap, own, { anim: 'punch', hand: 'off' }).models.off?.id).toBe('wooden_buckler');
    // a templar's spell is the holy row; a hunter's the plain one
    expect(v2ClipCast(look.ap, own, { anim: 'cast', hand: 'off' }).acting?.name).toBe('cast_holy');
    const hunter = heroLookOf(heroWith('longsword', 'wooden_buckler', 'hunter'));
    expect(v2ClipCast(hunter.ap, v2HandModels(hunter.ap), { anim: 'cast', hand: 'off' }).acting?.name).toBe('cast');
    // throwing knives: the knife's row; a bomb: the plain throw
    const knives = heroClip(look, { kind: 'use_item', itemBase: 'throwing_knives' });
    expect(v2ClipCast(look.ap, own, knives)).toMatchObject({ acting: { hand: 'main', name: 'throw_knife' } });
    expect(v2ClipCast(look.ap, own, knives).models.main?.id).toBe('hand_main');
    expect(v2ClipCast(look.ap, own, { ...knives, prop: 'bomb' }).acting?.name).toBe('throw');
    // while the drink plays the off hand shows the bare hand's cel
    const view = heroView(look, { tMs: 0, light: 100, clip: { clip: drink, tMs: 450 } });
    const idle = heroView(look, { tMs: 0, light: 100 });
    const off = (v: typeof view) => v.layers.find((l) => isV2Layer(l) && l.hand === 'off')!;
    expect(off(view).buf).not.toBe(off(idle).buf);
    // a light held in the hand is not set aside for a spell: it is raised
    const torch = heroLookOf(heroWith('longsword', 'torch'));
    expect(v2ClipCast(torch.ap, v2HandModels(torch.ap), { anim: 'cast', hand: 'off' })).toMatchObject({ acting: { hand: 'off', name: 'raise_light' } });
    // without the gesture's row anywhere: nothing of the pack plays it
    install((id) => id !== 'hand_off');
    const none = heroLookOf(heroWith('longsword', 'wooden_buckler'));
    expect(v2ClipCast(none.ap, v2HandModels(none.ap), drink).acting).toBeNull();
  });

  it('prayer and bandaging are the two-armed `hands`; the body\'s blows their own model over the hands', () => {
    install();
    const look = heroLookOf(heroWith('longsword', 'wooden_buckler'));
    const pray = heroClip(look, { kind: 'heal' });
    expect(pray.anim).toBe('pray');
    const cast = v2ClipCast(look.ap, v2HandModels(look.ap), pray);
    expect(cast.models).toEqual({ main: expect.objectContaining({ id: 'hands' }) });
    expect(cast.acting).toMatchObject({ hand: 'main', name: 'pray' });
    const view = heroView(look, { tMs: 0, light: 100, clip: { clip: pray, tMs: 300 } });
    expect(view.layers.filter(isV2Layer).map((l) => l.hand)).toEqual(['both']);
    expect(view.layers.some((l) => !isV2Layer(l) && (l.hand === 'main' || l.hand === 'off'))).toBe(false);
    // a hurt arm cannot pray with the pack's two whole hands: procedural
    const hurt = heroLookOf(heroWith('longsword', 'wooden_buckler'), { parts: [{ id: 'armL', condition: 'mangled' }] });
    expect(v2ClipCast(hurt.ap, v2HandModels(hurt.ap), pray).acting).toBeNull();
    // a kick: the hands keep their models, the boot is the pack's (the procedural boot is gone)
    const kick = { anim: 'kick' as const, hand: 'body' as const, ms: 800, impactMs: 200, loop: false };
    const k = v2ClipCast(look.ap, v2HandModels(look.ap), kick);
    expect(k.body).toMatchObject({ def: { id: 'body_kick' }, name: 'kick' });
    expect(k.models.main?.id).toBe('longsword');
    const plain = heroView(look, { tMs: 0, light: 100, clip: { clip: kick, tMs: 250 } });
    const body = plain.layers.filter((l) => l.hand === 'body');
    expect(body).toHaveLength(1);
    expect(isV2Layer(body[0]!)).toBe(true);
    // its timing is the row's
    expect(heroClip(look, { kind: 'attack', anim: 'kick' })).toMatchObject({ anim: 'kick', ms: 700, impactMs: 200 });
  });

  it('the warm-up fetches the models of the hero\'s hands at rest, not the gestures\' hands nor every weapon of the pack', () => {
    install(() => false);
    const ap = heroLookOf(heroWith('rusted_shortsword', 'kite_shield')).ap;
    // nothing decoded yet: the pack's definitions decide
    expect(v2HandModels(ap)).toEqual({});
    // (the bare hands' gestures and the two-armed `hands` are fetched the first time one is played)
    expect(v2HeroModelIds(ap).sort()).toEqual(['longsword', 'wooden_buckler']);
    expect(v2HeroModelIds(heroLookOf(heroWith(null, null)).ap).sort()).toEqual(['hand_main', 'hand_off']);
    const pack = buildPack(Object.fromEntries(MODELS), Object.fromEntries(MODELS.map(([p]) => [p.replace('viewmodel.json', 'sheet.png'), `blob:${p}`])));
    const files = packFiles(pack, { viewmodels: v2HeroModelIds(ap) });
    expect(files.sort()).toEqual(['viewmodels/longsword/sheet.png', 'viewmodels/wooden_buckler/sheet.png']);
    // without the filter: every view model, as before
    expect(packFiles(pack).length).toBe(MODELS.length);
  });
});
