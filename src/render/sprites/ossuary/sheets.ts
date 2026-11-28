// Review sheets for the Ossuary creatures (DOM-free: PixelBuffers only). gallery.ts turns each sheet into a gallery
// entry; they are also what the artist looks at between rounds: film strips of every animation, the dismemberment
// states with their gibs, the variants, the forms of the bosses and the line-up on the battle staging.

import type { CreatureId, CreaturePartId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { drawText, textWidth } from '../../pixel/font';
import { bayer4 } from '../../pixel/dither';
import { LIGHT, LightMap, type Light } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import { OSSUARY_LAYOUT, ROOM_H, ROOM_W, SLOTS, lightLevel, renderOssuary, roomStatic } from '../../pixel/styleframe/ossuary';
import type { ActorAnim, ActorOptions } from '../types';
import { OssuaryActor } from './actor';
import { animOf, frameState, renderFrame, renderGib, rootIn, type CreatureModel, type FrameState } from './kit/model';
import { MODELS } from './models';

export interface Sheet {
  id: string;
  w: number;
  h: number;
  label: string;
  scale?: number;
  animated?: boolean;
  render(t: number): PixelBuffer;
}

const S = PAL.stone;

/** The gallery backdrop of the style frame: near-black with a floor strip. */
export function backdrop(w: number, h: number, floor = h - 6): PixelBuffer {
  const g = new PixelBuffer(w, h);
  g.fillRect(0, 0, w, h, (x, y) => (y > floor ? S[3]! : (x + y) % 2 === 0 && y > floor - 4 ? S[2]! : S[1]!));
  return g;
}

/** Blit a frame so that the actor's root lands on (x, y). */
export function place(g: PixelBuffer, m: CreatureModel, s: FrameState, x: number, y: number): void {
  const [rx, ry] = rootIn(m, s.facing);
  g.blit(renderFrame(m, s), Math.round(x - rx), Math.round(y - ry));
}

/** Tight cell size of a model: its frame trimmed to what the sheets need. */
function cellOf(m: CreatureModel): { cw: number; ch: number } {
  return { cw: m.w, ch: m.h };
}
/** Horizontal step between frames of a strip: frames overlap their empty margins. */
const stepOf = (m: CreatureModel): number => m.sheetStep ?? Math.round(m.w * 0.66);

/** A film strip: `times` (ms) of one animation side by side, each labelled with its time (and mark names). */
export function strip(m: CreatureModel, anim: string, times: readonly number[], over: Partial<FrameState> = {}, step?: number): PixelBuffer {
  const { cw, ch } = cellOf(m);
  const dx = step ?? stepOf(m);
  const W = dx * (times.length - 1) + cw;
  const g = backdrop(W, ch + 8, ch + 1);
  const a = animOf(m, anim);
  times.forEach((t, i) => {
    const s = frameState(anim, t, { clock: t, ...over });
    const [rx, ry] = rootIn(m, s.facing);
    g.blit(renderFrame(m, s), i * dx, ch + 1 - ry - 1);
    void rx;
    const mark = Object.entries(a.marks ?? {}).find(([, ms]) => Math.abs(ms - t) < 1)?.[0];
    const label = mark ? `${Math.round(t)} ${mark.toUpperCase()}` : `${Math.round(t)}`;
    drawText(g, label, i * dx + Math.floor((cw - textWidth(label)) / 2), ch + 2, mark ? PAL.gold[5]! : S[7]!);
  });
  return g;
}

/** Evenly spaced times through an animation, always including its marks. */
export function timesOf(m: CreatureModel, anim: string, n: number): number[] {
  const a = animOf(m, anim);
  const out = new Set<number>();
  for (let i = 0; i < n; i++) out.add(Math.round((a.duration * i) / (a.loop ? n : n - 1)));
  const marks = Object.values(a.marks ?? {});
  const list = [...out].sort((x, y) => x - y);
  // snap the nearest sample to each mark so the impact frame is on the sheet
  for (const mk of marks) {
    let best = 0;
    for (let i = 1; i < list.length; i++) if (Math.abs(list[i]! - mk) < Math.abs(list[best]! - mk)) best = i;
    list[best] = Math.round(mk);
  }
  return list.sort((x, y) => x - y);
}

function animStrip(m: CreatureModel, anim: string, n: number, over: Partial<FrameState> = {}, step?: number): PixelBuffer {
  return strip(m, anim, timesOf(m, anim, n), over, step);
}

/** Stack buffers vertically with a caption above each. */
export function stack(rows: readonly (readonly [string, PixelBuffer])[]): PixelBuffer {
  const W = Math.max(...rows.map(([, b]) => b.w));
  const H = rows.reduce((h, [, b]) => h + b.h + 8, 0);
  const g = new PixelBuffer(W, H).clear(S[1]!);
  let y = 0;
  for (const [label, b] of rows) {
    drawText(g, label.toUpperCase(), 2, y + 1, PAL.bone[4]!);
    g.blit(b, 0, y + 8);
    y += b.h + 8;
  }
  return g;
}

/** Every severable part lost in turn (stump, changed stance), with its gib lying beside the body. */
export function partsSheet(m: CreatureModel, parts: readonly CreaturePartId[], t: number, over: Partial<FrameState> = {}, step?: number): PixelBuffer {
  const { cw, ch } = cellOf(m);
  const dx = step ?? stepOf(m);
  const g = backdrop(dx * (parts.length - 1) + cw, ch + 8, ch + 1);
  parts.forEach((p, i) => {
    const s = frameState('idle', t, { lost: new Set([p]), ...over });
    const [rx, ry] = rootIn(m, s.facing);
    const x0 = i * dx;
    const gib = renderGib(m, p, over);
    if (gib) {
      // lie the gib on the floor in front of the body (toward the hero)
      // limbs lie along the floor, heads and lumps as they fell
      const limbPart = /^(arm|leg|fore|hind|extraArm)/.test(p);
      const b = limbPart ? turn(gib.buf) : gib.buf;
      const gx = s.facing === 'left' ? x0 + rx - Math.round(m.height * 0.42) - b.w : x0 + rx + Math.round(m.height * 0.42);
      g.blit(b, Math.max(x0, Math.min(x0 + cw - b.w, gx)), ch - b.h);
    }
    g.blit(renderFrame(m, s), x0, ch - ry);
    const label = `-${p}`.toUpperCase();
    drawText(g, label, x0 + Math.floor((cw - textWidth(label)) / 2), ch + 2, PAL.blood[6]!);
  });
  return g;
}

/** A gib turned a quarter (limbs at rest on the floor). */
function turn(b: PixelBuffer): PixelBuffer {
  const n = Math.max(b.w, b.h) + 2;
  const out = new PixelBuffer(n * 2, n * 2).blitRotated(b, b.w / 2, b.h / 2, n, n, Math.PI / 2);
  const bb = out.bounds();
  return bb ? out.crop(bb.x, bb.y, bb.w, bb.h) : b;
}

function creatureSheets(m: CreatureModel): Sheet[] {
  const out: Sheet[] = [];
  const facing = m.id === 'summoned_bone_thrall' ? 'right' : 'left';
  const over: Partial<FrameState> = { facing };
  const idle = (form: string, suffix: string, label: string): Sheet => ({
    id: `${m.id}_idle${suffix}`,
    w: m.w,
    h: m.h + 6,
    label,
    scale: m.w > 200 ? 2 : 3,
    animated: true,
    render: (t) => {
      const g = backdrop(m.w, m.h + 6, m.origin[1]);
      place(g, m, frameState('idle', t, { ...over, form }), rootIn(m, facing)[0], m.origin[1]);
      return g;
    },
  });
  out.push(idle('', '', `${m.id} idle`));
  for (const f of (m.forms ?? []).slice(1)) out.push(idle(f, `_${f}`, `${m.id} idle, form ${f}`));
  const names = Object.keys(m.anims).filter((n) => n !== 'idle' && n !== 'dead' && n !== 'advance' && n !== 'retreat');
  for (const name of names) {
    const a = animOf(m, name);
    const n = Math.max(5, Math.min(m.w > 200 ? 6 : 8, Math.round(a.duration / 130) + 1));
    // t = 0 of the animated preview is the frame after the main mark (the strike, the recoil)
    out.push({
      id: `${m.id}_${name}`,
      w: m.w + (n - 1) * stepOf(m),
      h: m.h + 8,
      label: `${m.id} ${name}: ${Math.round(a.duration)} ms${a.marks ? ', marks ' + Object.entries(a.marks).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') : ''}`,
      scale: 2,
      render: () => animStrip(m, name, n, over),
    });
  }
  if (m.severable.length || m.parts.length) {
    const list = m.parts.filter((p) => m.severable.includes(p) || m.partBone[p] === undefined);
    const shown = list.length ? list : m.parts;
    out.push({
      id: `${m.id}_parts`,
      w: m.w + (shown.length - 1) * stepOf(m),
      h: m.h + 8,
      label: `${m.id}: each part lost (stump, stance) and its gib`,
      scale: 2,
      animated: true,
      render: (t) => partsSheet(m, shown, t, over),
    });
  }
  return out;
}


// ---- the actors on the style frame's battle staging ----------------------------------------------------------------


export interface Cast {
  id: CreatureId;
  /** stage x of the anchor (rank slots: SLOTS.ranks; a two-rank boss stands between its two slots) */
  x: number;
  opts?: ActorOptions;
  anim?: ActorAnim;
  /** ms into the animation */
  at?: number;
  lost?: readonly CreaturePartId[];
  hp?: number;
}

const MODEL = new Map(MODELS.map((m) => [m.id, m]));
const HERO_SIDE = new Set(['summoned_bone_thrall']);

export function actorFor(c: Cast, t: number): OssuaryActor {
  const m = MODEL.get(c.id);
  if (!m) throw new Error(`no ossuary model ${c.id}`);
  const a = new OssuaryActor(m, c.opts, HERO_SIDE.has(c.id) ? 'right' : 'left');
  if (c.lost) a.setParts(Object.fromEntries(c.lost.map((p) => [p, 'severed'])));
  if (c.hp !== undefined) a.setHealth(c.hp);
  if (c.anim && c.anim !== 'idle') {
    a.play(c.anim, { loop: false });
    a.update(Math.max(0.001, Math.min(c.at ?? 0, a.timing(c.anim).duration - 1)));
    // the clock still runs for cloth and flames
    void t;
  } else {
    a.update(Math.max(0.001, t));
  }
  return a;
}

let stageLm: LightMap | undefined;

/** The style frame's lights (styleframe/ossuary.ts builds the same set for its own actors), light meter 100. */
function stageLights(): { lm: LightMap; lights: Light[] } {
  const L = OSSUARY_LAYOUT;
  const room = roomStatic(L);
  const lv = lightLevel(100);
  const ls = L.lightScale;
  if (!stageLm) {
    const shaftEnd = L.shaft.x0 + (L.stageY - L.shaft.y0) * L.shaft.slope;
    stageLm = new LightMap(ROOM_W, ROOM_H, { ambient: lv.ambient, steps: 7, edge: 0.3, vignette: lv.vignette }).setStatic([
      { x: L.rose.x, y: L.rose.y - 4, radius: 210 * ls, color: LIGHT.moon, squash: 1.3, intensity: 0.5 },
      { x: shaftEnd, y: L.stageY + 2, radius: 110 * ls, color: LIGHT.moon, squash: 0.3, intensity: 0.75 },
      { x: 360, y: L.stageY - 26 * L.k, radius: 230 * ls, color: [0.72, 0.6, 0.52], squash: 0.42, intensity: lv.fill, falloff: 1.1 },
    ]);
  }
  const lights: Light[] = [];
  room.torches.forEach((tc, i) => {
    lights.push({ x: tc.x, y: tc.y - 2, radius: 175 * ls, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, intensity: lv.torch, falloff: 1.8 });
    lights.push({ x: tc.x + 6, y: L.stageY - 6, radius: 120 * ls, color: LIGHT.torch, flicker: 0.16, seed: 10 + i, squash: 0.32, intensity: 0.8 * lv.torch });
  });
  room.candles.forEach((c, i) => lights.push({ x: c.x, y: c.y, radius: lv.candleRadius * ls, color: LIGHT.candle, flicker: 0.25, seed: 30 + i, intensity: 0.5 * lv.candle }));
  // the hunter's lantern (the style frame's explore scene stands him at x 210)
  lights.push({ x: 218, y: L.stageY - 45, radius: lv.heroRadius, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 1 });
  lights.push({ x: 218, y: L.stageY, radius: lv.heroRadius * 0.8, color: LIGHT.lantern, flicker: 0.08, seed: 3, squash: 0.35, intensity: 0.6 });
  return { lm: stageLm, lights };
}

/**
 * Actors on the style-frame Ossuary hall (640x360, floor line y 270, the hunter of the explore scene for scale):
 * the room comes lit from the style frame; the actors are drawn as albedo into their own layer through the
 * contract (`draw` with emissive + occlusion masks), lit by the same lights with the actor light floor, clamped
 * to the palette and laid over it. This is the path the battle scene takes.
 */
export function stage(cast: readonly Cast[], t: number, caption?: string): PixelBuffer {
  const L = OSSUARY_LAYOUT;
  const frame = renderOssuary(t, { scene: 'explore' });
  const layer = new PixelBuffer(ROOM_W, ROOM_H);
  const emissive = new Uint8Array(ROOM_W * ROOM_H);
  const occlusion = new Uint8Array(ROOM_W * ROOM_H);
  const { lm, lights } = stageLights();
  // back ranks first, so a front-rank blade overlaps the body behind it
  const order = [...cast].sort((a, b) => b.x - a.x);
  for (const c of order) {
    const a = actorFor(c, t);
    // contact shadow straight onto the floor
    const w = a.ranks === 2 ? 44 : Math.max(12, Math.round(a.height * 0.2));
    for (let y = -3; y <= 3; y++) {
      for (let x = -w; x <= w; x++) {
        const d = (x / w) ** 2 + (y / 3) ** 2;
        if (d < 1 && 1 - d > bayer4(c.x + x, L.stageY + y) * 0.8) frame.set(c.x + x, L.stageY + y, PAL.stone[0]!);
      }
    }
    a.draw(layer, c.x, L.stageY, { emissive, occlusion });
    lights.push(...a.lights(c.x, L.stageY));
  }
  lm.render(lights, t).apply(layer, emissive, { floorMask: occlusion });
  quantize(layer);
  frame.blit(layer, 0, 0);
  if (caption) drawText(frame, caption.toUpperCase(), 6, 22, PAL.bone[5]!);
  return frame;
}

const [R1, R2, R3, R4] = SLOTS.ranks;
const BOSS_X = Math.round((R1 + R2) / 2);

export const LINEUPS: readonly { id: string; label: string; cast: readonly Cast[] }[] = [
  {
    id: 'lineup_commons',
    label: 'the rank and file: thrall (hero side), skeleton_soldier, ghoul, skeleton_archer, crypt_acolyte',
    cast: [
      { id: 'summoned_bone_thrall', x: 258 },
      { id: 'skeleton_soldier', x: R1 },
      { id: 'ghoul', x: R2 },
      { id: 'skeleton_archer', x: R3 },
      { id: 'crypt_acolyte', x: R4 },
    ],
  },
  {
    id: 'lineup_elites',
    label: 'grave_knight (elite), bone_rat_swarm, mimic, skeleton_soldier variants rags + veteran',
    cast: [
      { id: 'grave_knight', x: R1 },
      { id: 'bone_rat_swarm', x: R2 - 6 },
      { id: 'mimic', x: R3 - 10 },
      { id: 'skeleton_soldier', x: R4 - 26, opts: { variant: 'rags' } },
      { id: 'skeleton_soldier', x: R4 + 22, opts: { variant: 'veteran' } },
    ],
  },
  {
    id: 'lineup_bone_warden',
    label: 'bone_warden (ranks 1-2) with a soldier and an archer behind',
    cast: [
      { id: 'bone_warden', x: BOSS_X },
      { id: 'skeleton_soldier', x: R3, opts: { variant: 'veteran' } },
      { id: 'skeleton_archer', x: R4 },
    ],
  },
  {
    id: 'lineup_rat_mother',
    label: 'rat_mother (ranks 1-2) and her brood',
    cast: [
      { id: 'rat_mother', x: BOSS_X + 14 },
      { id: 'bone_rat_swarm', x: R4 - 8, opts: { variant: 'black' } },
    ],
  },
  {
    id: 'lineup_choir',
    label: 'choir_of_teeth (ranks 1-2), second verse',
    cast: [
      { id: 'choir_of_teeth', x: BOSS_X + 22, opts: { phase: 1 } },
      { id: 'crypt_acolyte', x: R4 + 10, opts: { variant: 'censer' } },
    ],
  },
  {
    id: 'lineup_aftermath',
    label: 'forms and wounds: warden unbound and one-armed, a soldier beheaded, the acolyte mid-cast',
    cast: [
      { id: 'bone_warden', x: BOSS_X, opts: { phase: 1 }, lost: ['armL'] },
      { id: 'skeleton_soldier', x: R3, lost: ['head'] },
      { id: 'crypt_acolyte', x: R4, anim: 'cast', at: 500 },
    ],
  },
];

// ---- variety, state looks, the reel ----------------------------------------------------------------------------------

/** Several actors side by side on the gallery backdrop, each with a caption. */
function row(items: readonly { cast: Omit<Cast, 'x'>; label: string; setup?: (a: OssuaryActor) => void }[], cell: number, h: number, floor: number, t: number): PixelBuffer {
  const g = backdrop(cell * items.length, h + 8, floor + 1);
  items.forEach((it, i) => {
    const a = actorFor({ ...it.cast, x: 0 }, t);
    it.setup?.(a);
    a.draw(g, i * cell + Math.round(cell / 2), floor);
    drawText(g, it.label.toUpperCase(), i * cell + Math.floor((cell - textWidth(it.label.toUpperCase())) / 2), floor + 3, PAL.bone[4]!);
  });
  return g;
}

/** Every animation of a creature in turn, through the real actor (play / update / draw): the contract in motion. */
function reel(m: CreatureModel, t: number): { buf: PixelBuffer; anim: string } {
  const facing = HERO_SIDE.has(m.id) ? 'right' : 'left';
  const a = new OssuaryActor(m, {}, facing);
  const names = a.anims.filter((n) => n !== 'dead' && n !== 'retreat' && n !== 'advance');
  // start on the first attack so that t = 0 is a strike, not a neutral pose
  const firstSkill = names.findIndex((n) => a.timing(n).impact !== undefined || a.timing(n).release !== undefined);
  const seq = [...names.slice(Math.max(0, firstSkill)), ...names.slice(0, Math.max(0, firstSkill)), 'dead' as const];
  const spans = seq.map((n) => (a.timing(n).loop ? (n === 'dead' ? 700 : 1100) : a.timing(n).duration + 180));
  const total = spans.reduce((x, y) => x + y, 0);
  const first = a.timing(seq[0]!);
  const lead = (first.impact ?? first.release ?? 0) * first.duration;
  let local = (((t + lead) % total) + total) % total;
  let name: ActorAnim = seq[0]!;
  for (let i = 0; i < seq.length; i++) {
    if (local < spans[i]!) {
      name = seq[i]!;
      break;
    }
    local -= spans[i]!;
  }
  a.play(name);
  // step in frames so the events fire as they would in the scene (a one-shot that ends goes back to idle)
  const tm = a.timing(name);
  a.update(Math.max(0.001, tm.loop ? local : Math.min(local, tm.duration - 1)));
  const g = backdrop(m.w, m.h + 8, m.origin[1] + 1);
  a.draw(g, rootIn(m, facing)[0], m.origin[1]);
  drawText(g, name.toUpperCase(), 3, 3, PAL.bone[5]!);
  return { buf: g, anim: name };
}

const extras: Sheet[] = [
  ...MODELS.map((m): Sheet => ({
    id: `${m.id}_reel`,
    w: m.w,
    h: m.h + 8,
    label: `${m.id}: every animation in turn through the actor (t = 0: the first strike)`,
    scale: m.w > 200 ? 2 : 3,
    animated: true,
    render: (t) => reel(m, t).buf,
  })),
  {
    id: 'skeleton_soldier_variants',
    w: 110 * 4,
    h: 136,
    label: 'skeleton_soldier variants (seed % 3 or variant: helm, rags, veteran) + elite accent',
    scale: 3,
    animated: true,
    render: (t) =>
      row(
        [
          { cast: { id: 'skeleton_soldier', opts: { variant: 'helm' } }, label: 'helm' },
          { cast: { id: 'skeleton_soldier', opts: { variant: 'rags' } }, label: 'rags' },
          { cast: { id: 'skeleton_soldier', opts: { variant: 'veteran' } }, label: 'veteran' },
          { cast: { id: 'skeleton_soldier', opts: { variant: 'veteran', elite: true } }, label: 'elite' },
        ],
        110,
        128,
        122,
        t,
      ),
  },
  {
    id: 'crypt_acolyte_variants',
    w: 110 * 2,
    h: 136,
    label: 'crypt_acolyte variants: candle, censer',
    scale: 3,
    animated: true,
    render: (t) => row([{ cast: { id: 'crypt_acolyte', opts: { variant: 'candle' } }, label: 'candle' }, { cast: { id: 'crypt_acolyte', opts: { variant: 'censer' } }, label: 'censer' }], 110, 128, 122, t),
  },
  {
    id: 'bone_rat_swarm_health',
    w: 120 * 5,
    h: 80,
    label: 'bone_rat_swarm loses bodies, not limbs: setHealth 1, 0.7, 0.5, 0.3, 0.1 (7 -> 3 rats); right: the black variant',
    scale: 3,
    animated: true,
    render: (t) =>
      row(
        [1, 0.7, 0.5, 0.3, 0.1].map((hp, i) => ({ cast: { id: 'bone_rat_swarm' as const, hp, opts: i === 4 ? { variant: 'black' } : {} }, label: `hp ${Math.round(hp * 100)}` })),
        120,
        72,
        64,
        t,
      ),
  },
  {
    id: 'status_looks',
    w: 104 * 8,
    h: 136,
    label: 'state on the body (setStatuses / setCondition / setParts): burn, frostbite, blight, shocked, stun, bloodied, hurt arm, mangled arm',
    scale: 2,
    animated: true,
    render: (t) =>
      row(
        [
          { cast: { id: 'skeleton_soldier' }, label: 'burn', setup: (a) => a.setStatuses(['burn']) },
          { cast: { id: 'ghoul' }, label: 'frostbite', setup: (a) => a.setStatuses(['frostbite']) },
          { cast: { id: 'crypt_acolyte' }, label: 'blight', setup: (a) => a.setStatuses(['blight']) },
          { cast: { id: 'skeleton_archer' }, label: 'shocked', setup: (a) => a.setStatuses(['shocked']) },
          { cast: { id: 'skeleton_soldier', opts: { variant: 'veteran' } }, label: 'stun', setup: (a) => a.setStatuses(['stun']) },
          { cast: { id: 'crypt_acolyte', opts: { variant: 'censer' } }, label: 'bloodied', setup: (a) => a.setCondition({ bloodied: 0.9 }) },
          { cast: { id: 'ghoul' }, label: 'hurt arm', setup: (a) => a.setParts({ armR: 'hurt' }) },
          { cast: { id: 'ghoul' }, label: 'mangled arm', setup: (a) => a.setParts({ armR: 'mangled', legR: 'hurt' }) },
        ],
        104,
        128,
        122,
        t,
      ),
  },
  ...LINEUPS.map((l): Sheet => ({ id: l.id, w: ROOM_W, h: ROOM_H, label: l.label, scale: 2, animated: true, render: (t) => stage(l.cast, t, l.id.replace('lineup_', '')) })),
  {
    id: 'lineup',
    w: ROOM_W * 3,
    h: ROOM_H * 2,
    label: 'all eleven on the style-frame battle staging (640x360 each, floor line y 270, the hunter for scale)',
    scale: 1,
    render: (t) => {
      const g = new PixelBuffer(ROOM_W * 3, ROOM_H * 2);
      LINEUPS.forEach((l, i) => g.blit(stage(l.cast, t, l.id.replace('lineup_', '')), (i % 3) * ROOM_W, Math.floor(i / 3) * ROOM_H));
      return g;
    },
  },
];

export const sheets: Sheet[] = [...MODELS.flatMap(creatureSheets), ...extras];
