import { prng } from '../../pixel/prng';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { renderOssuary } from '../../pixel/styleframe/ossuary';
import type { ActorAnim, ActorOptions } from '../types';
import { CathedralActor } from './actors';
import { kindList, type Kind } from './paint';
function entry(
  id: string,
  w: number,
  h: number,
  paint: (g: PixelBuffer, t: number) => void,
  label?: string,
): GalleryEntry {
  let previous = -1,
    last: PixelBuffer | undefined;
  return {
    id,
    group: 'cathedral',
    w,
    h,
    label,
    scale: w > 300 ? 1 : 2,
    animated: true,
    draw(ctx, t) {
      const step = Math.floor(t / 80) * 80;
      if (!last || step !== previous) {
        last = new PixelBuffer(w, h);
        paint(last, step);
        previous = step;
      }
      putBuffer(ctx, last);
    },
  };
}
function pose(k: Kind, t: number, anim: ActorAnim = 'idle', opts: ActorOptions = {}) {
  const a = new CathedralActor(k, opts);
  a.play(anim, { variant: k === 'flagellant_zealot' ? 'enemy_self_flagellate' : undefined });
  a.update(t % a.timing(anim).duration);
  return a;
}
const moves: ActorAnim[] = ['stab', 'buff', 'bite', 'cast', 'claw', 'swing_heavy', 'cast', 'shriek', 'claw'];
let stage: PixelBuffer | undefined;
export const galleryEntries: GalleryEntry[] = [
  ...kindList.map((id, i) => {
    const big = i > 5,
      w = big ? 248 : id === 'executioner' ? 192 : 140,
      h = big ? 222 : 138;
    return entry(id, w, h, (g, t) => pose(id, t).draw(g, w * 0.5, h - 10));
  }),
  entry(
    'processional_register',
    640,
    654,
    (g, t) => {
      stage ??= renderOssuary(0, { scene: 'explore' });
      for (let row = 0; row < 3; row++) {
        const scene = stage!.clone();
        for (let i = 0; i < 3; i++) {
          const k = kindList[row * 3 + i]!;
          pose(k, t).draw(scene, (row === 2 ? [283, 408, 525] : [311, 447, 564])[i]!, 269);
        }
        g.blit(scene.crop(0, 62, 640, 218), 0, row * 218);
      }
    },
    'Scale register • hunter, procession, reliquaries (three views of the floor line)',
  ),
  ...(['vicar_sanguis', 'bleeding_saint', 'red_bride'] as const).map((id) =>
    entry(
      `${id}_metamorphosis`,
      460,
      225,
      (g, t) => {
        pose(id, t + 480, 'transform').draw(g, 103, 205);
        pose(id, t, 'idle', { phase: id === 'red_bride' ? 2 : 1 }).draw(g, 331, 205);
      },
      'Rupture / final form',
    ),
  ),
  ...[0, 1, 2].map((row) =>
    entry(`judgement_${row + 1}`, 580, row === 2 ? 220 : 140, (g, t) => {
      for (let i = 0; i < 3; i++) {
        const k = kindList[row * 3 + i]!,
          a = pose(k, 0, moves[row * 3 + i]);
        a.update((a.timing(a.anim).duration * 0.48 + t) % a.timing(a.anim).duration);
        a.draw(g, 94 + i * 194, g.h - 12);
      }
    }),
  ),
  entry('burial', 440, 208, (g, t) => {
    pose('executioner', t, 'dead').draw(g, 108, 188);
    pose('red_bride', t + 560, 'death').draw(g, 303, 188);
  }),
  entry('gibs', 430, 137, (g, t) => {
    for (let i = 0; i < 3; i++) {
      const k = kindList[i]!,
        a = pose(k, t);
      const gib = a.detach(i === 1 ? 'armR' : 'head');
      a.draw(g, 76 + i * 145, 119);
      if (gib) g.blit(gib.buf, 8 + i * 145, 118 - gib.buf.h);
    }
  }),
  entry('cultist_vestures', 280, 110, (g, t) => {
    const seeds: number[] = [];
    for (let seed = 0; seeds.length < 3; seed++) {
      const hash = prng(seed).int(0, 65535) % 3;
      if (!seeds.includes(hash)) {
        pose('blood_cultist', t, 'idle', { seed }).draw(g, 45 + 90 * seeds.length, 100);
        seeds.push(hash);
      }
    }
  }),
];
