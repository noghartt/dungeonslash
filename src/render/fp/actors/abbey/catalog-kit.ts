// Catalog sheets for the abbey / extra billboards (/fp-catalog.html): line-ups of the 4 natively generated rank
// sizes, every pose clip (animated at rank 1 with its frame strip at rank 3 below), a body-state (gore) matrix,
// dying → dead, gibs in 8 native rotations, and the pitch-black read (albedo two steps down, emissive unlit).
// t = 0 is the most representative frame: one-shot clips are offset so t = 0 shows the strike / the gore.

import { PixelBuffer } from '../../../pixel/buffer';
import { putBuffer } from '../../../pixel/canvas';
import { drawText } from '../../../pixel/font';
import { PAL, shiftColor } from '../../../pixel/palette';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { RANK_PX_PER_UNIT, type FpSprite } from '../../types';
import { FP_ACTOR_POSES, type FpActorClip, type FpActorOptions, type FpActorPose, type FpBodyState, type FpRank } from '../look';

export interface CatalogSubject {
  id: string;
  group: string;
  render(o: FpActorOptions): FpSprite;
  clip(pose: FpActorPose): FpActorClip;
  gib(part: string, rank: FpRank, rot: number): FpSprite;
  /** gib parts to show */
  gibs: readonly string[];
  /** body states for the gore matrix: label → state */
  gore: readonly (readonly [string, FpBodyState])[];
  /** poses this creature uses (default all) */
  poses?: readonly FpActorPose[];
  /** a note for the labels */
  note?: string;
  form?: string;
  /** pose (and its clip time) the gore matrix is drawn in (default idle, animated) */
  gorePose?: FpActorPose;
  goreT?: number;
}

const RANKS: readonly FpRank[] = [0, 1, 2, 3];
const BG = PAL.night[1]!;
const FLOOR = PAL.night[0]!;
const LINE = PAL.night[3]!;
const TEXT = PAL.stone[7]!;

function stageBuf(w: number, h: number, floor: number): PixelBuffer {
  const g = new PixelBuffer(w, h).clear(BG);
  g.fillRect(0, floor, w, h - floor, FLOOR);
  g.hline(0, w - 1, floor, LINE);
  return g;
}

/** Up / down / left / right extents (px) of a set of sprites around their origins. */
function extents(sprites: FpSprite[]): { up: number; down: number; left: number; right: number } {
  return {
    up: Math.max(...sprites.map((s) => s.oy)),
    down: Math.max(...sprites.map((s) => s.buf.h - s.oy)),
    left: Math.max(...sprites.map((s) => s.ox)),
    right: Math.max(...sprites.map((s) => s.buf.w - s.ox)),
  };
}

/** Time within a one-shot clip, looping with a hold, offset so that t = 0 lands on `at`. */
function clipTime(c: FpActorClip, tMs: number, at: number): number {
  if (c.loop) return tMs;
  const period = c.ms + 500;
  const t = (((tMs + at) % period) + period) % period;
  return Math.min(t, Math.max(0, c.ms - 1));
}

/** Where t = 0 lands for each pose (the strike, the release, the recoil, the fall). */
function poseAt(pose: FpActorPose, c: FpActorClip): number {
  if (pose === 'attack') return c.impactMs ?? 500;
  if (pose === 'cast') return c.releaseMs ?? c.impactMs ?? 700;
  if (pose === 'dying') return Math.max(0, c.ms - 200);
  if (pose === 'dodge') return 200;
  return 0;
}

/** Line-up of the 4 rank sizes in a pose and body state. */
export function lineupEntry(s: CatalogSubject, suffix: string, pose: FpActorPose, body: FpBodyState | undefined, label: string): GalleryEntry {
  const sample = RANKS.map((rank) => s.render({ rank, pose, tMs: 0, body, form: s.form }));
  const e = extents(sample);
  const gap = 10;
  const widths = RANKS.map((r) => Math.ceil((e.left + e.right) * (RANK_PX_PER_UNIT[r] / RANK_PX_PER_UNIT[0])) + gap);
  const w = widths.reduce((a, b) => a + b, gap) + 8;
  const floor = e.up + 8;
  const h = floor + e.down + 12;
  const clip = s.clip(pose);
  return {
    id: `${s.id}_lineup_${suffix}`,
    group: s.group,
    w,
    h,
    scale: 2,
    animated: pose !== 'dead',
    label: `${s.id} · ${label} · ranks 1–4 generated natively at ${RANK_PX_PER_UNIT.map((p) => Math.round(p)).join(' / ')} px per unit${s.note ? ` · ${s.note}` : ''}`,
    draw: (ctx, tMs) => {
      const g = stageBuf(w, h, floor);
      let x = gap;
      RANKS.forEach((rank, i) => {
        const sc = RANK_PX_PER_UNIT[rank] / RANK_PX_PER_UNIT[0];
        const ox = x + Math.round(e.left * sc);
        const sp = s.render({ rank, pose, tMs: clipTime(clip, tMs, poseAt(pose, clip)), body, form: s.form });
        g.blit(sp.buf, ox - sp.ox, floor - sp.oy);
        drawText(g, `R${rank + 1}`, ox - 4, h - 8, TEXT);
        x += widths[i]!;
      });
      putBuffer(ctx, g);
    },
  };
}

/** One pose: the clip playing at rank 1, its stepped frames at rank 3 underneath. */
export function poseEntry(s: CatalogSubject, pose: FpActorPose, body?: FpBodyState, suffix = ''): GalleryEntry {
  const clip = s.clip(pose);
  const frames = Math.max(1, clip.frames ?? 1);
  const big = s.render({ rank: 0, pose, tMs: 0, body, form: s.form });
  const strip = Array.from({ length: frames }, (_, i) => s.render({ rank: 2, pose, tMs: i * 100, body, form: s.form }));
  const eb = extents([big]);
  const es = extents(strip);
  const cellW = es.left + es.right + 4;
  const bigW = Math.round((eb.left + eb.right) * 1.6) + 16;
  const w = Math.max(bigW, cellW * frames + 8);
  const floorA = Math.round(eb.up * 1.25) + 8;
  const floorB = floorA + eb.down + es.up + 18;
  const h = floorB + es.down + 12;
  const timing = clip.impactMs !== undefined ? ` · impact ${clip.impactMs} ms` : '';
  return {
    id: `${s.id}_${pose}${suffix}`,
    group: s.group,
    w,
    h,
    scale: 2,
    animated: pose !== 'dead',
    label: `${s.id} · ${pose}${suffix ? ` (${suffix.replace(/^_/, '').replace(/_/g, ' ')})` : ''} · ${clip.ms} ms${timing}, ${frames} frames at 10 fps (anticipation → strike → recover) · rank 1 playing, rank 3 frame strip`,
    draw: (ctx, tMs) => {
      const g = stageBuf(w, h, floorA);
      g.fillRect(0, floorB - es.up - 6, w, es.up + 6, BG);
      g.fillRect(0, floorB, w, h - floorB, FLOOR);
      g.hline(0, w - 1, floorB, LINE);
      const sp = s.render({ rank: 0, pose, tMs: clipTime(clip, tMs, poseAt(pose, clip)), body, form: s.form });
      const cx = Math.round(w / 2);
      g.blit(sp.buf, cx - sp.ox, floorA - sp.oy);
      for (let i = 0; i < frames; i++) {
        const fs = strip[i]!;
        const ox = 4 + i * cellW + es.left;
        g.blit(fs.buf, ox - fs.ox, floorB - fs.oy);
        drawText(g, String(i), ox - 2, h - 8, clip.impactMs !== undefined && i === Math.floor(clip.impactMs / 100) ? PAL.blood[6]! : TEXT);
      }
      putBuffer(ctx, g);
    },
  };
}

/** The body-state matrix at a rank: every part the sim can destroy, and combinations. */
export function goreEntry(s: CatalogSubject, rank: FpRank): GalleryEntry {
  const pose = s.gorePose ?? 'idle';
  const t0 = s.goreT ?? 0;
  const cells = s.gore.map(([, body]) => s.render({ rank, pose, tMs: t0, body, form: s.form }));
  const e = extents(cells);
  const cw = e.left + e.right + 6;
  const cols = rank === 0 ? 4 : 6;
  const rows = Math.ceil(cells.length / cols);
  const rowH = e.up + e.down + 16;
  const w = cols * cw + 8;
  const h = rows * rowH + 4;
  return {
    id: `${s.id}_gore_rank${rank + 1}`,
    group: s.group,
    w,
    h,
    scale: rank === 0 ? 1 : 2,
    animated: true,
    label: `${s.id} · body states at rank ${rank + 1} (sim part conditions → sprite: ${s.gore.map(([l]) => l).join(', ')}) · bleeding stumps spurt in 3 pulses`,
    draw: (ctx, tMs) => {
      const g = new PixelBuffer(w, h).clear(BG);
      s.gore.forEach(([label, body], i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const floor = row * rowH + e.up + 4;
        g.fillRect(col * cw + 4, floor, cw - 2, e.down + 2, FLOOR);
        g.hline(col * cw + 4, col * cw + cw + 1, floor, LINE);
        const sp = s.render({ rank, pose, tMs: pose === 'idle' ? tMs : t0 + (Math.floor(tMs / 100) % 2) * 100, body, form: s.form });
        const ox = col * cw + 4 + e.left;
        g.blit(sp.buf, ox - sp.ox, floor - sp.oy);
        drawText(g, label.toUpperCase().slice(0, Math.floor(cw / 4)), col * cw + 5, floor + e.down + 4, TEXT);
      });
      putBuffer(ctx, g);
    },
  };
}

/** Gibs: each part in 8 native 45° rotations at rank 1, then ranks 2–4 at rot 0. */
export function gibEntry(s: CatalogSubject): GalleryEntry {
  const size = (part: string) => Math.max(...Array.from({ length: 8 }, (_, r) => {
    const g = s.gib(part, 0, r);
    return Math.max(g.buf.w, g.buf.h);
  }));
  const cells = s.gibs.map(size);
  const cell = Math.max(...cells) + 4;
  const w = 8 * cell + 3 * cell + 12;
  const h = s.gibs.length * cell + 8;
  return {
    id: `${s.id}_gibs`,
    group: s.group,
    w,
    h,
    scale: 2,
    label: `${s.id} gibs (${s.gibs.join(', ')}): 8 native 45° rotations at rank 1, then ranks 2–4 — renderFpGib(id, part, rank, rot)`,
    draw: (ctx) => {
      const g = new PixelBuffer(w, h).clear(BG);
      s.gibs.forEach((part, j) => {
        for (let r = 0; r < 8; r++) {
          const sp = s.gib(part, 0, r);
          g.blit(sp.buf, 4 + r * cell + Math.round(cell / 2) - sp.ox, 4 + j * cell + Math.round(cell / 2) - sp.oy);
        }
        for (let k = 1; k <= 3; k++) {
          const sp = s.gib(part, k as FpRank, 0);
          g.blit(sp.buf, 8 + 8 * cell + (k - 1) * cell + Math.round(cell / 2) - sp.ox, 4 + j * cell + Math.round(cell / 2) - sp.oy);
        }
      });
      putBuffer(ctx, g);
    },
  };
}

/** The line-up at light 0: albedo two steps down (the actor light floor), emissive pixels unlit. */
export function pitchBlackEntry(s: CatalogSubject): GalleryEntry {
  const base = lineupEntry(s, 'pitch_black', 'idle', undefined, '');
  const sample = RANKS.map((rank) => s.render({ rank, pose: 'idle', tMs: 0, form: s.form }));
  const e = extents(sample);
  const floor = e.up + 8;
  return {
    ...base,
    label: `${s.id} at light 0: albedo two steps down, emissive pixels (FpSprite.emissive) unlit — the eyes / glows carry it in the dark`,
    draw: (ctx, tMs) => {
      const g = new PixelBuffer(base.w, base.h).clear(PAL.night[0]!);
      g.fillRect(0, floor, base.w, base.h - floor, PAL.stone[0]!);
      let x = 10;
      RANKS.forEach((rank) => {
        const sc = RANK_PX_PER_UNIT[rank] / RANK_PX_PER_UNIT[0];
        const ox = x + Math.round(e.left * sc);
        const sp = s.render({ rank, pose: 'idle', tMs, form: s.form });
        const em = sp.emissive;
        const bx = ox - sp.ox;
        const by = floor - sp.oy;
        g.blit(sp.buf, bx, by, { map: (c, px, py) => (em && em[(py - by) * sp.buf.w + (px - bx)] ? c : shiftColor(c, -2)) });
        x += Math.ceil((e.left + e.right) * sc) + 10;
      });
      putBuffer(ctx, g);
    },
  };
}

/** Every entry for a creature. */
export function creatureEntries(s: CatalogSubject): GalleryEntry[] {
  const poses = s.poses ?? FP_ACTOR_POSES;
  const combo = s.gore.find(([l]) => l.includes('+'));
  return [
    lineupEntry(s, 'idle', 'idle', undefined, 'idle loop, 10 fps'),
    ...poses.map((pose) => poseEntry(s, pose)),
    goreEntry(s, 0),
    goreEntry(s, 1),
    ...(combo ? [poseEntry(s, 'attack', combo[1], '_' + combo[0].replace(/[^a-z0-9]+/gi, '_').toLowerCase())] : []),
    lineupEntry(s, 'dead', 'dead', undefined, 'dead (lies on the floor in its pool)'),
    gibEntry(s),
    pitchBlackEntry(s),
  ];
}

/** Standard humanoid gore matrix (labels are what the sim sends). */
export const HUMANOID_GORE: readonly (readonly [string, FpBodyState])[] = [
  ['arm R severed', { parts: { armR: 'severed' }, bleed: true }],
  ['arm L severed', { parts: { armL: 'severed' }, bleed: true }],
  ['arm L mangled', { parts: { armL: 'mangled' }, hpFrac: 0.6 }],
  ['leg R lost: kneel', { parts: { legR: 'severed' }, bleed: true }],
  ['legs lost: crawl', { parts: { legL: 'severed', legR: 'severed' }, bleed: true }],
  ['leg L mangled: limp', { parts: { legL: 'mangled' } }],
  ['decapitated', { parts: { head: 'severed' }, bleed: true }],
  ['skull pulped', { parts: { head: 'severed' }, pulped: true, bleed: true }],
  ['eye L gouged', { eyes: { eyeL: 'lost' }, bleed: true }],
  ['eye R injured', { eyes: { eyeR: 'injured' } }],
  ['jaw torn', { jaw: true, bleed: true }],
  ['disembowelled', { parts: { torso: 'mangled' }, bleed: true, hpFrac: 0.2 }],
  ['burned', { burn: 0.45, hpFrac: 0.6 }],
  ['charred', { burn: 1, hpFrac: 0.3 }],
  ['slashed hp 40%', { hpFrac: 0.4 }],
  ['one arm + eye gouged', { parts: { armR: 'severed' }, eyes: { eyeL: 'lost' }, bleed: true, hpFrac: 0.45 }],
  ['no arms: lunge', { parts: { armR: 'severed', armL: 'severed' }, bleed: true }],
  ['kneel + one arm + jaw', { parts: { legL: 'severed', armL: 'severed' }, jaw: true, bleed: true, hpFrac: 0.3 }],
];
