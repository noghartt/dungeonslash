// Gallery group `hero`: the paper doll matrix (origins x kits, every equipment base, body states, animations).

import type { GalleryEntry } from '../../pixel/gallery-types';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import { PAL } from '../../pixel/palette';
import { ORIGINS, type ItemBaseId, type OriginId } from '../../../data/ids';
import type { ActorAnim, HeroLook } from '../types';
import { heroActor } from './actor';
import { heroPortrait } from './portrait';
import { ORIGIN_KITS, lookOf } from './kits';
import { OFFHANDS, WEAPONS } from './weapons';
import { CHEST_LOOKS, FOOT_LOOKS, HAND_LOOKS, LEG_LOOKS } from './armor';
import { renderOssuaryStage, SLOTS } from '../../pixel/styleframe/ossuary';
import { createEnemyActor } from '../index';

const FLOOR = PAL.stone[3]!;

function cellBg(g: PixelBuffer, x: number, y: number, w: number, h: number): void {
  g.fillRect(x, y, w, h, PAL.stone[1]!);
  g.fillRect(x, y + h - 10, w, 10, (px, py) => (((px >> 3) + (py >> 2)) % 2 ? FLOOR : PAL.stone[2]!));
}

/** Draw one hero look playing `anim` at clip time t into a cell (clipped to the cell). */
function drawHero(g: PixelBuffer, look: HeroLook, anim: ActorAnim, t: number, cell: { x: number; w: number; h: number }, cx: number, variant?: string): void {
  const a = heroActor(look);
  a.play(anim, { variant });
  if (t > 0) a.update(Math.min(t, a.timing(anim).loop ? t : a.timing(anim).duration - 1));
  const c = new PixelBuffer(cell.w, cell.h);
  a.draw(c, cx, cell.h - 12, { flip: false });
  g.blit(c, cell.x, 0);
}

function strip(looks: [string, HeroLook][], cellW: number, t: number, anim: ActorAnim = 'idle', h = 118, ax = 0.42): PixelBuffer {
  const g = new PixelBuffer(cellW * looks.length, h);
  looks.forEach(([label, look], i) => {
    cellBg(g, i * cellW, 0, cellW, h);
    drawHero(g, look, anim, t, { x: i * cellW, w: cellW, h }, Math.round(cellW * ax));
    drawText(g, label.toUpperCase().replace(/_/g, ' '), i * cellW + 2, 2, PAL.bone[5]!);
  });
  return g;
}

/** Frames of one animation side by side: evenly spread over the clip, one of them exactly on the impact/release. */
function film(look: HeroLook, anim: ActorAnim, frames: number, cellW: number, variant?: string): PixelBuffer {
  const h = FILM_H;
  const a = heroActor(look);
  const tm = a.timing(anim);
  const g = new PixelBuffer(cellW * frames, h);
  const times = Array.from({ length: frames }, (_, i) => (tm.duration * i) / (frames - 1));
  const mark = tm.impact ?? tm.release;
  let marked = -1;
  if (mark !== undefined) {
    marked = Math.round(mark * (frames - 1));
    times[marked] = mark * tm.duration;
  }
  for (let i = 0; i < frames; i++) {
    cellBg(g, i * cellW, 0, cellW, h);
    // falls and flights travel left: give them room in the cell
    const ax = variant === 'dragged' ? cellW - 8 : anim === 'death' || anim === 'dead' || anim === 'flee' ? cellW * 0.6 : cellW * 0.36;
    drawHero(g, look, anim, times[i]!, { x: i * cellW, w: cellW, h }, Math.round(ax), variant);
    if (i === marked) drawText(g, tm.impact !== undefined ? 'IMPACT' : 'RELEASE', i * cellW + 2, h - 8, tm.impact !== undefined ? PAL.blood[6]! : PAL.gold[6]!);
    drawText(g, `${Math.round(times[i]!)}`, i * cellW + cellW - 22, h - 8, PAL.stone[5]!);
  }
  drawText(g, anim.toUpperCase().replace(/_/g, ' ') + (variant ? ` ${variant.toUpperCase()}` : ''), 2, 2, PAL.bone[6]!);
  return g;
}

const FILM_W = 112;
const FILM_H = 140;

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

/** One weapon at every rarity: the glint colour travelling up the blade (magic teal, rare gold, cursed violet, relic copper). */
const RARITIES = ['common', 'magic', 'rare', 'cursed', 'relic'] as const;
const rarityLooks = (): [string, HeroLook][] =>
  RARITIES.map((r) => [r, lookOf('templar', { ...ORIGIN_KITS.templar, mainHand: { baseId: 'longsword', rarity: r }, offHand: undefined })]);

/** Long weapons at their wind-up and impact frames, in cells big enough to show the whole reach. */
function longReach(): PixelBuffer {
  const cw = 200;
  const ch = 210;
  const shots: [string, ItemBaseId, ActorAnim, number][] = [
    ['zweihander wind-up', 'zweihander', 'swing_heavy', 0.28],
    ['zweihander impact', 'zweihander', 'swing_heavy', 0.42],
    ['halberd wind-up', 'halberd', 'swing_heavy', 0.28],
    ['spear thrust', 'spear', 'thrust', 0.45],
    ['spear throw', 'spear', 'throw', 0.3],
    ['warhammer slam', 'warhammer', 'slam', 0.5],
  ];
  const g = new PixelBuffer(cw * 3, ch * 2);
  shots.forEach(([label, id, anim, u], i) => {
    const x = (i % 3) * cw;
    const y = Math.floor(i / 3) * ch;
    const look = lookOf('templar', { ...ORIGIN_KITS.templar, mainHand: { baseId: id, rarity: 'common' }, offHand: undefined });
    const a = heroActor(look);
    const cell = new PixelBuffer(cw, ch);
    cellBg(cell, 0, 0, cw, ch);
    a.play(anim);
    const tm = a.timing(anim);
    a.update(tm.duration * (label.includes('impact') || label.includes('thrust') ? (tm.impact ?? u) : u));
    a.draw(cell, Math.round(cw * 0.35), ch - 12, { flip: false });
    drawText(cell, label.toUpperCase(), 2, 2, PAL.bone[5]!);
    g.blit(cell, x, y);
  });
  return g;
}

/** Portraits: every origin at 64/48/32, then states and headwear at 48. */
function portraits(): PixelBuffer {
  const g = new PixelBuffer(4 * 160 + 4, 3 * 80).clear(PAL.stone[1]!);
  ORIGINS.forEach((o, i) => {
    let x = i * 160 + 4;
    for (const size of [64, 48, 32] as const) {
      g.blit(heroPortrait(lookOf(o), { size, frame: true }), x, 4);
      x += size + 4;
    }
    drawText(g, o.toUpperCase(), i * 160 + 4, 72, PAL.bone[5]!);
  });
  const base = lookOf('templar', { ...ORIGIN_KITS.templar, head: undefined });
  const states: [string, HeroLook][] = [
    ['injured', { ...base, eyes: { eyeL: 'intact', eyeR: 'injured' } }],
    ['lost', { ...base, eyes: { eyeL: 'intact', eyeR: 'lost' } }],
    ['glass', { ...base, eyes: { eyeL: 'intact', eyeR: 'glass' } }],
    ['eldritch', { ...base, eyes: { eyeL: 'eldritch', eyeR: 'eldritch' } }],
    ['bloodied', { ...base, condition: { ...base.condition, bloodied: 0.9 } }],
    ["death's door", { ...base, condition: { ...base.condition, deathsDoor: true, bloodied: 0.4 } }],
    ['afflicted', { ...base, condition: { ...base.condition, mind: 'afflicted' } }],
    ['virtuous', { ...base, condition: { ...base.condition, mind: 'virtuous' } }],
    ['gore off', { ...base, eyes: { eyeL: 'intact', eyeR: 'injured' }, condition: { ...base.condition, deathsDoor: true, bloodied: 0.9, gore: 'off' } }],
    ['far eye lost', { ...base, eyes: { eyeL: 'lost', eyeR: 'intact' } }],
  ];
  const heads: [string, HeroLook][] = (['leather_hood', 'iron_sallet', 'plague_doctor_mask', 'templar_greathelm', 'bone_crown'] as const).map((h) => [
    h.split('_')[h.startsWith('templar') || h.startsWith('plague') ? 1 : 0]!,
    lookOf('templar', { ...ORIGIN_KITS.templar, head: { baseId: h, rarity: 'common' }, chest: { baseId: h === 'leather_hood' ? 'leather_jerkin' : 'plate_cuirass', rarity: 'common' } }),
  ]);
  [...states, ...heads].forEach(([label, look], i) => {
    const x = (i % 9) * 71 + 4;
    const y = 84 + Math.floor(i / 9) * 76;
    g.blit(heroPortrait(look, { size: 48, frame: true }), x, y);
    drawText(g, label.toUpperCase().slice(0, 11), x, y + 51, PAL.bone[5]!);
  });
  return g;
}

/** Heads cropped around the face at 4x: the eye states must read at a glance. */
function eyeCloseups(): PixelBuffer {
  const looks = eyeLooks();
  const cw = 30;
  const ch = 34;
  const g = new PixelBuffer(cw * looks.length, ch + 10).clear(PAL.stone[1]!);
  looks.forEach(([label, look], i) => {
    const a = heroActor(look);
    const f = a.frame({ flip: false });
    const head = a.attach('head', { flip: false })!;
    const cx = Math.round(f.anchor[0] + head[0]);
    const cy = Math.round(f.anchor[1] + head[1]);
    g.blit(f.buf.crop(cx - cw / 2, cy - ch / 2 - 2, cw, ch), i * cw, 0);
    drawText(g, label.replace('eye ', '').toUpperCase().slice(0, 5), i * cw + 2, ch + 2, PAL.bone[5]!);
  });
  return g;
}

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

/** The four origin kits lit in the Ossuary at stage scale (1:1 game pixels), a skeleton in rank 4 for scale. */
function inRoom(t: number): PixelBuffer {
  return renderOssuaryStage(t, (s) => {
    const xs = [SLOTS.heroHome - 40, SLOTS.heroHome + 60, SLOTS.heroStrike + 70, SLOTS.ranks[1] + 50];
    ORIGINS.forEach((o, i) => {
      const a = heroActor(lookOf(o));
      a.play('idle');
      a.update(t + i * 370);
      s.shadow(xs[i]! + 2);
      a.draw(s.g, xs[i]!, s.floorY, { emissive: s.emissive, occlusion: s.occlusion });
      s.lights.push(...a.lights(xs[i]!, s.floorY));
    });
    const foe = createEnemyActor('skeleton_soldier', { seed: 3 });
    foe.play('idle');
    foe.update(t);
    s.shadow(SLOTS.ranks[3], 17);
    foe.draw(s.g, SLOTS.ranks[3], s.floorY, { emissive: s.emissive, occlusion: s.occlusion });
  });
}

export const galleryEntries: GalleryEntry[] = [
  animEntry('in_ossuary', 640, 360, 'the four kits lit in the Ossuary at 1:1 stage scale (skeleton in rank 4 for scale)', inRoom, 2),
  animEntry('kits', 4 * 120, 118, 'origin starter kits (templar, hunter, occultist, gravedigger), idle', (t) => strip(kits(), 120, t)),
  stillEntry('main_hands', 6 * 160, 3 * 150, 'every main-hand base', () => grid(weaponLooks(), 6, 160, 0, 150, 0.25)),
  stillEntry('off_hands', 8 * 110, 118, 'every off-hand base', () => strip(offLooks(), 110, 0)),
  stillEntry('heads', 9 * 90, 118, 'bare heads per origin + every head base', () => strip(headLooks(), 90, 0)),
  stillEntry('chests', 7 * 100, 118, 'bare + every chest base', () => strip(chestLooks(), 100, 0)),
  stillEntry('legs_feet_hands', 4 * 120, 118, 'legs, feet and hands bases', () => strip(limbLooks(), 120, 0)),
  stillEntry('eyes', 5 * 90, 118, 'eye states: intact, injured, lost, glass, eldritch', () => strip(eyeLooks(), 90, 0)),
  stillEntry('portraits', 4 * 160 + 4, 3 * 80, 'heroPortrait: origins at 64 / 48 / 32 px, eye states, blood, Death\'s Door, mind, gore off, headwear (48 px)', portraits, 2),
  stillEntry('eyes_closeup', 5 * 30, 44, 'eye states at 4x: intact, injured (blood down the cheek), lost (bandage), glass, eldritch (glow)', eyeCloseups, 4),
  stillEntry('long_reach', 600, 420, 'zweihander, halberd, spear and warhammer at full reach (wind-up / impact): nothing clips', longReach),
  animEntry('rarity', 5 * 110, 118, 'longsword at common / magic / rare / cursed / relic: the rarity glint', (t) => strip(rarityLooks(), 110, t)),
  animEntry('body_states', 7 * 100, 2 * 118, 'severed / mangled limbs, prostheses, Death\'s Door, bloodied, mind aura', (t) => grid(bodyLooks(), 7, 100, t)),
  ...ANIMS.map(([o, anim, variant]) => stillEntry(`anim_${o}_${anim}${variant ? `_${variant}` : ''}`, 8 * FILM_W, FILM_H, `${o} ${anim} (8 frames over the clip, ms under each)`, () => film(lookOf(o), anim, 8, FILM_W, variant), 1)),
];

function grid(looks: [string, HeroLook][], cols: number, cellW: number, t = 0, cellH = 118, ax = 0.42): PixelBuffer {
  const rows = Math.ceil(looks.length / cols);
  const g = new PixelBuffer(cols * cellW, rows * cellH);
  looks.forEach(([label, look], i) => {
    const x = (i % cols) * cellW;
    const y = Math.floor(i / cols) * cellH;
    const cell = strip([[label, look]], cellW, t, 'idle', cellH, ax);
    g.blit(cell, x, y);
  });
  return g;
}
