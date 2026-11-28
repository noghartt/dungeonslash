import { prng } from '../../pixel/prng';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { LightMap } from '../../pixel/light';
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
let stageLight: LightMap | undefined;
/** Reuse the reference room's frozen light field, including the hunter's lantern. Its light-only view encodes each channel as light/maxLight. */
function registerLight() {
  if (stageLight) return stageLight;
  const map = new LightMap(640, 360);
  const field = renderOssuary(0, { scene: 'explore', lightOnly: true });
  for (let i = 0; i < field.data.length; i++) {
    const c = field.data[i]!;
    for (let j = 0; j < 3; j++) map.rgb[i * 3 + j] = (((c >>> (j * 8)) & 255) * map.maxLight) / 255;
  }
  return (stageLight = map);
}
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
        const scene = stage!.clone(),
          cast = new PixelBuffer(640, 360),
          occlusion = new Uint8Array(640 * 360),
          emissive = new Uint8Array(640 * 360);
        for (let i = 0; i < 3; i++) {
          const k = kindList[row * 3 + i]!;
          pose(k, t).draw(cast, (row === 2 ? [283, 408, 525] : [311, 447, 564])[i]!, 270, { occlusion, emissive });
        }
        scene.blit(registerLight().apply(cast, emissive, { floorMask: occlusion }), 0, 0);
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
  ...(['swing_heavy', 'throw'] as const).map((anim) =>
    entry(
      'executioner_' + anim,
      594,
      180,
      (g, t) => {
        for (let i = 0; i < 3; i++) {
          const a = new CathedralActor('executioner');
          a.play(anim);
          a.update(
            (a.timing(anim).duration * [0.27, anim === 'throw' ? 0.39 : 0.48, 0.73][i]! + t) % a.timing(anim).duration,
          );
          a.draw(g, 111 + i * 195, 164);
        }
      },
      'Wind-up / contact / recovery',
    ),
  ),
  entry(
    'vicar_rupture',
    768,
    200,
    (g, t) => {
      for (let i = 0; i < 4; i++) {
        const a = pose('vicar_sanguis', t + [240, 480, 640, 960][i]!, 'transform');
        a.draw(g, 95 + i * 191, 190);
      }
    },
    'Periosteum / split cope / emerging forelimbs / beast',
  ),
  entry(
    'reaction',
    400,
    138,
    (g, t) => {
      (['idle', 'hit', 'stagger', 'dodge'] as const).forEach((anim, i) =>
        pose('vampire_thrall', anim === 'hit' ? t + 80 : t + 240, anim).draw(g, 49 + i * 99, 127),
      );
    },
    'Rest / hit / stagger / dodge',
  ),
  entry(
    'last_rites',
    606,
    126,
    (g, t) => {
      kindList.forEach((k, i) => {
        const row = Math.floor(i / 3),
          col = i % 3;
        pose(k, t, 'dead').draw(g, 105 + col * 202, 35 + row * 43);
      });
    },
    'The nine held corpse cels',
  ),
  entry(
    'silhouette_studies',
    700,
    236,
    (g, t) => {
      pose('executioner', t + 160, 'swing_heavy').draw(g, 70, 216);
      pose('beast_hound', t + 180, 'shriek').draw(g, 223, 216);
      const thrall = pose('vampire_thrall', t);
      thrall.detach('head');
      thrall.draw(g, 323, 216);
      pose('bleeding_saint', t + 200, 'stagger').draw(g, 435, 216);
      pose('bleeding_saint', t + 200, 'dodge').draw(g, 595, 216);
    },
    'Early overhead / baying / exposed neck / martyr recoils, frame stays planted',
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
