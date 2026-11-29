// Catalog of the Crimson Cathedral cast (/fp-catalog.html#cathedral_<id>): for every creature its idle at the four
// rank distances, every pose playing at rank 1, a frame strip per clip, the gore grid (each destroyable part and
// combinations) at rank 1, a combination at every rank, the gibs, and each boss form.

import { PixelBuffer } from '../../../pixel/buffer';
import { putBuffer } from '../../../pixel/canvas';
import { drawText } from '../../../pixel/font';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { PAL } from '../../../pixel/palette';
import type { FpSprite } from '../../types';
import { ACTOR_POSES, enemyIds, fpActorBox, fpActorClip, fpActorForms, renderFpActor, renderFpGibPart, type ActorPose, type BodyState, type EnemyId, type Rank } from './index';

const BG = PAL.stone[2]!;
const FLOOR = PAL.stone[1]!;
const TEXT = PAL.bone[4]!;

interface Cell {
  label: string;
  sprite: (tMs: number) => FpSprite;
}

/** A labelled grid of sprites standing on a floor line (cell size from the creature's design box at `rank`). */
function grid(id: string, group: string, who: EnemyId, rank: Rank, cells: Cell[], cols: number, o: { animated?: boolean; label?: string; scale?: number; lying?: boolean } = {}): GalleryEntry {
  const box = fpActorBox(who, rank, o.lying);
  const cw = box.w + 16;
  const above = box.above + 4;
  const below = box.below + 4;
  const ch = above + below + 12;
  const rows = Math.ceil(cells.length / cols);
  const w = cw * Math.min(cols, cells.length);
  const h = ch * rows;
  return {
    id,
    group,
    w,
    h,
    scale: o.scale ?? (w > 700 ? 1 : 2),
    animated: o.animated ?? false,
    ...(o.label ? { label: o.label } : {}),
    draw(ctx, tMs) {
      const out = new PixelBuffer(w, h).clear(BG);
      cells.forEach((c, i) => {
        const x0 = (i % cols) * cw;
        const y0 = Math.floor(i / cols) * ch;
        const floor = y0 + 10 + above;
        out.fillRect(x0, floor, cw, ch - 10 - above, FLOOR);
        const s = c.sprite(tMs);
        out.blit(s.buf, x0 + Math.round(cw / 2) - s.ox, floor - s.oy);
        drawText(out, c.label.toUpperCase(), x0 + 3, y0 + 2, TEXT);
      });
      putBuffer(ctx, out);
    },
  };
}

/** Gore grid: every destroyable part and some combinations. */
export const GORE_BODIES: readonly (readonly [string, BodyState])[] = [
  ['right arm severed', { parts: { armR: 'severed' }, bleed: true }],
  ['left arm severed', { parts: { armL: 'severed' }, bleed: true }],
  ['left arm mangled', { parts: { armL: 'mangled' } }],
  ['right leg severed', { parts: { legR: 'severed' }, bleed: true }],
  ['legs severed', { parts: { legR: 'severed', legL: 'severed' } }],
  ['left leg mangled', { parts: { legL: 'mangled' } }],
  ['decapitated', { parts: { head: 'severed' }, bleed: true }],
  ['right eye gouged', { eyes: { eyeR: 'lost' } }],
  ['left eye hurt', { eyes: { eyeL: 'injured' } }],
  ['jaw torn', { jaw: true }],
  ['disembowelled', { parts: { torso: 'mangled' } }],
  ['burning', { burn: 0.5 }],
  ['burned', { burn: 1 }],
  ['one arm + eye', { parts: { armL: 'severed' }, eyes: { eyeR: 'lost' }, bleed: true }],
  ['wreck', { parts: { armR: 'severed', legL: 'severed', torso: 'mangled' }, eyes: { eyeL: 'lost' }, jaw: true, bleed: true }],
  ['cut up (hp 20%)', { hpFrac: 0.2, bleed: true }],
  ['skull pulped', { pulped: true }],
];
const BEAST_BODIES: readonly (readonly [string, BodyState])[] = [
  ['right foreleg severed', { parts: { foreR: 'severed' }, bleed: true }],
  ['left foreleg severed', { parts: { foreL: 'severed' }, bleed: true }],
  ['left foreleg mangled', { parts: { foreL: 'mangled' } }],
  ['right hind leg severed', { parts: { hindR: 'severed' }, bleed: true }],
  ['hind legs severed', { parts: { hindR: 'severed', hindL: 'severed' } }],
  ['decapitated', { parts: { head: 'severed' }, bleed: true }],
  ['right eye gouged', { eyes: { eyeR: 'lost' } }],
  ['jaw torn', { jaw: true }],
  ['disembowelled', { parts: { torso: 'mangled' } }],
  ['burning', { burn: 0.5 }],
  ['burned', { burn: 1 }],
  ['three legs + eye', { parts: { foreL: 'severed' }, eyes: { eyeR: 'lost' }, bleed: true }],
];
const EXTRA_BODIES: Partial<Record<EnemyId, readonly (readonly [string, BodyState])[]>> = {
  bleeding_saint: [
    ['thorned embrace torn', { parts: { extraArmL: 'severed' }, bleed: true }],
    ['reliquary broken', { parts: { mass: 'mangled' } }],
  ],
  red_bride: [['train torn', { parts: { wingL: 'mangled' } }]],
};

const BEASTS: ReadonlySet<EnemyId> = new Set(['beast_hound', 'vicar_sanguis_beast']);

/** Plays a pose's clip in a loop (one-shots hold their last frame for 600 ms before restarting). */
function looping(id: EnemyId, pose: ActorPose, form: string, tMs: number): number {
  const c = fpActorClip(id, pose, form);
  if (c.loop) return tMs;
  const period = c.ms + 600;
  return tMs % period;
}

function entries(id: EnemyId): GalleryEntry[] {
  const group = `cathedral_${id}`;
  const out: GalleryEntry[] = [];
  const forms = id === 'vicar_sanguis' ? [''] : fpActorForms(id);
  const bodies = [...(BEASTS.has(id) ? BEAST_BODIES : GORE_BODIES), ...(EXTRA_BODIES[id] ?? [])];
  for (const form of forms) {
    const tag = form ? `_${form}` : '';
    const fl = form ? ` (${form})` : '';
    out.push(
      grid(`${id}${tag}_ranks`, group, id, 0, ([0, 1, 2, 3] as Rank[]).map((rank) => ({ label: `rank ${rank + 1}`, sprite: (t) => renderFpActor(id, { rank, pose: 'idle', tMs: t, form }) })), 4, {
        animated: true,
        label: `${id}${fl}: idle at the four rank distances (natively painted per rank)`,
      }),
    );
    out.push(
      grid(`${id}${tag}_poses`, group, id, 0, ACTOR_POSES.map((pose) => ({ label: pose, sprite: (t) => renderFpActor(id, { rank: 0, pose, tMs: looping(id, pose, form, t), form }) })), 4, {
        animated: true,
        label: `${id}${fl}: every pose at rank 1, looping`,
        lying: true,
      }),
    );
    for (const pose of ACTOR_POSES) {
      if (pose === 'idle' || pose === 'dead') continue;
      const c = fpActorClip(id, pose, form);
      const cells: Cell[] = [];
      for (let f = 0; f < c.n; f++) cells.push({ label: `${f}${c.impactMs !== undefined && f * 100 === c.impactMs ? ' hit' : ''}`, sprite: () => renderFpActor(id, { rank: 1, pose, tMs: f * 100, form }) });
      out.push(grid(`${id}${tag}_${pose}_strip`, group, id, 1, cells, Math.min(c.n, 7), { label: `${id}${fl}: ${pose} clip frames at rank 2 (10 fps)`, lying: pose === 'dying' }));
    }
    out.push(
      grid(`${id}${tag}_gore`, group, id, 0, bodies.map(([label, body]) => ({ label, sprite: (t) => renderFpActor(id, { rank: 0, pose: 'idle', tMs: t, body, form }) })), 5, {
        animated: true,
        label: `${id}${fl}: what the sim can destroy, alone and combined (rank 1)`,
      }),
    );
  }
  const combo = bodies.find(([label]) => label.includes('+'))![1];
  out.push(
    grid(`${id}_gore_ranks`, group, id, 0, ([0, 1, 2, 3] as Rank[]).map((rank) => ({ label: `rank ${rank + 1}`, sprite: (t) => renderFpActor(id, { rank, pose: 'idle', tMs: t, body: combo }) })), 4, {
      animated: true,
      label: `${id}: a combination of wounds at every rank`,
    }),
  );
  out.push(
    grid(`${id}_dead_ranks`, group, id, 0, ([0, 1, 2, 3] as Rank[]).map((rank) => ({ label: `rank ${rank + 1}`, sprite: () => renderFpActor(id, { rank, pose: 'dead', tMs: 0 }) })), 2, {
      label: `${id}: the corpse at every rank`,
      lying: true,
    }),
  );
  const gibs: Cell[] = [];
  for (const part of ['head', 'arm', 'leg'] as const) for (let r = 0; r < 8; r += 2) gibs.push({ label: `${part} ${r * 45}`, sprite: () => renderFpGibPart(id, part, 1, r) });
  out.push(grid(`${id}_gibs`, group, id, 1, gibs, 4, { label: `${id}: severed parts for the fx layer (rank 2, 45° steps)` }));
  if (id === 'vicar_sanguis') {
    out.push(
      grid(`${id}_transform`, group, 'vicar_sanguis_beast', 0, ['', 'beast'].map((form) => ({ label: form || 'human', sprite: (t) => renderFpActor(id, { rank: 0, pose: 'idle', tMs: t, form }) })), 2, {
        animated: true,
        label: 'vicar_sanguis: human form and his beast form (phase 2, size 2)',
      }),
    );
  }
  return out;
}

export const fpCatalogEntries: GalleryEntry[] = enemyIds.flatMap(entries);
