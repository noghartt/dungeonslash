// Gallery group `actors`: the ActorSprite contract in motion (reference hero + the placeholder skeleton), with
// attach points marked, on the style frame's floor line. Monster/hero areas add their own groups.

import type { GalleryEntry } from '../pixel/gallery-types';
import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import { drawText } from '../pixel/font';
import { PAL } from '../pixel/palette';
import { createEnemyActor } from './index';
import { referenceHeroActor } from './reference';
import type { ActorAnim, ActorSprite, AttachPoint } from './types';

const SEQ: [ActorAnim, number][] = [
  ['idle', 1200],
  ['advance', 600],
  ['swing_heavy', 1000],
  ['swing_light', 800],
  ['hit', 500],
  ['stagger', 900],
  ['dodge', 600],
  ['walk', 800],
  ['death', 900],
  ['dead', 700],
];
const TOTAL = SEQ.reduce((n, [, d]) => n + d, 0);

/** Put an actor into the state it has at time t of the demo sequence. */
function pose(actor: ActorSprite, t: number): ActorAnim {
  let local = ((t % TOTAL) + TOTAL) % TOTAL;
  for (const [anim, d] of SEQ) {
    if (local < d) {
      actor.play(anim);
      actor.update(Math.min(local, actor.timing(anim).duration - 1));
      return anim;
    }
    local -= d;
  }
  return 'idle';
}

const MARKS: [AttachPoint, number][] = [
  ['head', PAL.teal[7]!],
  ['chest', PAL.gold[6]!],
  ['weaponTip', PAL.blood[7]!],
  ['offhand', PAL.violet[6]!],
];

function stage(t: number): PixelBuffer {
  const g = new PixelBuffer(320, 140).clear(PAL.stone[1]!);
  g.fillRect(0, 112, 320, 28, (x, y) => ((x >> 4) + (y >> 3)) % 2 ? PAL.stone[3]! : PAL.stone[2]!);
  g.hline(0, 319, 112, PAL.stone[4]!);
  const hero = referenceHeroActor();
  const skel = createEnemyActor('skeleton_soldier');
  const a1 = pose(hero, t);
  const a2 = pose(skel, t + 300);
  hero.draw(g, 90, 112);
  skel.draw(g, 230, 112);
  for (const [actor, x] of [[hero, 90], [skel, 230]] as const) {
    for (const [p, c] of MARKS) {
      const at = actor.attach(p);
      if (!at) continue;
      g.set(Math.round(x + at[0]), Math.round(112 + at[1]), c);
      g.set(Math.round(x + at[0]) + 1, Math.round(112 + at[1]), c);
    }
  }
  drawText(g, `HERO: ${a1.toUpperCase()}`, 4, 124, PAL.bone[5]!);
  drawText(g, `SKELETON: ${a2.toUpperCase()}`, 170, 124, PAL.bone[5]!);
  drawText(g, 'ACTOR CONTRACT  HEAD CHEST TIP OFFHAND', 4, 4, PAL.bone[6]!);
  return g;
}

export const galleryEntries: GalleryEntry[] = [
  {
    id: 'contract_reference',
    group: 'actors',
    w: 320,
    h: 140,
    scale: 3,
    animated: true,
    label: 'ActorSprite contract: play/update/draw/attach on the reference hero + placeholder skeleton',
    draw: (ctx, t) => putBuffer(ctx, stage(t)),
  },
];
