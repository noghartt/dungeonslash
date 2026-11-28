// Gallery group `hero`: the paper doll matrix (origins x kits, every equipment base, body states, animations).

import type { GalleryEntry } from '../../pixel/gallery-types';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import { PAL } from '../../pixel/palette';
import { ORIGINS, type ItemBaseId, type OriginId } from '../../../data/ids';
import type { ActorAnim, HeroLook } from '../types';
import { heroActor } from './actor';
import { ORIGIN_KITS, lookOf } from './kits';
import { OFFHANDS, WEAPONS } from './weapons';
import { CHEST_LOOKS, FOOT_LOOKS, HAND_LOOKS, LEG_LOOKS } from './armor';

const FLOOR = PAL.stone[3]!;

function cellBg(g: PixelBuffer, x: number, y: number, w: number, h: number): void {
  g.fillRect(x, y, w, h, PAL.stone[1]!);
  g.fillRect(x, y + h - 10, w, 10, (px, py) => (((px >> 3) + (py >> 2)) % 2 ? FLOOR : PAL.stone[2]!));
}

/** Draw one hero look playing `anim` at clip time t into a cell; returns the actor anchor y. */
function drawHero(g: PixelBuffer, look: HeroLook, anim: ActorAnim, t: number, cx: number, floor: number, variant?: string): void {
  const a = heroActor(look);
  a.play(anim, { variant });
  if (t > 0) a.update(Math.min(t, a.timing(anim).loop ? t : a.timing(anim).duration - 1));
  a.draw(g, cx, floor, { flip: false });
}

function strip(looks: [string, HeroLook][], cellW: number, t: number, anim: ActorAnim = 'idle'): PixelBuffer {
  const h = 118;
  const g = new PixelBuffer(cellW * looks.length, h);
  looks.forEach(([label, look], i) => {
    cellBg(g, i * cellW, 0, cellW, h);
    drawHero(g, look, anim, t, i * cellW + Math.round(cellW * 0.42), h - 12);
    drawText(g, label.toUpperCase().replace(/_/g, ' '), i * cellW + 2, 2, PAL.bone[5]!);
  });
  return g;
}

/** Frames of one animation side by side (a filmstrip at fixed times). */
function film(look: HeroLook, anim: ActorAnim, frames: number, cellW: number, variant?: string): PixelBuffer {
  const h = 118;
  const a = heroActor(look);
  const tm = a.timing(anim);
  const g = new PixelBuffer(cellW * frames, h);
  for (let i = 0; i < frames; i++) {
    cellBg(g, i * cellW, 0, cellW, h);
    const t = (tm.duration * i) / frames;
    drawHero(g, look, anim, t, i * cellW + Math.round(cellW * 0.4), h - 12, variant);
    if (tm.impact !== undefined && Math.abs(i / frames - tm.impact) < 0.5 / frames) drawText(g, 'IMPACT', i * cellW + 2, h - 8, PAL.blood[6]!);
    if (tm.release !== undefined && Math.abs(i / frames - tm.release) < 0.5 / frames) drawText(g, 'RELEASE', i * cellW + 2, h - 8, PAL.gold[6]!);
  }
  drawText(g, anim.toUpperCase().replace(/_/g, ' ') + (variant ? ` ${variant.toUpperCase()}` : ''), 2, 2, PAL.bone[6]!);
  return g;
}

const animEntry = (id: string, w: number, h: number, label: string, render: (t: number) => PixelBuffer, scale = 2): GalleryEntry => ({
  id,
  group: 'hero',
  w,
  h,
  scale,
  animated: true,
  label,
  draw: (ctx, t) => putBuffer(ctx, render(t)),
});

const once = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

const stillEntry = (id: string, w: number, h: number, label: string, render: () => PixelBuffer, scale = 2): GalleryEntry => {
  const get = once(render);
  return { id, group: 'hero', w, h, scale, label, draw: (ctx) => putBuffer(ctx, get()) };
};

const kits = (): [string, HeroLook][] => ORIGINS.map((o) => [o, lookOf(o)]);

/** Every main-hand base in the hunter's coat, idle. */
const weaponLooks = (): [string, HeroLook][] =>
  (Object.keys(WEAPONS) as ItemBaseId[]).map((id) => [id, lookOf('templar', { ...ORIGIN_KITS.templar, mainHand: { baseId: id, rarity: 'common' }, offHand: undefined, head: undefined })]);
const offLooks = (): [string, HeroLook][] =>
  (Object.keys(OFFHANDS) as ItemBaseId[]).map((id) => [id, lookOf('hunter', { ...ORIGIN_KITS.hunter, offHand: { baseId: id, rarity: 'common' } })]);
const HEADS: (ItemBaseId | undefined)[] = [undefined, 'leather_hood', 'iron_sallet', 'plague_doctor_mask', 'templar_greathelm', 'bone_crown'];
const headLooks = (): [string, HeroLook][] =>
  HEADS.flatMap((h) => (h ? [[h, lookOf('templar', { ...ORIGIN_KITS.templar, head: { baseId: h, rarity: 'common' } })] as [string, HeroLook]] : ORIGINS.map((o) => [`${o} bare`, lookOf(o, { ...ORIGIN_KITS[o], head: undefined })] as [string, HeroLook])));
const chestLooks = (): [string, HeroLook][] =>
  Object.keys(CHEST_LOOKS).map((id) => [id, lookOf('templar', { mainHand: { baseId: 'longsword', rarity: 'common' }, chest: id === 'none' ? undefined : { baseId: id as ItemBaseId, rarity: 'common' }, legs: { baseId: 'cloth_trousers', rarity: 'common' }, feet: { baseId: 'worn_boots', rarity: 'common' } })]);
const limbLooks = (): [string, HeroLook][] => {
  const out: [string, HeroLook][] = [];
  const legs = Object.keys(LEG_LOOKS);
  const feet = Object.keys(FOOT_LOOKS);
  const hands = Object.keys(HAND_LOOKS);
  for (let i = 0; i < 4; i++) {
    const l = legs[i % legs.length]!;
    const f = feet[i % feet.length]!;
    const h = hands[i % hands.length]!;
    out.push([`${l} ${f} ${h}`.replace(/none/g, 'bare'), lookOf('templar', { mainHand: { baseId: 'mace', rarity: 'common' }, chest: { baseId: 'leather_jerkin', rarity: 'common' }, legs: l === 'none' ? undefined : { baseId: l as ItemBaseId, rarity: 'common' }, feet: f === 'none' ? undefined : { baseId: f as ItemBaseId, rarity: 'common' }, hands: h === 'none' ? undefined : { baseId: h as ItemBaseId, rarity: 'common' } })]);
  }
  return out;
};

const bodyLooks = (): [string, HeroLook][] => {
  const base = lookOf('hunter');
  const healthy = base.parts;
  return [
    ['arm R severed', { ...base, parts: { ...healthy, armR: 'severed' } }],
    ['arm L severed', { ...base, parts: { ...healthy, armL: 'severed' } }],
    ['leg R severed', { ...base, parts: { ...healthy, legR: 'severed' } }],
    ['arm R mangled', { ...base, parts: { ...healthy, armR: 'mangled' } }],
    ['leg L mangled', { ...base, parts: { ...healthy, legL: 'mangled' } }],
    ['hook hand', { ...base, prosthetics: { armR: 'hook_hand' } }],
    ['clockwork arm', { ...base, prosthetics: { armR: 'clockwork_arm' } }],
    ['peg leg', { ...base, prosthetics: { legR: 'peg_leg' } }],
    ['iron leg', { ...base, prosthetics: { legL: 'iron_leg' } }],
    ['deaths door', { ...base, condition: { ...base.condition, deathsDoor: true } }],
    ['bloodied', { ...base, condition: { ...base.condition, bloodied: 0.8 } }],
    ['afflicted', { ...base, condition: { ...base.condition, mind: 'afflicted' } }],
    ['virtuous', { ...base, condition: { ...base.condition, mind: 'virtuous' } }],
  ];
};

const eyeLooks = (): [string, HeroLook][] =>
  (['intact', 'injured', 'lost', 'glass', 'eldritch'] as const).map((e) => [`eye ${e}`, lookOf('templar', { ...ORIGIN_KITS.templar, head: undefined }, { eyes: { eyeL: e === 'lost' ? 'intact' : e, eyeR: e } })]);

const ANIMS: [OriginId, ActorAnim, string?][] = [
  ['hunter', 'swing_heavy'],
  ['hunter', 'swing_light'],
  ['hunter', 'shoot'],
  ['templar', 'thrust'],
  ['templar', 'guard'],
  ['templar', 'slam'],
  ['occultist', 'stab'],
  ['occultist', 'cast'],
  ['gravedigger', 'swing_heavy'],
  ['gravedigger', 'slam'],
  ['hunter', 'use_item'],
  ['hunter', 'throw'],
  ['hunter', 'buff'],
  ['templar', 'walk'],
  ['hunter', 'hit'],
  ['hunter', 'stagger'],
  ['hunter', 'dodge'],
  ['hunter', 'flee'],
  ['hunter', 'death'],
  ['hunter', 'dead', 'dragged'],
];

export const galleryEntries: GalleryEntry[] = [
  animEntry('kits', 4 * 120, 118, 'origin starter kits (templar, hunter, occultist, gravedigger), idle', (t) => strip(kits(), 120, t)),
  stillEntry('main_hands', 6 * 110, 3 * 118, 'every main-hand base', () => grid(weaponLooks(), 6, 110)),
  stillEntry('off_hands', 8 * 100, 118, 'every off-hand base', () => strip(offLooks(), 100, 0)),
  stillEntry('heads', 9 * 90, 118, 'bare heads per origin + every head base', () => strip(headLooks(), 90, 0)),
  stillEntry('chests', 7 * 100, 118, 'bare + every chest base', () => strip(chestLooks(), 100, 0)),
  stillEntry('legs_feet_hands', 4 * 120, 118, 'legs, feet and hands bases', () => strip(limbLooks(), 120, 0)),
  stillEntry('eyes', 5 * 90, 118, 'eye states: intact, injured, lost, glass, eldritch', () => strip(eyeLooks(), 90, 0)),
  animEntry('body_states', 7 * 100, 2 * 118, 'severed / mangled limbs, prostheses, Death\'s Door, bloodied, mind aura', (t) => grid(bodyLooks(), 7, 100, t)),
  ...ANIMS.map(([o, anim, variant]) => stillEntry(`anim_${o}_${anim}${variant ? `_${variant}` : ''}`, 8 * 90, 118, `${o} ${anim} (8 frames over the clip)`, () => film(lookOf(o), anim, 8, 90, variant), 1)),
];

function grid(looks: [string, HeroLook][], cols: number, cellW: number, t = 0): PixelBuffer {
  const rows = Math.ceil(looks.length / cols);
  const g = new PixelBuffer(cols * cellW, rows * 118);
  looks.forEach(([label, look], i) => {
    const x = (i % cols) * cellW;
    const y = Math.floor(i / cols) * 118;
    const cell = strip([[label, look]], cellW, t);
    g.blit(cell, x, y);
  });
  return g;
}
