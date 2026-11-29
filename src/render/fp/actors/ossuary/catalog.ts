// Catalog entries for the Ossuary first-person enemy billboards (/fp-catalog.html):
//   enemies        per enemy and pose, the 4 natively generated rank sizes on a floor line (clips loop with a hold),
//                  and the line-up at light 0 (emissive eyes carry the fight in the dark)
//   ossuary-clips  every clip of every enemy as a frame strip at rank 2 (anticipation → strike → recovery …)
//   ossuary-gore   per enemy, every body part the sim can destroy and combinations, at rank 1 and rank 3, plus
//                  the gibs in 8 native rotations

import { PixelBuffer } from '../../../pixel/buffer';
import { putBuffer } from '../../../pixel/canvas';
import { drawText } from '../../../pixel/font';
import { PAL, shiftColor } from '../../../pixel/palette';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import type { FpSprite } from '../../types';
import {
  FP_ACTOR_POSES,
  FP_RANKS,
  fpActorClip,
  fpGibParts,
  ossuaryGibBox as gibHalf,
  OSSUARY_ENEMY_IDS,
  ossuaryEnemyBox,
  ossuaryEnemyDistance,
  renderFpActor,
  renderFpGib,
  type FpActorPose,
  type FpBodyState,
  type FpRank,
  type OssuaryEnemyId,
} from './index';
import { FP_FOCAL } from '../../types';

const GAP = 10;
const LABEL = 9;

const ppu = (id: OssuaryEnemyId, rank: FpRank): number => FP_FOCAL / ossuaryEnemyDistance(id, rank);

/** Extents (px) of an enemy's box at a rank: left, right, up, down of the origin. */
function boxExt(id: OssuaryEnemyId, rank: FpRank): { l: number; r: number; u: number; d: number } {
  const s = ppu(id, rank) / 100;
  const [x0, y0, x1, y1] = ossuaryEnemyBox(id);
  return { l: Math.ceil(-x0 * s) + 2, r: Math.ceil(x1 * s) + 2, u: Math.ceil(-y0 * s) + 2, d: Math.ceil(y1 * s) + 2 };
}

/** Max extents (px) of a set of sprites around their origin. */
function extents(sps: readonly FpSprite[]): { l: number; r: number; u: number; d: number } {
  let l = 0;
  let r = 0;
  let u = 0;
  let d = 0;
  for (const s of sps) {
    l = Math.max(l, s.ox);
    r = Math.max(r, s.buf.w - s.ox);
    u = Math.max(u, s.oy);
    d = Math.max(d, s.buf.h - s.oy);
  }
  return { l, r, u, d };
}

function stage(w: number, h: number, floor: number, dark = false): PixelBuffer {
  const g = new PixelBuffer(w, h).clear(dark ? PAL.stone[1]! : PAL.stone[2]!);
  g.fillRect(0, floor, w, h - floor, dark ? PAL.stone[0]! : PAL.stone[1]!);
  g.hline(0, w - 1, floor, dark ? PAL.stone[2]! : PAL.stone[3]!);
  return g;
}

const POSE_NOTE: Record<FpActorPose, string> = {
  idle: 'idle loop',
  attack: 'attack: anticipation held → smear → impact → follow-through → recovery',
  cast: 'cast / special (caster spell, shield shove, howl, aimed shot…) with its release frame',
  hit: 'hit: 1–2 frame flash + recoil',
  block: 'block / guard, jolted by the blow',
  dodge: 'dodge aside',
  dying: 'dying: impact → sag → fall → bounce → hold',
  dead: 'dead on the floor',
};

/** Every frame of a clip at a rank (sizes the canvas so nothing clips). */
function clipFrames(id: OssuaryEnemyId, rank: FpRank, pose: FpActorPose, body?: FpBodyState, form?: string): FpSprite[] {
  const c = fpActorClip(id, pose);
  const out: FpSprite[] = [];
  for (let f = 0; f < c.frames; f++) out.push(renderFpActor(id, { rank, pose, tMs: f * 100, body, form }));
  return out;
}

/** Clip time for a looping catalog display: one-shot clips hold their last frame 600 ms, then replay. */
function clipT(id: OssuaryEnemyId, pose: FpActorPose, tMs: number): number {
  const c = fpActorClip(id, pose);
  if (c.loop) return tMs;
  return tMs % (c.ms + 600);
}

function lineupEntry(id: OssuaryEnemyId, pose: FpActorPose, form?: string): GalleryEntry {
  const per = FP_RANKS.map((rank) => boxExt(id, rank));
  const xs: number[] = [];
  let x = GAP;
  for (const e of per) {
    xs.push(x + e.l);
    x += e.l + e.r + GAP;
  }
  const up = Math.max(...per.map((e) => e.u));
  const down = Math.max(...per.map((e) => e.d));
  const floor = up + 4;
  const w = Math.ceil(x);
  const h = floor + down + LABEL + 2;
  return {
    id: `${id}${form ? `_${form}` : ''}_${pose}`,
    group: 'enemies',
    w,
    h,
    scale: 2,
    animated: pose !== 'dead',
    label: `${id}${form ? ` (${form})` : ''} · ${POSE_NOTE[pose]} · ranks 1–4 generated natively (${FP_RANKS.map((r) => Math.round(ppu(id, r))).join(' / ')} px per unit)`,
    draw: (ctx, tMs) => {
      const g = stage(w, h, floor);
      const t = clipT(id, pose, tMs);
      FP_RANKS.forEach((rank, i) => {
        const sp = renderFpActor(id, { rank, pose, tMs: t, form });
        g.blit(sp.buf, xs[i]! - sp.ox, floor - sp.oy);
        drawText(g, `R${rank + 1}`, xs[i]! - 4, h - LABEL + 2, PAL.stone[6]!);
      });
      putBuffer(ctx, g);
    },
  };
}

function pitchBlackEntry(id: OssuaryEnemyId): GalleryEntry {
  const base = lineupEntry(id, 'idle');
  const per = FP_RANKS.map((rank) => boxExt(id, rank));
  const xs: number[] = [];
  let x = GAP;
  for (const e of per) {
    xs.push(x + e.l);
    x += e.l + e.r + GAP;
  }
  const floor = Math.max(...per.map((e) => e.u)) + 4;
  return {
    ...base,
    id: `${id}_pitch_black`,
    label: `${id} at light 0: albedo two steps down (the actor light floor), emissive eyes / lights unlit (FpSprite.emissive)`,
    draw: (ctx, tMs) => {
      const g = stage(base.w, base.h, floor, true);
      FP_RANKS.forEach((rank, i) => {
        const sp = renderFpActor(id, { rank, pose: 'idle', tMs });
        const em = sp.emissive;
        const bx = xs[i]! - sp.ox;
        const by = floor - sp.oy;
        g.blit(sp.buf, bx, by, { map: (c, px, py) => (em && em[(py - by) * sp.buf.w + (px - bx)] ? c : shiftColor(c, -2)) });
        drawText(g, `R${rank + 1}`, xs[i]! - 4, base.h - LABEL + 2, PAL.stone[4]!);
      });
      putBuffer(ctx, g);
    },
  };
}

/** A grid of sprites with captions (static; rendered on first draw, sized from the enemy's box). */
function gridEntry(id: string, group: string, label: string, ex: { l: number; r: number; u: number; d: number }, make: () => { sp: FpSprite; cap: string }[], n: number, cols: number, scale = 2): GalleryEntry {
  const cw = ex.l + ex.r + GAP;
  const ch = ex.u + ex.d + LABEL + 6;
  const rows = Math.ceil(n / cols);
  const w = cols * cw + GAP;
  const h = rows * ch + 4;
  return {
    id,
    group,
    w,
    h,
    scale,
    label,
    draw: (ctx) => {
      const g = new PixelBuffer(w, h).clear(PAL.stone[2]!);
      make().forEach((c, i) => {
        const cx = GAP + (i % cols) * cw + ex.l;
        const cy = 4 + Math.floor(i / cols) * ch;
        const floor = cy + ex.u;
        g.fillRect(cx - ex.l, floor, cw - GAP, ex.d, PAL.stone[1]!);
        g.blit(c.sp.buf, cx - c.sp.ox, floor - c.sp.oy);
        drawText(g, c.cap.toUpperCase(), cx - ex.l, floor + ex.d + 1, PAL.stone[6]!);
      });
      putBuffer(ctx, g);
    },
  };
}

/** Every clip as a frame strip at rank 2. */
function clipsEntry(id: OssuaryEnemyId, poses: readonly FpActorPose[], form?: string): GalleryEntry {
  const rank: FpRank = 1;
  const ex = boxExt(id, rank);
  const cw = ex.l + ex.r + 2;
  const ch = ex.u + ex.d + LABEL + 4;
  const maxN = Math.max(...poses.map((pose) => fpActorClip(id, pose).frames));
  const w = maxN * cw + GAP * 2;
  const h = poses.length * ch + 4;
  return {
    id: `${id}${form ? `_${form}` : ''}_clips`,
    group: 'ossuary-clips',
    w,
    h,
    scale: 2,
    label: `${id}${form ? ` (${form})` : ''} · every clip frame by frame at rank 2, 10 fps (impact / release frames marked ▲)`,
    draw: (ctx) => {
      const g = new PixelBuffer(w, h).clear(PAL.stone[2]!);
      const rows = poses.map((pose) => ({ pose, frames: clipFrames(id, rank, pose, undefined, form) }));
      rows.forEach((row, ri) => {
        const c = fpActorClip(id, row.pose);
        const y0 = 4 + ri * ch;
        const floor = y0 + ex.u;
        g.fillRect(0, floor, w, ex.d, PAL.stone[1]!);
        row.frames.forEach((sp, i) => {
          const cx = GAP + i * cw + ex.l;
          g.blit(sp.buf, cx - sp.ox, floor - sp.oy);
          const mark = (c.impactMs !== undefined && i === c.impactMs / 100) || (c.releaseMs !== undefined && i === c.releaseMs / 100);
          if (mark) g.fillRect(cx - 2, floor + ex.d - 3, 5, 2, PAL.gold[6]!);
        });
        drawText(g, `${row.pose.toUpperCase()} ${c.ms}MS`, GAP, floor + ex.d + 1, PAL.stone[6]!);
      });
      putBuffer(ctx, g);
    },
  };
}

/** Body states that show every destroyable part and some combinations. */
export const GORE_CASES: Record<'humanoid' | 'swarm' | 'warden' | 'mother' | 'choir', { cap: string; body: FpBodyState; pose?: FpActorPose }[]> = {
  humanoid: [
    { cap: 'intact', body: {} },
    { cap: 'arm L severed', body: { parts: { armL: 'severed' }, bleed: true } },
    { cap: 'arm R severed', body: { parts: { armR: 'severed' }, bleed: true } },
    { cap: 'arm R mangled', body: { parts: { armR: 'mangled' } } },
    { cap: 'leg L lost: kneels', body: { parts: { legL: 'severed' } } },
    { cap: 'legs lost: crawls', body: { parts: { legL: 'severed', legR: 'severed' } } },
    { cap: 'leg R mangled: limps', body: { parts: { legR: 'mangled' } } },
    { cap: 'decapitated', body: { parts: { head: 'severed' }, bleed: true } },
    { cap: 'head mangled', body: { parts: { head: 'mangled' } } },
    { cap: 'eye R gouged', body: { eyes: { eyeR: 'lost' } } },
    { cap: 'eye L injured', body: { eyes: { eyeL: 'injured' } } },
    { cap: 'jaw torn', body: { jaw: true } },
    { cap: 'torso mangled', body: { parts: { torso: 'mangled' } } },
    { cap: 'burned', body: { burn: 0.7 } },
    { cap: 'one arm + eye', body: { parts: { armL: 'severed' }, eyes: { eyeR: 'lost' }, bleed: true } },
    { cap: 'no arms, kneeling', body: { parts: { armL: 'severed', armR: 'severed', legR: 'severed' }, bleed: true } },
    { cap: 'jaw + gut + leg', body: { parts: { torso: 'mangled', legR: 'mangled' }, jaw: true, eyes: { eyeL: 'lost' } } },
    { cap: 'burned crawler', body: { parts: { legL: 'severed', legR: 'severed', armR: 'mangled' }, burn: 0.5 } },
    { cap: 'dead, mangled', body: { parts: { armL: 'severed', torso: 'mangled' } }, pose: 'dead' },
    { cap: 'attack one-armed', body: { parts: { armL: 'severed' }, eyes: { eyeR: 'lost' } }, pose: 'attack' },
  ],
  swarm: [
    { cap: 'intact', body: {} },
    { cap: 'mass mangled', body: { parts: { mass: 'mangled' } } },
    { cap: 'burned', body: { burn: 0.7 } },
    { cap: 'mangled + burned', body: { parts: { mass: 'mangled' }, burn: 0.6 } },
    { cap: 'dead', body: {}, pose: 'dead' },
    { cap: 'dead, burned', body: { burn: 0.8 }, pose: 'dead' },
  ],
  warden: [],
  mother: [
    { cap: 'intact', body: {} },
    { cap: 'forepaw L severed', body: { parts: { foreL: 'severed' }, bleed: true } },
    { cap: 'forepaw R mangled', body: { parts: { foreR: 'mangled' } } },
    { cap: 'tail severed', body: { parts: { tail: 'severed' }, bleed: true } },
    { cap: 'brood sac torn', body: { parts: { mass: 'mangled' } } },
    { cap: 'flank torn', body: { parts: { torso: 'mangled' } } },
    { cap: 'head split', body: { parts: { head: 'mangled' } } },
    { cap: 'decapitated', body: { parts: { head: 'severed' }, bleed: true } },
    { cap: 'jaw torn', body: { jaw: true } },
    { cap: 'eye L gouged', body: { eyes: { eyeL: 'lost' } } },
    { cap: 'burned', body: { burn: 0.7 } },
    { cap: 'paw + tail + sac', body: { parts: { foreL: 'severed', tail: 'severed', mass: 'mangled' }, bleed: true } },
  ],
  choir: [
    { cap: 'intact', body: {} },
    { cap: 'soprano mouths broken', body: { parts: { head: 'mangled' } } },
    { cap: 'bass mouths broken', body: { parts: { extraHead: 'mangled' } } },
    { cap: 'great maw broken', body: { parts: { maw: 'mangled' } } },
    { cap: 'tongue severed', body: { parts: { tentacle: 'severed' }, bleed: true } },
    { cap: 'wall cracked', body: { parts: { mass: 'mangled' } } },
    { cap: 'conductor caved', body: { parts: { core: 'mangled' } } },
    { cap: 'burned', body: { burn: 0.7 } },
    { cap: 'everything broken', body: { parts: { head: 'mangled', extraHead: 'mangled', maw: 'mangled', tentacle: 'severed', mass: 'mangled', core: 'mangled' } } },
    { cap: 'dead', body: {}, pose: 'dead' },
  ],
};

function goreEntry(id: OssuaryEnemyId, kind: keyof typeof GORE_CASES, rank: FpRank, cols: number, form?: string): GalleryEntry {
  const cases = GORE_CASES[kind];
  const make = () => cases.map((c) => ({ sp: renderFpActor(id, { rank, pose: c.pose ?? 'idle', tMs: c.pose === 'attack' ? 600 : 300, body: c.body, form }), cap: c.cap }));
  return gridEntry(`${id}${form ? `_${form}` : ''}_gore_r${rank + 1}`, 'ossuary-gore', `${id}${form ? ` (${form})` : ''} · every destroyable part and combinations at rank ${rank + 1} (FpBodyState from fpBodyFromCombatant)`, boxExt(id, rank), make, cases.length, cols, rank === 0 ? 2 : 3);
}

function gibEntry(id: OssuaryEnemyId): GalleryEntry {
  const parts = fpGibParts(id);
  const make = () => {
    const cells: { sp: FpSprite; cap: string }[] = [];
    for (const part of parts) for (let r = 0; r < 8; r++) cells.push({ sp: renderFpGib(id, part, 0, r), cap: r === 0 ? part : '' });
    return cells;
  };
  const half = Math.ceil(gibHalf(id) * (ppu(id, 0) / 100)) + 3;
  return gridEntry(`${id}_gibs`, 'ossuary-gore', `${id} gibs (${parts.join(', ')}) in 8 native 45° rotations at rank 1 — renderFpGib(id, part, rank, rot)`, { l: half, r: half, u: half, d: half }, make, parts.length * 8, 8, 2);
}

interface Spec {
  id: OssuaryEnemyId;
  gore: keyof typeof GORE_CASES;
  forms?: string[];
}

const SPECS: Spec[] = [
  { id: 'skeleton_soldier', gore: 'humanoid' },
  { id: 'skeleton_archer', gore: 'humanoid' },
  { id: 'ghoul', gore: 'humanoid' },
  { id: 'bone_rat_swarm', gore: 'swarm' },
  { id: 'crypt_acolyte', gore: 'humanoid' },
  { id: 'grave_knight', gore: 'humanoid' },
  { id: 'bone_warden', gore: 'humanoid', forms: ['unbound'] },
  { id: 'rat_mother', gore: 'mother', forms: ['ravenous'] },
  { id: 'choir_of_teeth', gore: 'choir', forms: ['chorus', 'crescendo'] },
];

const CLIP_POSES: readonly FpActorPose[] = ['attack', 'cast', 'block', 'dodge', 'hit', 'dying'];

export const fpCatalogEntries: GalleryEntry[] = SPECS.filter((s) => (OSSUARY_ENEMY_IDS as readonly string[]).includes(s.id)).flatMap((s) => [
  ...FP_ACTOR_POSES.map((pose) => lineupEntry(s.id, pose)),
  ...(s.forms ?? []).flatMap((form) => [lineupEntry(s.id, 'idle', form), lineupEntry(s.id, 'attack', form)]),
  pitchBlackEntry(s.id),
  clipsEntry(s.id, CLIP_POSES),
  ...(s.forms ?? []).map((form) => clipsEntry(s.id, CLIP_POSES, form)),
  ...(GORE_CASES[s.gore].length ? [goreEntry(s.id, s.gore, 0, 5), goreEntry(s.id, s.gore, 2, 10)] : []),
  gibEntry(s.id),
]);
