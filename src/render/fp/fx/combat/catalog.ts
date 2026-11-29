import { fxAreaFrame } from './field';
import { SPELLS } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { putBuffer } from '../../../pixel/canvas';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { PAL } from '../../../pixel/palette';
import { prng } from '../../../pixel/prng';
import { GoreWorld } from '../gore';
import { brickWall } from '../backdrops';
import { FOG, buildFpMap, isSolid, renderFpFrame, type FpMap } from '../../core';
import { ossuaryTex } from '../../scenes/assets';
import { BATTLE_CAMERA, ossuaryHallMap } from '../../scenes/battle';
import { Stage } from '../../scenes/kit';
import { EFFECTS, areaEffects, drawScreenFx, fxClip, fxFrame, fxParticles, type FxId } from './index';

const W = 138,
  H = 128;
let niche: FpMap | undefined;
function altarNiche() {
  if (!niche) {
    const t = ossuaryTex();
    // Recessed, cold votive niche. The subject should outrank the masonry even for dark blood magic.
    const face = brickWall(64, 80, 911, 3).buf.map((c, x, y) => {
      const step = PAL.stone.indexOf(c);
      const niche = Math.abs(x - 32) < Math.min(18, (y - 6) * 0.64) && y < 74;
      return (niche ? PAL.night : PAL.stone)[Math.max(1, step - (niche ? 1 : 0))]!;
    });
    for (let j = 0; j < 7; j++) {
      const x = 4 + j * 1.5,
        y = 3 + j * 1.5;
      face.polyline(
        [
          [x, 78],
          [x, 36],
          [x + 4, 24],
          [x + 12, 12 + j],
          [32, y],
          [52 - j, 13 + j],
          [60 - x * 0.6, 27 + j],
          [64 - x, 38],
          [64 - x, 78],
        ],
        PAL.stone[[5, 3, 6, 4, 2, 4, 3][j]!]!,
      );
    }
    for (let y = 35; y < 77; y += 9) for (const x of [4, 53]) face.fillRect(x, y, 7, 2, PAL.night[3]!);
    face.fillRect(0, 74, 64, 2, PAL.night[3]!).fillRect(0, 76, 64, 1, PAL.night[5]!);
    niche = buildFpMap({
      rows: ['######', '######', '#...P#', '#....D', '#...P#', '######', '######'],
      legend: {
        '#': { wall: t.wall },
        P: { wall: t.pillar },
        D: { wall: [{ id: 'fx_votive_niche', buf: new PixelBuffer(64, 128).clear(PAL.night[2]!).blit(face, 0, 48) }] },
      },
      floor: t.floor,
      ceiling: t.ceiling,
      wallHeight: 1.25,
    });
  }
  return niche;
}
const cache = new Map<string, PixelBuffer>();
// Bounded set of persistent demonstration worlds. Rewinding a frozen catalog clip rewinds
// the same collision/decal simulation (never repaint fake pools onto the framebuffer).
const fluids = new Map<FxId, GoreWorld>();
function fluidScene(st: Stage, id: FxId, targets: { x: number; y: number; z: number }[], ms: number) {
  if (id !== 'blood_rain' && id !== 'corpse_explosion' && id !== 'bleed') return;
  let world = fluids.get(id);
  if (!world) {
    const rng = prng(id),
      map = st.map;
    world = new GoreWorld(map, (x, y) => isSolid(map, x, y), map.wallHeight, 37);
    for (const a of targets) {
      if (id === 'blood_rain') {
        world.addEvent(0, {
          decals: [],
          particles: Array.from({ length: 22 }, () => ({
            kind: 'droplet',
            x: a.x + rng.jitter(0.42),
            y: a.y + rng.jitter(0.51),
            z: rng.range(0.4, 1.11),
            vx: 0,
            vy: 0.12,
            vz: -1.3,
            amount: rng.int(4, 14),
            delayMs: rng.int(0, 680),
            size: rng.int(3, 8),
          })),
        });
      } else world.addEvent(0, { decals: [], particles: fxParticles(id, a, { seed: 13 }) });
    }
    fluids.set(id, world);
  }
  st.gore(world.at(ms));
}
/** Sample the SAME scene/light pass as the live renderer. Cache small clipped specimens (art tools may draw
 * the visible entries at monitor refresh, but the illustrations only change 16 times per clip). */
function sample(id: FxId, t: number, ranks = false, screen = false) {
  const ms = Math.floor(t / 75) * 75,
    key = `${id}:${ms}:${ranks}:${screen}`;
  let b = cache.get(key);
  if (b) return b;
  const st = new Stage(ranks ? ossuaryHallMap('dark') : altarNiche(), BATTLE_CAMERA, 22, ms);
  st.hero([0.45, 0.55, 0.85], { power: 0.39 });
  const slots = ranks ? ([3, 2, 1, 0] as const) : ([2] as const);
  const targets: { x: number; y: number; z: number }[] = [];
  slots.forEach((slot, n) => {
    const local = (ms + n * 75) % 1200;
    const foe = st.enemy(slot === 0 ? 'ghoul' : 'skeleton_soldier', slot, 'idle', { lane: ranks ? undefined : 0, tMs: 0 });
    if (ranks) {
      targets.unshift({ x: foe.x - 0.08, y: foe.y, z: foe.height * 0.5 });
      return;
    }
    const aura = fxClip(id).loop,
      after = id === 'death' || id === 'dodge' || id === 'umbral_step';
    if (!ranks && (!aura || screen)) st.sprites.pop();
    if (screen) return;
    const blade = id.startsWith('enchant_');
    const pos = {
      x: foe.x - 0.06,
      y: foe.y - (blade ? 0.25 : 0),
      z: after ? 0 : id === 'miasma' ? 0.19 : foe.height * (blade ? 0.55 : 0.51),
    };
    if (id === 'bleed') fluidScene(st, id, [pos], local);
    const f = fxFrame(id, local, pos, { subject: after ? foe.sprite : undefined, scale: ranks ? 0.81 : 1 });
    if (!f) return;
    st.sprites.push(...f.billboards);
    st.points.push(...f.points);
    st.lights.push(...f.lights);
  });
  if (ranks) {
    fluidScene(st, id, id === 'corpse_explosion' ? targets.slice(0, 1) : targets, ms);
    const f = fxAreaFrame(id, ms, targets);
    if (f) {
      st.sprites.push(...f.billboards);
      st.lights.push(...f.lights);
      st.points.push(...f.points);
    }
  }
  const full = renderFpFrame(st.scene(FOG.ossuary)).frame;
  b = ranks ? full.clone() : full.crop(240 - W / 2, 65, W, H);
  if (screen) drawScreenFx(b, id, ms, 0.9);
  // Budget in bytes, not samples: a full viewport is 7.3 times the size of a niche.
  if (cache.size > (ranks ? 20 : 124)) cache.delete(cache.keys().next().value!);
  cache.set(key, b);
  return b;
}
function loop(group: string, id: FxId, ranks = false): GalleryEntry {
  return {
    id,
    group,
    w: ranks ? 480 : W,
    h: ranks ? 270 : H,
    scale: ranks ? 1 : 2,
    animated: true,
    label:
      id.replaceAll('_', ' ') +
      ' · ' +
      (ranks ? 'rank fan · world lights' : group === 'auras' ? 'bound to target' : 'lit altar study'),
    draw: (ctx, t) => putBuffer(ctx, sample(id, (t + 375) % 1200, ranks)),
  };
}
function strip(group: string, id: FxId): GalleryEntry {
  return {
    id: id + '_phases',
    group,
    w: W * 4 + 6,
    h: H,
    scale: 1,
    label: 'onset / release / impact / decay',
    draw: (ctx) => {
      const b = new PixelBuffer(W * 4 + 6, H).clear(PAL.stone[0]!);
      [0, 300, 600, 975].forEach((t, i) => b.blit(sample(id, t), i * (W + 2), 0));
      putBuffer(ctx, b);
    },
  };
}
const ids = Object.keys(EFFECTS) as FxId[];
export const fpCatalogEntries: GalleryEntry[] = [
  ...SPELLS.map((id) => loop('spells', id)),
  strip('spells', 'rime_shard'),
  ...ids.filter((id) => fxClip(id).loop).map((id) => loop('auras', id)),
  strip('auras', 'hallowed'),
  {
    id: 'screen_tracery',
    group: 'auras',
    w: W * 3 + 4,
    h: H,
    scale: 1,
    label: 'hero periphery · bleed / blight / hallowed',
    animated: true,
    draw: (ctx, t) => {
      const b = new PixelBuffer(W * 3 + 4, H).clear(PAL.stone[0]!);
      (['bleed', 'blight', 'hallowed'] as const).forEach((id, i) =>
        b.blit(sample(id, (t + 375) % 1200, false, true), i * (W + 2), 0),
      );
      putBuffer(ctx, b);
    },
  },
  ...areaEffects.map((id) => loop('area', id, true)),
  strip('area', 'holy_nova'),
  ...ids
    .filter((id) => !(SPELLS as readonly FxId[]).includes(id) && !areaEffects.includes(id) && !fxClip(id).loop)
    .map((id) => loop('combat-fx', id)),
  strip('combat-fx', 'parry'),
];
